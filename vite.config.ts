import react from '@vitejs/plugin-react'
import { normalizePath } from 'vite'
import { defineConfig } from 'vitest/config'
import { createSharedApi } from './server/shared-api.mjs'
import { createRocks } from './server/rocks.mjs'
import { createNations } from './server/nations.mjs'
import { createCreatures } from './server/creatures.mjs'
import { createLab } from './server/lab.mjs'
import { createJudge } from './server/judge.mjs'

/**
 * The registers the dev and preview servers share with the page.
 *
 * 개발 기록은 서비스 파일과 섞지 않는다.
 */
function devRegisters() {
  // 무엇이 희귀한지는 이 키가 정한다. 등록부마다 따로 만들면 서로 다른 달을 보게 되므로
  // 하나를 만들어 모두에게 넘긴다. 개발용 키는 서비스 키와 섞지 않는다.
  const judge = createJudge({ file: 'data/judge.dev.json' });
  const rocks = createRocks({ file: 'data/rocks.dev.json', judge });
  const nations = createNations({ file: 'data/nations.dev.json' });
  const creatures = createCreatures({ file: 'data/creatures.dev.json' });
  const lab = createLab({ file: 'data/lab.dev.json', judge });
  // The dev server takes a fixed admin token when none is in the environment.
  // Only this server and `vite preview` do; the real one (server/start.mjs)
  // stays shut without `JELLY_ADMIN_TOKEN`. Hatching a creature by hand is
  // the only way to watch a birth, and a token that has to be exported into
  // the right window first is a footgun, not a safeguard, on localhost.
  const api = createSharedApi({
    rocks, nations, creatures, lab, judge,
    adminToken: process.env.JELLY_ADMIN_TOKEN || 'dev',
  });
  return {
    api,
    creatures,
    close() { api.close(); rocks.close(); nations.close(); creatures.close(); lab.close(); },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'shared-moon-api',
    handleHotUpdate({ file, server }) {
      const path = normalizePath(file);
      const root = normalizePath(server.config.root);
      const relative = path.startsWith(root + '/') ? path.slice(root.length + 1) : '';
      if (!relative.includes('.test.') && relative === 'server/shared-api.mjs') {
        // The API closure retains its old registers after HMR; a fresh server
        // replaces both, where browser-only HMR would leave the old ones.
        server.config.logger.info('공유 API 코드 변경: 개발 서버를 다시 시작합니다.');
        void server.restart().catch (error => server.config.logger.error(String(error)));
        return [];
      }
    },
    configureServer(server) {
      const shared = devRegisters();
      server.middlewares.use((request, response, next) => {
        // The creatures are the site's own traffic, in development as well,
        // so a crawler can be imitated with `curl` against the dev server.
        shared.creatures.note(request);
        if (!shared.api.handle(request, response)) next();
      });
      server.httpServer?.once('close', shared.close);
    },
    configurePreviewServer(server) {
      const shared = devRegisters();
      server.middlewares.use((request, response, next) => {
        shared.creatures.note(request);
        if (!shared.api.handle(request, response)) next();
      });
      server.httpServer.once('close', shared.close);
    },
  }],
  test: {
    // These tests are CPU bound, and several run a real server. Run together
    // they compete for cores, and a file that takes five seconds on its own
    // has been seen taking thirty, failing on the default five-second limit
    // while nothing was actually wrong. A generous ceiling still catches a
    // test that hangs.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Two pools, because one will not do.
    //
    // The default worker pools (threads, forks) have been seen failing to
    // start on this machine: every file dies before its first `it` with
    // "Vitest failed to find the current suite", a one-line test included, on
    // an empty config and a clean checkout alike. `vmThreads` starts, so the
    // suite runs in it.
    //
    // `vite-shared` is the exception: it boots a real Vite dev server, and
    // Vite loads its config through rolldown's native binding, which will not
    // take plugins built inside a VM context. It keeps a process pool.
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          pool: "vmThreads",
          // A project does not take the root's limits, so they are repeated.
          testTimeout: 60_000,
          hookTimeout: 60_000,
          exclude: ["**/node_modules/**", "**/dist/**", "server/vite-shared.test.mjs"],
        },
      },
      {
        extends: true,
        test: {
          name: "dev-server", pool: "forks", include: ["server/vite-shared.test.mjs"],
          testTimeout: 60_000, hookTimeout: 60_000,
        },
      },
    ],
  },
})
