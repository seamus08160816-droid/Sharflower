# Sharflower Mac Apple Music 보조 프로그램 0.9.0

macOS 14 이상, Apple Silicon 및 Intel Mac, Google Chrome을 지원합니다. Node.js는 필요하지 않습니다. iPhone·iPad와 Windows의 Apple Music 앱은 지원하지 않습니다.

1. ZIP 전체를 압축 해제합니다. `install.command`를 실행합니다.
2. Sharflower 설정 → 앱 연동에 표시된 **확장 프로그램 ID**를 복사해 터미널에 입력합니다. 관리자 암호는 필요 없습니다.
3. Mac 음악 앱에서 음악을 재생하고, Sharflower 설정에서 **Apple Music 앱 연결**을 누릅니다.
4. Mac의 자동화 권한 요청을 허용합니다. 거절했다면 시스템 설정 → 개인정보 보호 및 보안 → 자동화에서 Sharflower Music Bridge 또는 Google Chrome의 음악 제어를 허용한 뒤 **다시 연결**을 누릅니다.

확장 프로그램과 보조 프로그램은 별도로 설치합니다. 확장 프로그램 설치 폴더를 옮겨 ID가 바뀌면 `install.command`로 새 ID를 추가해야 합니다. 기존 등록 ID는 유지됩니다. 방과 프로필 데이터는 삭제하지 않습니다.

현재 빌드는 개발용 ad hoc 서명이며 Apple 공증을 받지 않았습니다. 다운로드한 파일을 macOS가 차단하면 소스와 출처를 확인한 뒤 시스템 설정의 해당 파일 열기 허용 기능을 이용하세요. 보안 기능 전체를 끄거나 무조건 격리 속성을 지우지 마세요. 배포용 Developer ID 서명·공증은 별도로 필요합니다.

## 지원 범위

- 재생 곡 정보 공유, 이전/재생/일시정지/다음, 음악 앱 앞으로 가져오기.
- 곡명·아티스트로 Apple iTunes Search API를 조회합니다. 곡명·아티스트·앨범·재생 길이가 정확히 맞는 단일 결과만 공유합니다. 오버레이 곡명을 누르면 추천창이 열립니다. 자동으로 연결되지 않은 곡은 검색 후보를 확인하거나 Apple Music 곡 링크를 붙여 넣어 추천할 수 있습니다.
- 현재 곡의 커버를 최대 192픽셀 JPEG로 읽어 내 화면에 표시합니다. 방에는 Apple 카탈로그의 공개 커버 링크만 공유합니다.
- 앱의 보관함 ID를 Apple Music 곡 ID로 간주하지 않습니다.
- Mac 음악 앱의 임의 곡 재생·친구 곡 동기화·대기열 추가는 지원하지 않습니다. 해당 기능은 기존 Apple Music 웹 플레이어를 사용하세요.
- 자동화 권한은 연결 후 음악 앱이 열려 있을 때만 요청합니다. 음악 앱을 자동 실행하지 않습니다.
- 공유 서버에는 기존의 공개 곡 링크·제목·커버와 재생 상태만 전송합니다. 음악 보관함 목록이나 OAuth 토큰은 보내지 않습니다.

## 설치 위치 및 삭제

실행 파일: `~/Library/Application Support/Sharflower/Sharflower Music Bridge.app`

Chrome 호스트 등록: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.sharflower.apple_music.json`

Chrome의 사용자 데이터 경로를 바꿨다면 `SHARFLOWER_CHROME_ROOT`에 그 경로를 지정해서 설치하세요. Chrome for Testing은 별도 경로를 사용합니다. 설치 스크립트의 `SHARFLOWER_INSTALL_ROOT`와 `SHARFLOWER_CHROME_ROOT`로 테스트 디렉터리를 지정할 수도 있습니다.

설정에서 연결을 해제하면 읽기와 제어가 중지됩니다. `uninstall.command`는 이 보조 프로그램과 호스트 등록만 지우고 방·프로필은 유지합니다. Mac 자동화 권한은 시스템 설정에서 관리합니다.

소스: https://github.com/seamus08160816-droid/Sharflower/tree/main/native/apple-music
