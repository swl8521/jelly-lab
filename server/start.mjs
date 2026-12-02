// PM2가 실행하는 진입점.
// static-server.mjs는 부수효과 없는 모듈로 두고, 여기서만 listen한다.
// PM2 fork 모드에서는 process.argv[1]이 PM2 래퍼라 "직접 실행" 판정을 쓸 수 없다.
import { resolve } from "node:path";
import { createStaticServer } from "./static-server.mjs";

const root = resolve(process.env.STATIC_ROOT ?? "dist");
const port = Number(process.env.PORT ?? 3200);
const host = process.env.HOST ?? "127.0.0.1";

createStaticServer(root).listen(port, host, () => {
  console.log(`jelly-lab static server: http://${host}:${port} (${root})`);
});
