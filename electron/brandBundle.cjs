const {spawn} = require('node:child_process');
const path = require('node:path');
// Only after the process exits. Existing plop installations are never replaced.
const RENAME_BUNDLE = [
 'PID="$1"; APP="$2"',
 'while kill -0 "$PID" 2>/dev/null; do sleep 0.3; done',
 'case "$APP" in */Daru.app) ;; *) exit 0;; esac',
 'DEST="$(dirname "$APP")/plop.app"',
 '[ ! -e "$DEST" ] || exit 0',
 'PLIST="$APP/Contents/Info.plist"',
 '[ "$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$PLIST" 2>/dev/null)" = "local.daru.desktop" ] || exit 0',
 '[ "$(/usr/bin/plutil -extract CFBundleExecutable raw -o - "$PLIST" 2>/dev/null)" = "plop" ] || exit 0',
 'mv -n "$APP" "$DEST" || exit 0',
 '[ ! -e "$APP" ] || exit 0',
 '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" >/dev/null 2>&1 || true',
].join('\n');
function rebrandAfterExit(bundle,pid) {
 if(path.basename(bundle)!=='Daru.app')return;
 spawn('/bin/sh',['-c',RENAME_BUNDLE,'plop-name',String(pid),bundle],{detached:true,stdio:'ignore'}).unref();
}
module.exports={RENAME_BUNDLE,rebrandAfterExit};
