// 자체 서버 운영용 PM2 설정.
// 정적 빌드 결과만 로컬 주소로 제공하고, 외부 연결은 Cloudflare Tunnel이 담당한다.
module.exports = {
  apps: [
    {
      name: "jelly-lab-web",
      script: "server/static-server.mjs",
      cwd: __dirname,
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "200M",
      kill_timeout: 6000,
      listen_timeout: 10000,
      time: true,
      out_file: "logs/web-out.log",
      error_file: "logs/web-error.log",
      merge_logs: true,
      env: {
        NODE_ENV: "production",
        // seonghyeon이 3000·4000을 사용하므로 겹치지 않는 포트를 쓴다.
        PORT: "3200",
        HOST: "127.0.0.1",
        STATIC_ROOT: "dist",
      },
    },
  ],
};
