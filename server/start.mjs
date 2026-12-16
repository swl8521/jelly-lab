// PM2가 실행하는 진입점.
// static-server.mjs는 부수효과 없는 모듈로 두고, 여기서만 listen한다.
// PM2 fork 모드에서는 process.argv[1]이 PM2 래퍼라 "직접 실행" 판정을 쓸 수 없다.
import { resolve } from "node:path";
import { createStaticServer } from "./static-server.mjs";
import { createSharedApi } from "./shared-api.mjs";
import { createCreatures } from "./creatures.mjs";
import { createStones } from "./stones.mjs";

const root = resolve(process.env.STATIC_ROOT ?? "dist");
const port = Number(process.env.PORT ?? 3200);
const host = process.env.HOST ?? "127.0.0.1";

// 공유 기록은 빌드 산출물(root)이 아니라 저장소 옆 data/에 둔다.
// 배포가 dist를 갈아치워도 기록은 남아야 한다.
// 접속하면 발밑에 돌멩이 하나가 놓인다. 줄 단위로 덧붙이기만 하므로 파일이 자라도
// 통째로 다시 쓰지 않는다(2026-12-15, 로드맵 A절 2-라).
// Stones are available for contact checks along independent creature paths.
const stones = createStones({ file: process.env.JELLY_STONES ?? "data/stones.jsonl" });
// The creatures are this server's own traffic, read as it is answered, so the
// register is wired to the request hook below as well as to the API.
// It is handed two functions rather than the stones themselves: a creature
// reads standing stones for contact checks, never to choose a destination.
const creatures = createCreatures({
  file: process.env.JELLY_CREATURES ?? "data/creatures.jsonl",
  standingStones: () => stones.map().stones,
  takeStone: (n, by, at) => stones.take(n, by, at),
});
const api = createSharedApi({ creatures, stones });
const server = createStaticServer(root, api, request => creatures.note(request));
server.on("close", () => {
  api.close();
  creatures.close();
  stones.close();
});
// PM2가 멈출 때도 마지막 기록을 남긴다.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    creatures.close();
    stones.close();
    process.exit(0);
  });
}
server.listen(port, host, () => {
  console.log(`jelly-lab server: http://${host}:${server.address().port} (${root})`);
});
