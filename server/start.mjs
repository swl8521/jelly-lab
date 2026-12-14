// PM2가 실행하는 진입점.
// static-server.mjs는 부수효과 없는 모듈로 두고, 여기서만 listen한다.
// PM2 fork 모드에서는 process.argv[1]이 PM2 래퍼라 "직접 실행" 판정을 쓸 수 없다.
import { resolve } from "node:path";
import { createStaticServer } from "./static-server.mjs";
import { createSharedApi } from "./shared-api.mjs";
import { createRocks } from "./rocks.mjs";
import { createNations } from "./nations.mjs";
import { createCreatures } from "./creatures.mjs";
import { createLab } from "./lab.mjs";
import { createJudge } from "./judge.mjs";

const root = resolve(process.env.STATIC_ROOT ?? "dist");
const port = Number(process.env.PORT ?? 3200);
const host = process.env.HOST ?? "127.0.0.1";

// 공유 기록은 빌드 산출물(root)이 아니라 저장소 옆 data/에 둔다.
// 배포가 dist를 갈아치워도 기록은 남아야 한다.
// 무엇이 희귀한지는 이 키가 정한다. 키는 저장소에 없고 data/judge.json에만 있으며,
// 바뀌거나 사라지면 달의 모든 돌이 다른 것이 된다(2026-12-14, 3단계).
const judge = createJudge({ file: process.env.JELLY_JUDGE ?? "data/judge.json" });
// 희귀 돌은 모두가 함께 쓰는 자원이라 누가 가져갔는지를 남긴다.
const rocks = createRocks({ file: process.env.JELLY_ROCKS ?? "data/rocks.json", judge });
// 랭킹은 국가별이다. 나라의 점수는 사람이 떠나도 남아야 한다.
const nations = createNations({ file: process.env.JELLY_NATIONS ?? "data/nations.json" });
// The creatures are this server's own traffic, read as it is answered, so the
// register is wired to the request hook below as well as to the API.
const creatures = createCreatures({ file: process.env.JELLY_CREATURES ?? "data/creatures.json" });
const lab = createLab({ file: process.env.JELLY_LAB ?? "data/lab.json", judge });
const api = createSharedApi({ rocks, nations, creatures, lab, judge });
const server = createStaticServer(root, api, request => creatures.note(request));
server.on("close", () => {
  api.close();
  rocks.close();
  nations.close();
  creatures.close();
  lab.close();
});
// PM2가 멈출 때도 마지막 기록을 남긴다.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    rocks.close();
    nations.close();
    creatures.close();
    lab.close();
    process.exit(0);
  });
}
server.listen(port, host, () => {
  console.log(`jelly-lab server: http://${host}:${server.address().port} (${root})`);
});
