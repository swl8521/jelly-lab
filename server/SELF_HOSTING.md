# 자체 서버 운영

단일 Node 프로세스가 정적 파일과 공유 API(희귀 돌·국가 랭킹·인터넷 생명체)를 제공한다.
`npm run build`의 `dist/`가 필요하며 PM2는 단일 fork로 실행한다. 공유 기록을 한 파일에
쥐고 있으므로 프로세스가 둘이면 안 된다.

| 공개 주소 | 로컬 프로세스 | 역할 |
|---|---|---|
| `https://moon.yeoul.dev` | `127.0.0.1:3200` | 정적 파일 + 공유 API (로컬 코드 기준) |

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

## 저장소 접근

**저장소는 2026-12-01에 공개로 바꿨다.** 서버에 GitHub 자격 증명이 없어도
`seonghyeon`과 똑같이 https로 익명 clone·pull이 된다. 배포 키나 토큰은 쓰지 않는다.

다시 비공개로 돌린다면 서버에 읽기 전용 배포 키를 등록하고 remote를
`git@github.com:swl8521/jelly-lab.git`로 바꿔야 한다.

**배포 전에 로컬 커밋을 `origin`에 푸시해야 서버가 받을 수 있다.**

데이터베이스는 쓰지 않는다. 공유 기록은 `data/`의 JSON 파일뿐이고, 라우터가 없어
SPA 리라이트도 필요 없다. 자산을 사이트 루트에서 제공하므로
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
- 임시 Tunnel 주소에서 채집·업그레이드·달 지도·국가 랭킹 동작
- 모바일에서 한 손가락 드래그로 이동, 두 손가락으로 회전하는지 확인
- WebGL을 끈 브라우저에서 빈 화면이 아니라 안내 문구가 보이는지 확인

이 서버의 터널은 대시보드 관리형(`tunnel run --token-file`)이므로 공개 호스트명이
서버 파일이 아니라 Cloudflare Zero Trust 대시보드에 있다. 서버에서는 바꿀 수 없다.
`moon.yeoul.dev`는 아직 DNS에 없다(이름 해석 실패). 등록하면 대시보드가 레코드를 만든다.

Zero Trust → Networks → Tunnels → 해당 터널 → Public Hostname 에서 추가한다.

| Subdomain | Domain | Service |
|---|---|---|
| `moon` | `yeoul.dev` | `HTTP` → `127.0.0.1:3200` |

DNS 레코드는 대시보드가 알아서 만든다.

## 3. 이후 배포

```bash
cd ~/apps/jelly-lab
bash server/scripts/deploy.sh
```

스크립트는 코드를 받은 뒤 린트와 테스트, 빌드를 모두 통과해야 PM2를 갱신한다.
마지막에 `/healthz`와 `/`를 다시 검사한다.

**헬스체크가 하는 일과 하지 않는 일.** 1초 간격으로 30번까지 기다린다. `fork` 모드에
인스턴스 하나라 `reload`는 사실상 껐다 켜기이고, 진입점이 `listen` 전에 달 고도 격자를
읽으므로 **첫 한두 번은 비는 것이 정상**이다 — 그래서 재시도 중에는 조용히 기다리고
몇 번째에 붙었는지만 찍는다. 끝내 실패하면 **되돌리지 않는다**: 그때는 새 빌드가 이미
올라간 뒤이고 공개 주소가 깨져 있다는 뜻이므로, 스크립트가 `pm2 describe`와 로그 끝
50줄을 같이 찍고 1로 끝낸다.

검사를 PM2 갱신보다 앞으로 옮길 수는 없다. 그러면 옛 프로세스를 확인하는 꼴이라 새 빌드가
뜨는지는 영영 모른다. **무중단으로 만들 수도 없다** — 공유 월드가 프로세스 메모리에 있어
`cluster`로 인스턴스를 늘리면 방이 둘로 갈라진다. 배포마다 몇 초 끊기는 것은 그 대가다.

PM2 주의: `pm2 startOrReload`는 이미 등록된 프로세스의 `script` 경로를 갱신하지 않는다.
진입점 파일을 바꾸면 옛 파일이 계속 실행되고, 프로세스는 `online`으로 보이면서 포트는
열리지 않을 수 있다. 배포 스크립트가 경로가 다를 때 `pm2 delete` 후 다시 띄우도록 처리한다.
수동으로 겪었다면 `pm2 delete jelly-lab-web && pm2 start ecosystem.config.cjs && pm2 save`로 푼다.

문제가 생기면 `pm2 logs jelly-lab-web`을 먼저 확인한다. 이전 커밋으로 되돌릴 때는
복구할 커밋을 명시적으로 체크아웃한 뒤 같은 배포 스크립트를 실행한다.

## 운영자 전용 API

`JELLY_ADMIN_TOKEN` 환경변수를 설정한 프로세스만 생명체를 손으로 부화시킬 수 있다
(`POST /api/shared/creatures`, [인터넷 생명체](../docs/CREATURES.md)).
본문에 `lat`·`lon`을 넣으면 그 자리에서 태어나게 할 수 있다(연출 확인용).
설정하지 않으면 그 API는 누구에게도 열리지 않는다. PM2에 넣으려면
`ecosystem.config.cjs`의 `env`에 추가하고 `pm2 delete` 후 다시 띄운다.
값은 저장소에 적지 않는다.

## 공유 기록 파일

> **`data/judge.json`은 기록이 아니라 달 그 자체다.** 2026-12-14부터 돌의 등급은 이
> 파일의 키로 정한다(HMAC). 바뀌거나 사라지면 **달의 모든 돌이 다른 것이 되고**, 누가
> 채운 도감도 그 순간 땅과 맞지 않게 된다. 새 키가 저절로 만들어지므로 조용히 그렇게
> 된다 — 다른 무엇보다 먼저 백업한다. 개발 서버는 `data/judge.dev.json`을 따로 쓴다.

기록 파일은 넷이고, 그 위에 판정 키 파일이 하나 더 있다. 표본 분석 `data/lab.json`(`JELLY_LAB`)이 2026-12-14에 늘었다 —
브라우저 토큰을 키 해시로만 적고, 분석 중인 표본과 아직 수령하지 않은 결과를 든다.

> **`data/lab.json`은 넷 중에서도 먼저 백업한다.** 2026-12-14부터 이 파일이 **플레이어
> 기록의 정본**이다. 돌멩이·도감·구역 집계·연구소 레벨이 여기 있고(페이지의
> `localStorage`는 사본이다), 탐사자 코드도 여기 적힌 `secret`으로 해시해 둔다. 그래서
> **`secret`을 잃으면 모든 탐사자 코드와 모든 행의 키가 함께 죽는다** — 쿠키가 남아
> 있어도 아무도 제 기록을 찾지 못한다. 파일을 통째로 백업하면 `secret`도 함께 간다.
나머지 셋은 희귀 이상 돌을 누가 가져갔는지 적은 `data/rocks.json`(환경변수
`JELLY_ROCKS`), 국가 점수 `data/nations.json`(`JELLY_NATIONS`), 인터넷 생명체
`data/creatures.json`(`JELLY_CREATURES`)이다. 아래 설명은 넷 다에 해당한다 — 모두
임시 파일에 쓴 뒤 `rename`으로 갈아 끼우고, 프로세스가 하나여야 한다. 돌 기록을 지우면
**달 전체의 희귀 돌이 다시 무주공산이 된다**(플레이어 브라우저에 남은 도감 기록은
그대로이지만, 같은 돌을 남이 다시 캘 수 있다).
배포가 갈아치우는 `dist`가 아니라 저장소 옆에 있으므로 배포로 지워지지 않는다. 임시
파일에 쓴 뒤 `rename`으로 갈아 끼우니, 잘못된 순간에 프로세스가 죽어도 **마지막으로
저장된 파일**이 남는다.

- 백업할 것이 있다면 이 파일들이다. `cp data/rocks.json data/rocks.$(date +%F).json`.
- 지우면 그 기록은 사라진다. 복구 수단은 백업뿐이다.
- 프로세스가 하나여야 한다(PM2 `fork`, 인스턴스 1). 두 프로세스가 같은 파일을 쥐면
  나중에 쓴 쪽이 이긴다.

## 캐시 정책

| 대상 | 헤더 |
|---|---|
| `/assets/*` (파일명에 해시) | `public, max-age=31536000, immutable` |
| `index.html`과 그 외 루트 파일 | `no-cache` |
| `/healthz` | `no-store` |

배포 후 새 자산은 새 파일명을 받으므로, 문서만 다시 받으면 즉시 반영된다.
