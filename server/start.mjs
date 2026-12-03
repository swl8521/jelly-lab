// PM2가 실행하는 진입점.
// static-server.mjs는 부수효과 없는 모듈로 두고, 여기서만 listen한다.
// PM2 fork 모드에서는 process.argv[1]이 PM2 래퍼라 "직접 실행" 판정을 쓸 수 없다.
import { resolve } from "node:path";
import { createStaticServer } from "./static-server.mjs";
import { createSharedApi } from "./shared-api.mjs";
import { SharedWorld, encodeSnapshot, IDLE_MS } from "../dist-ssr/SharedWorld.js";

const root = resolve(process.env.STATIC_ROOT ?? "dist");
const port = Number(process.env.PORT ?? 3200);
const host = process.env.HOST ?? "127.0.0.1";

// The page tells the player why their jelly went, so both sides count the
// same five minutes.
const api = createSharedApi(new SharedWorld(), { encodeSnapshot, abandonMs: IDLE_MS });
const server = createStaticServer(root, api);
server.on("close", () => api.close());
server.listen(port, host, () => {
  console.log(`jelly-lab server: http://${host}:${server.address().port} (${root})`);
});
