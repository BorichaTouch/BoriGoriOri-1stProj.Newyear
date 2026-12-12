# 보리꼬리오리 — 연말·새해 설문 사이트

`index.html` 한 파일로 동작하는 정적 사이트입니다.

## 기능
- 스크롤하면 텍스트가 한 줄씩 나타남 (1차 설문 영역은 고정)
- 입력 칸 직접 입력, 자동 저장(이 브라우저), 서버 설정 시 IP별 저장
- 제출 → 응답이 서버(Cloudflare Worker)에 저장됨. 제출한 사람의 기기로는 파일이 내려받아지지 않음 (서버 미설정 시에만 엑셀 다운로드)
- 하단 인스타그램 / 메일 쓰기 링크

## 1. GitHub Pages로 올리기
1. 새 저장소 생성 후 `index.html` 업로드
2. Settings → Pages → Branch: `main` / root → Save
3. `https://아이디.github.io/저장소/` 에서 확인

이 상태(서버 없음)에서는 진행 상황이 **각자 브라우저**에 저장되고, 엑셀은 **제출한 사람의 기기**에 내려받아집니다.

## 2. (선택) IP별 저장 + 응답 모아 보기: Cloudflare Worker
GitHub Pages는 정적 호스팅이라 IP를 알 수 없어서, 무료 Cloudflare Worker가 필요합니다.
```
cd worker
npx wrangler kv namespace create SURVEY     # 출력된 id를 wrangler.toml에 입력
npx wrangler secret put ADMIN_TOKEN         # 내보내기용 비밀번호
npx wrangler secret put IP_SALT             # 아무 긴 문자열
npx wrangler deploy
```
배포 후 출력된 주소를 `index.html`의 `CONFIG.API`에 넣으세요. `wrangler.toml`의 `ALLOWED_ORIGIN`은 내 Pages 주소로 바꿉니다.

- 응답 내려받기: `admin.html` 페이지(예: `https://아이디.github.io/저장소/admin.html`)에서 관리자 비밀번호(`ADMIN_TOKEN`)를 입력하면, 한 사람당 `[1차]_이름_닉네임_연월일.xlsx` 한 개씩 묶인 zip이 내려받아집니다. 같은 페이지에서 응답 목록 확인, 개별 받기, 삭제(되돌릴 수 없음)도 할 수 있습니다.
- IP는 SHA-256 해시로만 저장되며 임시저장은 90일 뒤 삭제됩니다.
- 같은 와이파이·공용 IP 사용자는 같은 임시저장을 공유할 수 있어, 이름·전화번호는 기본적으로 서버에 저장하지 않습니다(`CONFIG.SYNC_PRIVATE`).
- 전화번호를 수집하므로 실제 운영 시 개인정보 처리 방침을 확인하세요.

## 폰트
`fonts/` 폴더의 Korail(woff2)을 사용합니다. 폰트 파일 라이선스를 확인하고, 공개 저장소에 올릴 때 재배포 조건을 점검하세요.
