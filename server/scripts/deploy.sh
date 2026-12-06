#!/usr/bin/env bash
# 집 서버에서 실행: 최신 코드로 정적 빌드를 만들고 PM2를 갱신한다.
# 사용: ~/apps/jelly-lab/server/scripts/deploy.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WEB_PORT="${PORT:-3200}"

# fork 모드에 인스턴스 하나라 reload는 사실상 껐다 켜기이고, 진입점이 listen 전에
# 달 고도 격자를 읽는다. 그래서 첫 한두 번은 포트가 비어 있는 것이 정상이다 -
# 재시도 중에는 조용히 기다리고(-s), 끝내 안 되면 그때 한 번 소리내어 찍는다.
# 그러지 않으면 성공한 배포가 curl: (7) 한 줄 때문에 실패처럼 보인다.
wait_for_url() {
  local name="$1"
  local url="$2"
  local attempts="${3:-30}"

  for ((i = 1; i <= attempts; i++)); do
    if curl -fs --max-time 3 "$url" > /dev/null; then
      echo "✔ $name ($i번째 시도)"
      return 0
    fi
    sleep 1
  done

  echo "✘ $name 응답 실패: $url" >&2
  curl -fsS --max-time 3 "$url" > /dev/null || true
  return 1
}

# 체크가 끝내 실패하면 이미 새 빌드가 올라간 뒤다(되돌리지 않는다). 무엇을 봐야
# 하는지 찾아다니지 않도록, 끝내기 전에 프로세스 상태와 로그 끝을 같이 찍는다.
report_failure() {
  echo "" >&2
  echo "▶ 배포가 끝나지 않았습니다. 새 빌드는 이미 올라가 있고 되돌리지 않았습니다." >&2
  echo "▶ pm2 상태" >&2
  pm2 describe jelly-lab-web >&2 || true
  echo "▶ 로그 끝 50줄" >&2
  pm2 logs jelly-lab-web --nostream --lines 50 >&2 || true
}

echo "▶ git pull ($REPO_DIR)"
git -C "$REPO_DIR" pull --ff-only

echo "▶ dependencies"
cd "$REPO_DIR"
HUSKY=0 npm ci --no-audit --no-fund

echo "▶ quality checks"
npm run lint
npm run test

echo "▶ production build"
npm run build

echo "▶ pm2 reload"
mkdir -p "$REPO_DIR/logs"

# startOrReload는 이미 등록된 프로세스의 script 경로를 갱신하지 않는다.
# 진입점이 바뀐 배포에서 옛 파일이 계속 실행되므로, 다를 때만 지우고 새로 띄운다.
EXPECTED_SCRIPT="$REPO_DIR/server/start.mjs"
RUNNING_SCRIPT="$(pm2 jlist 2>/dev/null | node -e '
let input = "";
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  try {
    const app = JSON.parse(input).find((item) => item.name === "jelly-lab-web");
    console.log(app ? app.pm2_env.pm_exec_path : "");
  } catch { console.log(""); }
});
')"

if [ -n "$RUNNING_SCRIPT" ] && [ "$RUNNING_SCRIPT" != "$EXPECTED_SCRIPT" ]; then
  echo "  진입점이 바뀌었습니다: $RUNNING_SCRIPT -> $EXPECTED_SCRIPT"
  pm2 delete jelly-lab-web
fi

pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save

echo "▶ health check"
trap report_failure ERR
wait_for_url "정적 서버" "http://127.0.0.1:${WEB_PORT}/healthz"
wait_for_url "첫 화면" "http://127.0.0.1:${WEB_PORT}/"
trap - ERR
echo "✔ done"
