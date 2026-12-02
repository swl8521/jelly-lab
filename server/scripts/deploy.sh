#!/usr/bin/env bash
# 집 서버에서 실행: 최신 코드로 정적 빌드를 만들고 PM2를 갱신한다.
# 사용: ~/apps/jelly-lab/server/scripts/deploy.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WEB_PORT="${PORT:-3200}"

wait_for_url() {
  local name="$1"
  local url="$2"
  local attempts="${3:-30}"

  for ((i = 1; i <= attempts; i++)); do
    if curl -fsS --max-time 3 "$url" > /dev/null; then
      echo "✔ $name"
      return 0
    fi
    sleep 1
  done

  echo "✘ $name 응답 실패: $url" >&2
  return 1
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
wait_for_url "정적 서버" "http://127.0.0.1:${WEB_PORT}/healthz"
wait_for_url "첫 화면" "http://127.0.0.1:${WEB_PORT}/"
echo "✔ done"
