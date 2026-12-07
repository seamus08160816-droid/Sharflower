#!/bin/zsh
set -eu
install_root="${SHARFLOWER_INSTALL_ROOT:-$HOME/Library/Application Support/Sharflower}"
chrome_root="${SHARFLOWER_CHROME_ROOT:-$HOME/Library/Application Support/Google/Chrome}"
/bin/rm -f -- "$chrome_root/NativeMessagingHosts/com.sharflower.apple_music.json"
/bin/rm -rf -- "$install_root/Sharflower Music Bridge.app"
print 'Apple Music 보조 프로그램을 삭제했습니다. 확장 프로그램의 방과 프로필 정보는 유지됩니다.'
