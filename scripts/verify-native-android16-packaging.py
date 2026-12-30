#!/usr/bin/env python3
"""Validate unsigned release identity and 64-bit shared-library ELF alignment."""
import argparse
import re
import struct
import xml.etree.ElementTree as ET
import zipfile

ANDROID = "{http://schemas.android.com/apk/res/android}"
PAGE = 16384


def verify_elf(data, name):
    assert data[:4] == b"\x7fELF" and data[4] == 2, f"{name}: expected ELF64"
    endian = {1: "<", 2: ">"}[data[5]]
    phoff = struct.unpack_from(endian + "Q", data, 32)[0]
    entry_size, count = struct.unpack_from(endian + "HH", data, 54)
    assert entry_size >= 56 and count and phoff + entry_size * count <= len(data), name
    loads = 0
    for i in range(count):
        typ, _, offset, vaddr, _, _, _, align = struct.unpack_from(
            endian + "IIQQQQQQ", data, phoff + i * entry_size)
        if typ != 1:
            continue
        loads += 1
        assert align >= PAGE and align & (align - 1) == 0, f"{name}: PT_LOAD align {align:#x}"
        assert offset % PAGE == vaddr % PAGE, f"{name}: PT_LOAD offset/address mismatch"
    assert loads, f"{name}: no PT_LOAD segments"


def verify_zip(path):
    count = 0
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None, f"{path}: CRC failure"
        assert not any(re.match(r"META-INF/[^/]+\.(RSA|DSA|EC|SF)$", n, re.I)
                       for n in z.namelist()), f"{path}: unexpected release signature"
        for n in z.namelist():
            if re.search(r"(?:^|/)lib/(arm64-v8a|x86_64)/[^/]+\.so$", n):
                verify_elf(z.read(n), n)
                count += 1
    print(f"{path}: unsigned ZIP CRC OK, {count} 64-bit ELF libraries checked")
    return count


def main():
    parser = argparse.ArgumentParser()
    for name in ("aab", "apk", "manifest", "badging", "config"):
        parser.add_argument(name)
    args = parser.parse_args()
    manifest = ET.parse(args.manifest).getroot()
    assert manifest.get("package") == "com.velnox.app"
    assert manifest.get(ANDROID + "versionCode") == "34"
    assert manifest.get(ANDROID + "versionName") == "1.0.33"
    assert manifest.find("uses-sdk").get(ANDROID + "targetSdkVersion") == "36"
    badging = open(args.badging, encoding="utf-8").read()
    assert "package: name='com.velnox.app' versionCode='34' versionName='1.0.33'" in badging
    assert "targetSdkVersion:'36'" in badging
    aab_libs = verify_zip(args.aab)
    apk_libs = verify_zip(args.apk)
    assert aab_libs == apk_libs, "Different 64-bit native-library counts"
    if aab_libs:
        assert "PAGE_ALIGNMENT_16K" in open(args.config, encoding="utf-8").read(), "Bundle not requesting 16K APK alignment"
    else:
        print("ELF and bundle native alignment: not applicable (no 64-bit native libraries)")
    print("Release identity, target API 36 and native packaging checks passed.")


if __name__ == "__main__":
    main()
