#!/usr/bin/env bash
# Guest-only visual smoke on an ephemeral Android emulator, never a personal device.
# Uses signed release APK or isolated debug QA APK; no credentials or transactions.
set -Eeuo pipefail
apk="${1:?APK required}"; out="${2:?evidence output required}"
mkdir -p "$out"
adb="${ANDROID_HOME:?}/platform-tools/adb"
pkg="${3:-com.velnox.app}"
[[ "$pkg" == com.velnox.app || "$pkg" == com.velnox.app.qa ]] || exit 1
# The debug applicationIdSuffix changes the installed package, not the Kotlin
# namespace or fully-qualified manifest Activity. Never launch .qa.MainActivity.
component="$pkg/com.velnox.app.MainActivity"
stage="check emulator"
trap 'rc=$?; printf "FAIL: %s (line %s, exit %s)\n" "$stage" "$LINENO" "$rc" | tee "$out/status.txt" >&2' ERR
if ! "$adb" devices | grep -q '^emulator-.*device$'; then
  echo "BLOCKED: no booted emulator" > "$out/status.txt"
  exit 1
fi
# Refuse additional devices to avoid changing a connected phone.
test "$("$adb" devices | awk 'NR>1&&$2=="device"{print $1}' | wc -l)" -eq 1
stage="install $pkg"
"$adb" install -r "$apk"
capture(){
 local name="$1"
 stage="capture $name"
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
 stage="tap labels $* from $(basename "$f")"
 local xy
 xy="$(python3 - "$f" "$@" <<'PY'
import re,sys,xml.etree.ElementTree as E
labels=set(sys.argv[2:])
nodes=[n for n in E.parse(sys.argv[1]).iter("node") if n.get("text") in labels or n.get("content-desc") in labels]
# Prefer the actual clickable semantics node, not the matching non-actionable label.
nodes.sort(key=lambda node:(node.get("enabled")!="true",node.get("clickable")!="true"))
for n in nodes:
 bounds=list(map(int,re.findall(r"-?\d+",n.get("bounds",""))))
 if n.get("enabled")=="true" and len(bounds)==4 and bounds[2]>bounds[0] and bounds[3]>bounds[1]:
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
specs=('320 640 1280 2.0' '390 780 1688 1.0' '768 1536 2048 1.0')
if [[ "$pkg" == com.velnox.app.qa ]]; then specs+=('1024 2048 1280 1.0'); fi
for spec in "${specs[@]}"; do
 read -r width pixels height font <<<"$spec"
 stage="configure ${width}dp / font $font"
 echo "Testing ${width}dp (font $font): $component"
 "$adb" shell wm size "${pixels}x${height}"
 "$adb" shell wm density 320
 "$adb" shell settings put system font_scale "$font"
 "$adb" shell am force-stop "$pkg"
 stage="launch ${width}dp"
 "$adb" shell am start -W -n "$component" | tee "$out/${width}-launch.txt"
 grep -q '^Status: ok' "$out/${width}-launch.txt"
 sleep 12
 capture "${width}-home"
 if [[ "$width" == 1024 ]]; then
  python3 - "$out/${width}-home.xml" <<'PY_LANDSCAPE'
import re,sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
boxes=[list(map(int,re.findall(r"-?\d+",n.get("bounds","")))) for n in nodes]
assert any(len(b)==4 and b[2]-b[0]>b[3]-b[1] and b[2]-b[0]>=1800 for b in boxes),"Wide landscape viewport was not exercised"
PY_LANDSCAPE
 fi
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
 # Verify real navigation state, not just the presence of the application.
 python3 - "$out/${width}-market.xml" <<'PY_MARKET'
import sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
# Normal Compose navigation exposes the text/content-description leaf beneath a
# selected, focusable parent with the exact same bounds; compact layout merges
# the name into that selected node. Both are genuine accessibility state.
def selected_market(nodes):
    parents={child:parent for parent in nodes for child in parent}
    for node in nodes:
        if node.get("content-desc") not in {"Market","ตลาด"} and node.get("text") not in {"Market","ตลาด"}:
            continue
        current=node
        while current is not None and current.get("bounds")==node.get("bounds"):
            if current.get("selected")=="true" and current.get("focusable")=="true":
                return True
            current=parents.get(current)
    return False
assert selected_market(nodes),"Market tab was not selected"
PY_MARKET
 # The three protected tabs must visibly open the native login gate and then
 # dismiss back to Market without creating a session. Reuse the fresh XML after
 # each transition so a stale coordinate can never be accepted as a success.
 for protected in account orders cart; do
  case "$protected" in
   account) labels=("บัญชี" "Account") ;;
   orders) labels=("คำสั่งซื้อ" "Orders") ;;
   cart) labels=("ตะกร้า" "Cart") ;;
  esac
  tap_label "$out/${width}-market.xml" "${labels[@]}"
  capture "${width}-$protected-gate"
  python3 - "$out/${width}-$protected-gate.xml" "$protected" <<'PY_GATE'
import sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
title={"Sign in to your account","เข้าสู่ระบบบัญชีของคุณ"}
reasons={
 "account":{"This is part of your account. Sign in to continue.","ส่วนนี้เป็นข้อมูลบัญชีของคุณ กรุณาเข้าสู่ระบบเพื่อดำเนินการต่อ"},
 "orders":{"Orders are tied to your account. Sign in to follow your deliveries.","คำสั่งซื้อผูกกับบัญชีของคุณ กรุณาเข้าสู่ระบบเพื่อดูสถานะการจัดส่ง"},
 "cart":{"Your cart belongs to your account. Sign in to keep the items you picked.","ตะกร้าสินค้าเป็นของคุณเฉพาะเมื่อมีบัญชี กรุณาเข้าสู่ระบบเพื่อเก็บสินค้าที่เลือกไว้"},
}
values={n.get(k) for n in nodes for k in ("text","content-desc")}
assert values & title, f"{sys.argv[2]} tap did not open the native login gate"
assert values & reasons[sys.argv[2]], f"{sys.argv[2]} gate is not showing its own reason"
PY_GATE
  # At 200% text, the continue-browsing control should be reachable near the top.
  # Scroll only when the fresh hierarchy does not contain it, up to 4 attempts.
  dismiss=("Continue browsing without signing in" "กลับไปเลือกซื้อสินค้าโดยไม่เข้าสู่ระบบ")
  for attempts in 0 1 2 3 4; do
   if python3 - "$out/${width}-$protected-gate.xml" "${dismiss[@]}" <<'PY_DISMISS'
import re,sys,xml.etree.ElementTree as E
labels=set(sys.argv[2:])
for node in E.parse(sys.argv[1]).iter("node"):
 if node.get("text") in labels or node.get("content-desc") in labels:
  b=list(map(int,re.findall(r"-?\d+",node.get("bounds",""))))
  if len(b)==4 and b[2]>b[0] and b[3]>b[1]: raise SystemExit(0)
raise SystemExit(1)
PY_DISMISS
   then break; fi
   if [[ "$attempts" == 4 ]]; then echo "Guest dismissal not reachable ($width $protected)" >&2; exit 1; fi
   "$adb" shell input swipe "$((pixels/2))" "$((height*3/4))" "$((pixels/2))" "$((height/4))" 400
   sleep 1
   capture "${width}-$protected-gate"
  done
  tap_label "$out/${width}-$protected-gate.xml" "${dismiss[@]}"
  capture "${width}-$protected-return"
  python3 - "$out/${width}-$protected-return.xml" <<'PY_RETURN'
import sys,xml.etree.ElementTree as E
nodes=list(E.parse(sys.argv[1]).iter("node"))
# Normal Compose navigation exposes the text/content-description leaf beneath a
# selected, focusable parent with the exact same bounds; compact layout merges
# the name into that selected node. Both are genuine accessibility state.
def selected_market(nodes):
    parents={child:parent for parent in nodes for child in parent}
    for node in nodes:
        if node.get("content-desc") not in {"Market","ตลาด"} and node.get("text") not in {"Market","ตลาด"}:
            continue
        current=node
        while current is not None and current.get("bounds")==node.get("bounds"):
            if current.get("selected")=="true" and current.get("focusable")=="true":
                return True
            current=parents.get(current)
    return False
assert selected_market(nodes),"Guest dismissal lost original Market tab"
assert not any(n.get("text") in {"Sign in to your account","เข้าสู่ระบบบัญชีของคุณ"} for n in nodes),"Login still visible after guest dismissal"
PY_RETURN
  cp "$out/${width}-$protected-return.xml" "$out/${width}-market.xml"
 done
done
echo "PASS: $pkg installed, guest Home/Market + three protected tabs and real dismissal verified at ${specs[*]}. Authenticated pages not tested." > "$out/status.txt"
