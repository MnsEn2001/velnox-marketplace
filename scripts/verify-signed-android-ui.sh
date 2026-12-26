#!/usr/bin/env bash
# Guest-only visual smoke on an ephemeral Android emulator, never a personal device.
# Uses signed release APK, no credentials, payment or purchase submission.
set -euo pipefail
apk="${1:?APK required}"; out="${2:?evidence output required}"
mkdir -p "$out"
adb="${ANDROID_HOME:?}/platform-tools/adb"
pkg=com.velnox.app
if ! "$adb" devices | grep -q '^emulator-.*device$'; then
  echo "BLOCKED: no booted emulator" > "$out/status.txt"
  exit 1
fi
# Refuse additional devices to avoid changing a connected phone.
test "$("$adb" devices | awk 'NR>1&&$2=="device"{print $1}' | wc -l)" -eq 1
"$adb" install -r "$apk"
capture(){
 local name="$1"
 "$adb" shell uiautomator dump /sdcard/velnox-visual.xml >/dev/null
 "$adb" pull /sdcard/velnox-visual.xml "$out/$name.xml" >/dev/null
 "$adb" exec-out screencap -p > "$out/$name.png"
 python3 - "$out/$name.xml" "$pkg" <<'PY'
import sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
assert any(x.get("package")==sys.argv[2] for x in nodes),"App did not render"
assert not any("isn't responding" in (x.get("text") or "").lower() or "keeps stopping" in (x.get("text") or "").lower() for x in nodes),"Android reported an app failure"
PY
}
tap_label(){
 local f="$1"; shift
 local xy
 xy="$(python3 - "$f" "$@" <<'PY'
import re,sys,xml.etree.ElementTree as E
labels=set(sys.argv[2:])
for n in E.parse(sys.argv[1]).iter("node"):
 if n.get("text") in labels or n.get("content-desc") in labels:
  bounds=list(map(int,re.findall(r"-?\d+",n.get("bounds",""))))
  if len(bounds)==4 and bounds[2]>bounds[0] and bounds[3]>bounds[1]:
   print((bounds[0]+bounds[2])//2,(bounds[1]+bounds[3])//2);break
else: raise SystemExit("visible navigation label not found")
PY
)"
 "$adb" shell input tap $xy
 sleep 2
}
cleanup(){ "$adb" shell wm size reset >/dev/null 2>&1 || true; "$adb" shell wm density reset >/dev/null 2>&1 || true; "$adb" shell settings put system font_scale 1.0 >/dev/null 2>&1 || true; }
trap cleanup EXIT
# dp sizes at 320 dpi. 2x font at narrowest width.
for spec in '320 640 1280 2.0' '390 780 1688 1.0' '768 1536 2048 1.0'; do
 read -r width pixels height font <<<"$spec"
 "$adb" shell wm size "${pixels}x${height}"
 "$adb" shell wm density 320
 "$adb" shell settings put system font_scale "$font"
 "$adb" shell am force-stop "$pkg"
 "$adb" shell am start -W -n "$pkg/.MainActivity" >/dev/null
 sleep 12
 capture "${width}-home"
 if [[ "$width" == 320 ]]; then
  # The large-text compact bar exposes five full accessible names, not
  # clipped visual labels, with actual 48dp minimum click targets.
  python3 - "$out/${width}-home.xml" <<'PY_NAV'
import re,sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
labels=[("Home","หน้าแรก"),("Market","ตลาด"),("Orders","คำสั่งซื้อ"),("Cart","ตะกร้า"),("Account","บัญชี")]
bounds=[]
for index,pair in enumerate(labels):
 matches=[n for n in nodes if n.get("content-desc") in pair and n.get("enabled")=="true" and n.get("focusable")=="true"]
 assert len(matches)==1, f"Missing or duplicate compact tab: {pair}"
 node=matches[0]
 # Compose intentionally marks the already-selected destination non-clickable.
 # Validate its selected state and require the other four destinations clickable.
 assert node.get("selected")==("true" if index==0 else "false"), f"Unexpected tab selection: {pair}"
 assert index==0 or node.get("clickable")=="true", f"Inactive tab not clickable: {pair}"
 box=list(map(int,re.findall(r"\d+",node.get("bounds",""))))
 assert len(box)==4 and box[3]-box[1]>=96 and box[2]-box[0]>=96, f"Compact tab touch target too small: {pair}"
 bounds.append(box)
assert all(a[2]<=b[0] for a,b in zip(bounds,bounds[1:])), "Compact tabs overlap"
PY_NAV
 fi
 tap_label "$out/${width}-home.xml" "ตลาด" "Market"
 capture "${width}-market"
 tap_label "$out/${width}-market.xml" "บัญชี" "Account"
 capture "${width}-account-gate"
 if [[ "$width" == 320 ]]; then
  # The account screen must actually scroll to its guest-dismiss control; do
  # not submit auth, just check navigation is still reachable at 2x font.
  for attempt in 1 2 3; do
   "$adb" shell input swipe 320 1080 320 320 400
   sleep 1
  done
  capture "${width}-account-gate-scrolled"
  python3 - "$out/${width}-account-gate-scrolled.xml" <<'PY_AUTH'
import sys,xml.etree.ElementTree as E
labels={"Continue browsing without signing in","กลับไปเลือกซื้อสินค้าโดยไม่เข้าสู่ระบบ"}
assert any(n.get("text") in labels or n.get("content-desc") in labels for n in E.parse(sys.argv[1]).iter("node")), "Guest dismissal not reachable after scrolling"
PY_AUTH
 fi
 # Only screenshots of visible guest screens; no auth submission or CAPTCHA.
 "$adb" shell input keyevent 4
done
echo "PASS: signed APK installed, guest Home/Market/account gate screenshot at 320/390/768dp. Authenticated pages not tested." > "$out/status.txt"
