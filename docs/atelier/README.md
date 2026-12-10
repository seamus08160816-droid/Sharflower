# atelier 전용 Sharflower 연결 구현 안내

대상 앱: atelier 0.9.14 이상 / Native protocol 1. 구현: Sharflower 0.8.0 atelier 수정본. 첨부안의 기준: `f3f17a3936807be345d798ab797137b9e204cf8d` (0.8.0).

atelier를 Mac Apple Music처럼 취급하던 0.9.13 제안을 사용하지 않습니다. 실제 Mac Apple Music 기능을 유지하고 별도 **atelier (Windows)** 연결을 추가했습니다. 원본 제안을 검토해 소스와 공용 서버에 반영했고 0.8.0 릴리스 수정본에 포함합니다. 실제 Windows atelier.exe 검증은 별도로 필요합니다.

## 원하는 결과

사용자가 atelier 설정에 확장 ID를 한 번 등록하고 Sharflower에서 atelier 연결을 허용합니다. 이후 atelier가 실행 중일 때 Chrome을 켜면 자동으로 다시 연결하고, atelier에서 편집한 곡명·아티스트·앨범명·앨범 아티스트와 실제 커버를 방의 다른 사람에게 표시합니다. Apple 계정·국가·카탈로그 ID·검색 일치는 필요 없습니다. 브라우저 웹플레이어 탭이나 localhost 페이지도 필요 없습니다.

## 빠르게 작업하기

1. 현재 프로젝트에는 전용 연동 구현이 반영되어 있습니다. 아래 원본 패치 명령은 첨부안의 기준 커밋에 새로 적용할 때만 사용하며 현재 소스에 중복 적용하지 않습니다. 기존 0.9.13용 ZIP과 섞지 마세요.
2. `node --test tests/atelier-app.test.js tests/atelier-background.test.js tests/app-players.test.js tests/app-background.test.js tests/apple-music-app.test.js tests/platforms.test.js tests/cloud.test.js`를 실행합니다. 외부 서버 없이 fake Chrome과 D1 fixture를 검사합니다.
3. Worker 또는 Node 서버를 먼저 배포합니다. `/health`가 `atelierNativeProtocol: 1`을 반환해야 합니다. DB 스키마 변경은 없습니다.
4. 확장 버전을 정식으로 올리고 배포합니다. 보내는 사용자와 받는 사용자 모두 새 확장을 사용해야 커버·앨범·로컬 곡 메뉴가 올바릅니다. 첨부 extension ZIP은 검토용이고 정식 배포판이 아닙니다.
5. atelier 0.9.14 설치 → atelier 설정 → Sharflower에 실제 확장 ID 등록 → 확장 설정 → 앱 연동 → atelier (Windows) → 앱 연결. 요청 권한은 `nativeMessaging`뿐입니다. 처음 권한을 준 뒤 API가 나타나지 않으면 확장을 새로고침하거나 Chrome을 다시 시작합니다. 음악 소스는 자동 또는 atelier를 선택합니다.

```sh
# Sharflower 저장소에서, ZIP의 patch 파일 위치를 지정
git apply --check /path/to/atelier-dedicated.patch
git apply /path/to/atelier-dedicated.patch
# 프로젝트 런타임은 Node.js 24 이상
npm run check
```

기준 이후 소스를 이미 변경했다면 check가 실패할 수 있습니다. 이 경우 같은 ZIP의 전체 수정 소스와 비교하여 반영하세요. Node 개발 서버는 기존 `npm start`를 사용합니다. Worker 운영 배포는 `hosting/sharflower-api/README.md`의 기존 절차와 바인딩을 유지하며, `hosting/sharflower-api/worker` 변경을 배포합니다. 첨부 자료에 운영용 자격 증명은 없습니다.

atelier.exe 자체가 Native Messaging 호스트 역할을 하므로 별도 연결 앱 설치는 필요 없습니다. 앱 종료 시 Chrome의 호스트 프로세스는 GUI를 열지 않고 `running:false`를 응답합니다. Chrome만 실행해서 atelier의 음악 재생을 시작하지는 않습니다.

## 변경 지점

| 파일 | 역할 |
| --- | --- |
| `extension/atelier-app.js` | 전용 Native 클라이언트, session/응답 검사, 현재 곡 읽기, 제어, 재연결 |
| `extension/app-players.js` | 독립 `atelierEnabled`, 1초 폴링과 별도 생명주기 |
| `extension/background.js` | `atelier-app` 소스 선택, 앱 제어, 전체 메타데이터 게시, 서버 지원 확인 |
| `extension/settings.js` | 독립 atelier 카드·확장 ID·연결/해제와 음악 소스 선택 |
| `extension/music-protocol.js`, `hosting/sharflower-api/worker/music.js` | atelier 곡 식별자·실제 JPEG·albumArtist 허용 및 입력 검사 |
| `extension/overlay.js` | 실제 커버·곡명·아티스트, 메뉴의 앨범·앨범 아티스트 표시 |
| `server/app.js`, `hosting/sharflower-api/worker/index.js` | 지원 표시, paused 상태에서도 전체 태그/커버 갱신 |
| `tests/fixtures/atelier/` | 실제 WPF 호스트로 생성한 가상 곡의 status/playing/paused/stopped/error 응답 |

원본 `extension/apple-music-app.js`는 변경하지 않았습니다. 카탈로그 검색, iTunes 호스트 권한, Apple용 매칭 함수는 atelier 경로에서 사용하지 않습니다. 공용 음악 규격을 수정한 후에는 `node scripts/sync-music-protocol.js`로 Worker 복사본을 맞춥니다.

## Native Messaging 규격

호스트 이름: **`com.atelier.sharflower`**. `chrome.runtime.connectNative('com.atelier.sharflower')`를 사용합니다. 레지스트리는 현재 사용자 `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.atelier.sharflower`, manifest/config는 `%LOCALAPPDATA%\atelier\Sharflower`입니다. atelier 설정에서 등록한 정확한 확장 origin만 허용합니다. 확장 ID는 빌드마다 달라질 수 있으므로 하드코딩하지 마세요.

Chrome이 시작하는 프로세스의 첫 인수는 `chrome-extension://<32자 ID>/`입니다. 호스트 stdin/stdout은 Chrome 표준인 **UTF-8 JSON + 앞의 4바이트 little-endian 바이트 길이**를 사용합니다. stdout에 로그를 쓰면 안 됩니다. 요청은 64KiB 이하, 응답은 256KiB 이하입니다. 요청마다 고유한 문자열 `id`(1~100자)를 사용하며 응답의 id로 연결합니다. 예제 fixture의 id는 그대로 사용할 필요 없습니다.

```js
// port.onMessage에서 id별 Promise를 완료하세요. 구현 예: extension/atelier-app.js
port.postMessage({ id: crypto.randomUUID(), command: 'status' });
// status.data.session을 받은 뒤:
port.postMessage({ id: crypto.randomUUID(), command: 'read', session });
port.postMessage({ id: crypto.randomUUID(), command: 'control', session, action: 'pause' });
port.postMessage({ id: crypto.randomUUID(), command: 'focus', session });
```

성공은 `{id,ok:true,data:...}`, 실패는 `{id,ok:false,error:{code,message}}`입니다. `status` 이외 요청은 현재 session이 필수입니다. session은 앱 시작마다 새로 생기는 32자 소문자 hex이며 PID가 아닙니다. 앱 재시작·라이브러리 변경 후에는 이전 세션/곡/대기 요청을 폐기하고 status부터 다시 읽으세요. 이전 `readLocal`, Apple 7필드 `read`, `seek`, 임의 스크립트 실행은 지원하지 않습니다.

| 명령 | 응답 data |
| --- | --- |
| `status` | `protocol:1`, `provider:'atelier'`, `appVersion`, `running`, `session`, `pollIntervalMs:1000`, capabilities |
| `read` | 아래의 원자적 재생 snapshot |
| `control` | `state`, `session`, `positionMs`. action은 play/pause/previous/next만 지원 |
| `focus` | `{focused:true}`. 최소화 복원 및 atelier 창 활성화 |

`status`의 capabilities는 read/artwork/focus=true, controls=[play,pause,previous,next], queue/sync=false입니다. 앱이 꺼져 있을 때 status는 정상 응답으로 running=false/session=null을 돌려줍니다. `read`는 `not_running` 오류입니다. 불필요한 사용자 권한 안내 대신 앱 실행 대기 상태로 처리하세요.

## snapshot과 곡

`read` data는 한 번의 UI 스레드 작업으로 읽어 곡 정보와 시점이 어긋나지 않습니다. 전체 JSON Schema는 `native-protocol.schema.json`, 실제 응답은 fixtures에 있습니다.

| 필드 | 의미 |
| --- | --- |
| protocol / provider / appVersion | 1 / atelier / 0.9.14 이상 |
| session / revision | 앱 세션 / 상태·태그·커버 변경 시 증가하는 정수. position만 진행할 때는 증가하지 않음 |
| sampledAt | UTC Unix milliseconds. 오래된 응답은 게시하지 않음 |
| state | playing / paused / stopped |
| positionMs / durationMs / rate | 실제 오디오 플레이어의 밀리초 값 / 1. 편집된 길이 태그로 검색하지 않음 |
| track | 정지 시 null, 재생·일시정지 시 아래 객체 |

| track 필드 | 의미 |
| --- | --- |
| id | 앱 내부 영속 곡 ID에서 만든 64자 소문자 SHA-256. 오디오 내용 해시는 아님 |
| type / platform | track / atelier |
| title / artist / album / albumArtist | atelier의 현재 편집 값, 각각 최대 200 UTF-16 코드 단위. 앞뒤 공백도 보존. 없는 태그는 빈 문자열 |
| sourceUrl | `atelier://track/<id>`. 출처·중복 구분용이며 **열거나 재생할 URL이 아님** |
| coverUrl | 실제 현재 커버의 `data:image/jpeg;base64,...`. 없거나 디코딩 실패 시 빈 문자열 |
| artworkHash | 디코딩된 JPEG 바이트 SHA-256 64자 hex. 커버 없으면 빈 문자열 |

커버는 원본 파일 경로나 외부 검색 결과가 아닙니다. 앱이 현재 커버 픽셀을 종횡비를 유지한 최대 256×256, 최대 65,536바이트 JPEG로 재인코딩하고 파일 메타데이터를 제거합니다. data URL은 최대 87,407자입니다. 커버가 삭제/손상되면 이전 곡의 그림을 재사용하지 마세요. 커버 이미지·태그는 기존 방 공유 경로로 서버와 방 구성원에게 전송되며, 로컬 경로·원본 음악·가사·전체 라이브러리는 전송하지 않습니다.

artist/album/albumArtist가 비어도 곡을 버리지 말고 표시만 ‘정보 없음’으로 처리하세요. title이 없는 경우 atelier는 공유 곡을 내보내지 않습니다. pause는 곡과 그림을 유지하며 태그 편집도 즉시 반영합니다. stopped/offline/disconnect/sharePlayback=false는 활성 공유를 비웁니다. 다른 사람의 음악을 로컬 파일로 열기·대기열 추가·추천 링크로 사용하기·동기 재생은 지원하지 않습니다. 해당 버튼은 비활성화하고 로컬 출처로 표시합니다. 내 플레이어의 재생/일시정지/이전/다음/창 열기는 지원합니다.

## 폴링·서버·화면에서 주의할 점

- 1초마다 status→read를 읽고 같은 port를 재사용합니다. 변동·seek·정지·재연결은 즉시 게시하고, 평범한 재생 시간 갱신은 5초 단위로 묶습니다. 매초 커버 전체를 서버에 다시 쓰지 않습니다.
- 원본 확장은 paused 때 기존 track을 유지하므로 편집된 태그가 사라질 수 있습니다. 이 패치는 `updateMetadata:true`인 atelier 게시에서 paused 상태도 전체 track으로 갱신합니다. 첫 공유가 paused여도 작동해야 합니다.
- `platform:'atelier'`에만 엄격한 로컬 URI와 제한된 JPEG data URL을 허용합니다. 다른 서비스의 링크 검증을 느슨하게 만들지 않습니다. file/localhost/SVG/remote cover는 허용하지 않습니다. 공용 규격은 바이트 수·JPEG frame 크기·hash 형식을 검사하고 Native 수신과 서버 입력에서는 실제 JPEG SHA-256도 대조합니다.
- 확장 service worker 재시작·Chrome 시작·호스트 disconnect 후 저장된 atelierEnabled를 읽어 자동으로 재시도합니다. 사용자가 연결 해제하면 타이머/port/대기 요청/활성 소스를 정리합니다. 방·로그인·다른 앱 연결 설정은 보존합니다.
- source selector는 `atelier-app`, 내부 source key는 `app:atelier`입니다. 실제 Mac Apple Music은 appleEnabled와 Apple host를 계속 사용합니다. 자동 선택 우선순위는 기존 규칙 안에서 atelier를 독립 후보로 취급합니다.
- 서버가 구버전이면 연결 버튼에서 서버 업데이트가 필요하다고 표시합니다. 서버 배포 후 확장을 배포하세요. 실제 계정/방을 사용한 최종 통합 검사는 운영자가 수행해야 합니다.

주요 오류 코드: invalid_request(잘못된 요청), forbidden(미등록 origin), disconnected(연결 해제), not_running(앱 꺼짐), stale_session(재연결 필요), unsupported_command/unsupported_action(지원하지 않는 동작), player_unavailable(일시 제어 실패), timeout/internal_error(재시도 가능한 전달 실패). 오류는 이전 재생 상태로 덮어 쓰지 마세요. nativeMessaging 권한 거부는 사용자에게 연결 허용 안내를 표시합니다.

## 확인 방법

`node docs/atelier/native-smoke.mjs --extension-id <현재 설치한 확장 ID>`는 설치된 atelier의 실제 stdio host와 대화합니다. 기본은 읽기 전용이며 재생을 바꾸지 않습니다. `--exe <atelier.exe 전체 경로>`로 다른 설치본을 지정할 수 있습니다. 사용자 ID나 실제 곡은 첨부 fixtures에 포함하지 않았습니다.

운영 전에는 카탈로그에 없는 곡, 제목·아티스트·앨범명 편집, 동일 경로 커버 교체, 정사각/세로/가로/없는 커버, playing→paused→stopped, Chrome/atelier 재시작, 확장 worker 재시작, 권한 거부·허용·해제, 새 세션의 이전 응답 차단, 방의 다른 구성원이 보는 모든 필드와 그림, 공유 끄기, 기존 웹플레이어와 실제 Mac Apple Music 회귀를 확인해 주세요. 커버 원본을 그대로 큰 이미지로 보내는 기능은 이 protocol 1의 범위가 아닙니다.
