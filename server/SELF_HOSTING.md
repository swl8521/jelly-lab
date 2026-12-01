# 자체 서버 운영

`seonghyeon` 저장소와 같은 방식으로 운영한다. 빌드 결과는 정적 파일이므로 프로세스가 하나다.

| 공개 주소 | 로컬 프로세스 | 역할 |
|---|---|---|
| `https://jelly.yeoul.dev` | `127.0.0.1:3200` | `dist/`의 정적 파일 제공 |

프로세스는 로컬 주소에만 바인딩한다. 방화벽으로 포트를 공개하지 않고
Cloudflare Tunnel이 TLS와 외부 연결을 담당한다.
포트 3200은 `seonghyeon`의 3000·4000과 겹치지 않게 골랐다.

젤리 실험실은 서버 API나 데이터베이스를 쓰지 않는다. 환경변수와 비밀값이 없고,
라우터가 없어 SPA 리라이트도 필요 없다. 자산을 사이트 루트에서 제공하므로
`vite.config.ts`의 `base`는 기본값을 그대로 둔다. 하위 경로로 옮기면 그때 `base`를 설정한다.

## 1. 최초 준비

Node.js는 `.nvmrc`의 22.14.0을 쓴다. Git, PM2, cloudflared를 설치하고 저장소를 복제한다.

```bash
git clone https://github.com/swl8521/jelly-lab.git ~/apps/jelly-lab
cd ~/apps/jelly-lab
HUSKY=0 npm ci
npm run build
```

`cloudflared.example.yml`을 `/etc/cloudflared/config.yml`로 복사하고 터널 ID와
인증 파일을 설정한다. 설정 검증 후 서비스를 시작한다.

```bash
cloudflared tunnel ingress validate
sudo systemctl enable --now cloudflared
```

도메인을 넘기기 전에 로컬에서 먼저 확인한다.

```bash
bash server/scripts/deploy.sh
curl -fsS http://127.0.0.1:3200/healthz
curl -I http://127.0.0.1:3200/
```

## 2. 도메인 전환 전 확인

- `pm2 status`에서 `jelly-lab-web`이 `online`
- 로컬 `/healthz`가 200, `/`가 200이고 `content-type: text/html`
- 자산 응답에 `cache-control: public, max-age=31536000, immutable`
- 임시 Tunnel 주소에서 낙하·잡기·리셋·일시정지·진단 보기 동작
- 모바일에서 드래그로 젤리와 카메라가 각각 움직이는지 확인
- WebGL을 끈 브라우저에서 빈 화면이 아니라 안내 문구가 보이는지 확인

터널이 대시보드 관리형(`tunnel run --token-file`)이면 공개 호스트명은 서버 파일이
아니라 Cloudflare Zero Trust 대시보드에 있다. 서버에서는 바꿀 수 없다.

Zero Trust → Networks → Tunnels → 해당 터널 → Public Hostname 에서 추가한다.

| Subdomain | Domain | Service |
|---|---|---|
| `jelly` | `yeoul.dev` | `HTTP` → `127.0.0.1:3200` |

DNS 레코드는 대시보드가 알아서 만든다.

## 3. 이후 배포

```bash
cd ~/apps/jelly-lab
bash server/scripts/deploy.sh
```

스크립트는 코드를 받은 뒤 린트와 테스트, 빌드를 모두 통과해야 PM2를 갱신한다.
마지막에 `/healthz`와 `/`를 다시 검사한다.

문제가 생기면 `pm2 logs jelly-lab-web`을 먼저 확인한다. 이전 커밋으로 되돌릴 때는
복구할 커밋을 명시적으로 체크아웃한 뒤 같은 배포 스크립트를 실행한다.

## 캐시 정책

| 대상 | 헤더 |
|---|---|
| `/assets/*` (파일명에 해시) | `public, max-age=31536000, immutable` |
| `index.html`과 그 외 루트 파일 | `no-cache` |
| `/healthz` | `no-store` |

배포 후 새 자산은 새 파일명을 받으므로, 문서만 다시 받으면 즉시 반영된다.
