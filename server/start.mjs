// PM2가 실행하는 진입점.
// static-server.mjs는 부수효과 없는 모듈로 두고, 여기서만 listen한다.
// PM2 fork 모드에서는 process.argv[1]이 PM2 래퍼라 "직접 실행" 판정을 쓸 수 없다.
import { resolve } from "node:path";
import { createStaticServer } from "./static-server.mjs";
import { createSharedApi } from "./shared-api.mjs";
import { createPlayers } from "./players.mjs";
import { createRocks } from "./rocks.mjs";
import { createNations } from "./nations.mjs";
import { createCreatures } from "./creatures.mjs";
import { readMoonGround } from "./moon-ground.mjs";
import { SharedWorld, encodeSnapshot, roundGroundFrom, IDLE_MS } from "../dist-ssr/SharedWorld.js";

const root = resolve(process.env.STATIC_ROOT ?? "dist");
const port = Number(process.env.PORT ?? 3200);
const host = process.env.HOST ?? "127.0.0.1";

// The page tells the player why their jelly went, so both sides count the
// same five minutes.
// 바닥이 달 지형이므로, 물리가 쓸 고도 격자를 세우기 전에 읽어 둔다.
const ground = await readMoonGround(root, roundGroundFrom);
// 개인 기록은 빌드 산출물(root)이 아니라 저장소 옆 data/에 둔다.
// 배포가 dist를 갈아치워도 기록은 남아야 한다.
const players = createPlayers({ file: process.env.JELLY_PLAYERS ?? "data/players.json" });
// 희귀 돌은 모두가 함께 쓰는 자원이라 누가 가져갔는지도 data/에 남긴다.
const rocks = createRocks({ file: process.env.JELLY_ROCKS ?? "data/rocks.json" });
// 랭킹은 국가별이다. 나라의 점수는 사람이 떠나도 남아야 하므로 역시 data/에 둔다.
const nations = createNations({ file: process.env.JELLY_NATIONS ?? "data/nations.json" });
// The creatures are this server's own traffic, read as it is answered, so the
// register is wired to the request hook below as well as to the API.
const creatures = createCreatures({ file: process.env.JELLY_CREATURES ?? "data/creatures.json" });
const api = createSharedApi(
  new SharedWorld({ ground: ground ?? undefined }),
  { encodeSnapshot, abandonMs: IDLE_MS, players, rocks, nations, creatures },
);
const server = createStaticServer(root, api, request => creatures.note(request));
server.on("close", () => {
  api.close();
  players.close();
  rocks.close();
  nations.close();
  creatures.close();
});
// PM2가 멈출 때도 마지막 기록을 남긴다.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    players.close();
    rocks.close();
    nations.close();
    creatures.close();
    process.exit(0);
  });
}
server.listen(port, host, () => {
  console.log(`jelly-lab server: http://${host}:${server.address().port} (${root})`);
});
