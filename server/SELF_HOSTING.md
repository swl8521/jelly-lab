# 자체 서버 운영

`seonghyeon` 저장소와 같은 방식으로 운영한다. 빌드 결과는 정적 파일이므로 프로세스가 하나다.

| 공개 주소 | 로컬 프로세스 | 역할 |
|---|---|---|
| `https://jelly.yeoul.dev` | `127.0.0.1:3200` | `dist/`의 정적 파일 제공 |

프로세스는 로컬 주소에만 바인딩한다. 방화벽으로 포트를 공개하지 않고
Cloudflare Tunnel이 TLS와 외부 연결을 담당한다.

## 서버 점검 결과 (2026-12-01)

운영자 계정으로 SSH 접속해 확인했다. 접속 주소와 계정은 저장소에 적지 않는다.

| 항목 | 확인된 값 |
|---|---|
| 접속 | 키 인증 가능. Ubuntu, OpenSSH 10.2p1 |
| 설치 | node 22.23.5, npm 10.9.9, pm2 7.1.2, cloudflared 2026.10.7, git 2.53.0 |
| **3200** | **비어 있음.** 그래서 이 포트를 쓴다 |
| 터널 | `cloudflared tunnel run --token-file` (**대시보드 관리형**) |
| 여유 | 디스크·메모리 모두 충분 |
| 앱 위치 | `~/apps/` 아래에 다른 프로젝트도 함께 운영 중 |

서버에 `nvm`이 없어 `.nvmrc`는 적용되지 않는다. 시스템 node 22.23.5가 쓰이며
`.nvmrc`의 22.14.0과 같은 메이저라 lockfile 설치에는 문제가 없다.

## 저장소 접근 (배포 전 필수)

**`jelly-lab`은 현재 비공개 저장소이고, 서버에는 GitHub 자격 증명이 없다.**
서버의 `seonghyeon`은 공개 저장소라 https로 익명 clone이 되지만, 같은 방법으로
`jelly-lab`은 받을 수 없다(`could not read Username`). GitHub용 SSH 키도 없다
(`git@github.com: Permission denied (publickey)`). 다음 중 하나를 먼저 정한다.

1. 저장소를 공개로 바꾼다. `seonghyeon`과 같아져 추가 설정이 없다.
2. **배포 키(Deploy key)를 쓴다.** 서버에서 키를 만들어 공개키를 저장소의
   Deploy keys에 읽기 전용으로 등록하고, remote를 `git@github.com:swl8521/jelly-lab.git`로 둔다.
   비공개를 유지하면서 읽기만 허용하므로 권장한다.
3. 개인 액세스 토큰을 서버의 credential store에 넣는다. 토큰 관리 부담이 늘어난다.

배포 전에 로컬 커밋을 `origin`에 푸시해야 서버가 받을 수 있다.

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

현재 서버의 cloudflared는 **대시보드 관리형**으로 이미 실행 중이므로 설정 파일을
새로 만들 필요가 없다. 공개 호스트명만 대시보드에서 추가한다(아래 2단계).
`cloudflared.example.yml`은 파일 기반으로 운영할 때를 위한 예시로만 둔다.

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

이 서버의 터널은 대시보드 관리형(`tunnel run --token-file`)이므로 공개 호스트명이
서버 파일이 아니라 Cloudflare Zero Trust 대시보드에 있다. 서버에서는 바꿀 수 없다.
`jelly.yeoul.dev`는 아직 DNS에 없다(이름 해석 실패). 등록하면 대시보드가 레코드를 만든다.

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

PM2 주의: `pm2 startOrReload`는 이미 등록된 프로세스의 `script` 경로를 갱신하지 않는다.
진입점 파일을 바꾸면 옛 파일이 계속 실행되고, 프로세스는 `online`으로 보이면서 포트는
열리지 않을 수 있다. 배포 스크립트가 경로가 다를 때 `pm2 delete` 후 다시 띄우도록 처리한다.
수동으로 겪었다면 `pm2 delete jelly-lab-web && pm2 start ecosystem.config.cjs && pm2 save`로 푼다.

문제가 생기면 `pm2 logs jelly-lab-web`을 먼저 확인한다. 이전 커밋으로 되돌릴 때는
복구할 커밋을 명시적으로 체크아웃한 뒤 같은 배포 스크립트를 실행한다.

## 캐시 정책

| 대상 | 헤더 |
|---|---|
| `/assets/*` (파일명에 해시) | `public, max-age=31536000, immutable` |
| `index.html`과 그 외 루트 파일 | `no-cache` |
| `/healthz` | `no-store` |

배포 후 새 자산은 새 파일명을 받으므로, 문서만 다시 받으면 즉시 반영된다.
