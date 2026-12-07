#!/bin/zsh
set -eu
cd -- "${0:A:h}"
# This installer deliberately needs neither sudo nor a Node/Swift installation.
extension_id="${1:-}"
if [[ -z "$extension_id" ]]; then
  read 'extension_id?Sharflower 설정 → 앱 연동에 표시된 확장 프로그램 ID를 붙여 넣으세요: '
fi
if [[ ! "$extension_id" =~ '^[a-p]{32}$' ]]; then
  print -u2 '확장 프로그램 ID는 a~p로 구성된 32자리여야 합니다.'; exit 1
fi
install_root="${SHARFLOWER_INSTALL_ROOT:-$HOME/Library/Application Support/Sharflower}"
chrome_root="${SHARFLOWER_CHROME_ROOT:-$HOME/Library/Application Support/Google/Chrome}"
bridge_name='Sharflower Music Bridge.app'
[[ -x "$bridge_name/Contents/MacOS/sharflower-music-host" ]] || { print -u2 '보조 프로그램 파일을 찾을 수 없습니다. ZIP 전체를 압축 해제해 주세요.'; exit 1; }
mkdir -p -- "$install_root" "$chrome_root/NativeMessagingHosts"
/usr/bin/ditto "$bridge_name" "$install_root/$bridge_name"
manifest="$chrome_root/NativeMessagingHosts/com.sharflower.apple_music.json"
# JXA writes JSON safely even when the user's home path contains spaces or quotes.
/usr/bin/osascript -l JavaScript - "$manifest" "$install_root/$bridge_name/Contents/MacOS/sharflower-music-host" "$extension_id" <<'JXA'
ObjC.import('Foundation');
function run(args) {
  const file = args[0], binary = args[1], origin = 'chrome-extension://' + args[2] + '/';
  let origins = [];
  const existing = $.NSString.stringWithContentsOfFileEncodingError(file, $.NSUTF8StringEncoding, null);
  if (existing) { try { origins = JSON.parse(ObjC.unwrap(existing)).allowed_origins || []; } catch (_) {} }
  origins = origins.filter(x => /^chrome-extension:\/\/[a-p]{32}\/$/.test(x));
  const value = {name:'com.sharflower.apple_music', description:'Sharflower Apple Music bridge', path:binary, type:'stdio', allowed_origins:[...new Set([...origins, origin])]};
  if (!$(JSON.stringify(value, null, 2)).writeToFileAtomicallyEncodingError(file, true, $.NSUTF8StringEncoding, null)) throw Error('설정 파일 저장 실패');
}
JXA
print '설치 완료. Sharflower 설정에서 Apple Music 앱 연결을 누르고 Mac 자동화 권한을 허용해 주세요.'
