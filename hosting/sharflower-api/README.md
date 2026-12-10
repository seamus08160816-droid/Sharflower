# Sharflower 공용 공유 서버

atelier 전용 연결은 `/health`의 `atelierNativeProtocol: 1`로 확인합니다. 현재 곡의 제목·앨범·앨범 아티스트·제한된 JPEG를 기존 playback JSON에 저장하므로 DB 스키마 변경은 없습니다. 첫 paused 공유와 편집을 반영하고 정지·만료 시 활성 로컬 곡을 비우며, 로컬 URI의 추천 등록은 거부합니다. 서버를 먼저 배포하고 보내는 쪽·받는 쪽 확장을 업데이트합니다.

https://sharflower-music-rooms.lucidchant5.chatgpt.site

Cloudflare Workers ESM + D1 API. Sites가 `DB` 바인딩과 `drizzle/` 마이그레이션을 적용합니다. 방·기기 세션·프로필·추천·받은 반응은 데이터베이스에 보관하며 Worker 메모리에 의존하지 않습니다. 공용 상태 전송은 3초 HTTP 폴링과 20초 접속 확인, 65초 유효기간을 사용합니다. 로컬 Node/WebSocket 서버는 상위 `server/`에 있습니다.

- 소스: `worker/index.js`
- 빌드: `npm run build`
- 산출물 검증: `npm run validate`
- API 검증: 상위 프로젝트에서 `node --test tests/cloud.test.js`
- 운영 연결 검증: 상위 프로젝트에서 `node scripts/verify-cloud.js`

D1 마이그레이션은 Sites 배포 과정에서 적용합니다. 배포는 Sites의 source helper로 빌드·커밋·전송·패키징한 후 저장된 버전을 배포합니다. 기기 토큰이나 로컬 `.data` 데이터베이스를 소스 또는 아카이브에 넣지 않습니다.

곡 반응은 `worker/reactions.js`에서 처리합니다. 이 파일은 상위 `server/reactions.js`에서 검사·패키징 시 동기화되므로 원본을 수정합니다. `0001_reactions.sql`은 받은 반응을 보존하고 방 전체 효과에는 최신 15초만 전달합니다. `GET /v1/reactions/received`는 인증된 본인 이력만 반환합니다.

`worker/rooms.js`는 상위 `server/rooms.js`에서 동기화합니다. `0002_multiple_rooms.sql`은 기존 참여를 보존해 최대 5개 방 참여와 서버 저장 방 선택을 지원합니다. `POST /v1/rooms/switch`는 참여한 방만 선택하며 `POST /v1/rooms/transfer`는 현재 방장과 같은 방 참여자를 검증해 권한을 넘깁니다. 기존 마이그레이션은 수정하지 않습니다.

`0003_playback_timing.sql`은 기존 재생 행에 nullable `timing` 열만 추가합니다. 위치·곡 길이·재생 배속을 현재 곡과 연결하고 기존 `received_at`을 서버 기준 시각으로 사용합니다. 클라이언트 시각은 저장하지 않으며, 위치 정보가 없는 이전 클라이언트도 계속 동작합니다. `worker/timing.js`는 상위 `extension/playback-timing.js`에서 검사·패키징 시 동기화합니다.
