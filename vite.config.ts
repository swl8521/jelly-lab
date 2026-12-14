import react from '@vitejs/plugin-react'
import { normalizePath } from 'vite'
import { defineConfig } from 'vitest/config'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createSharedApi } from './server/shared-api.mjs'
import { createPlayers } from './server/players.mjs'
import { createRocks } from './server/rocks.mjs'
import { createNations } from './server/nations.mjs'
import { createCreatures } from './server/creatures.mjs'
import { readMoonGround } from './server/moon-ground.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'shared-jelly-api',
    handleHotUpdate({ file, server }) {
      const path = normalizePath(file);
      const root = normalizePath(server.config.root);
      const relative = path.startsWith(root + '/') ? path.slice(root.length + 1) : '';
      if (!relative.includes('.test.') && (
        relative.startsWith('src/shared/') || relative.startsWith('src/physics/')
 || relative === 'src/engine/SimulationSession.ts' || relative === 'server/shared-api.mjs'
      )) {
        // SSR modules are cached, and the API closure retains its old world instance after HMR.
        // A fresh server replaces both; browser-only HMR leaves the old physics running forever.
        server.config.logger.info('공유 월드 서버 코드 변경: 개발 서버와 월드를 다시 시작합니다.');
        void server.restart().catch (error => server.config.logger.error(String(error)));
        return [];
      }
    },
    async configureServer(server) {
      const { SharedWorld, encodeSnapshot, roundGroundFrom } = await server.ssrLoadModule('/src/shared/SharedWorld.ts');
      // The floor is the Moon in development too, or a crater a player can
      // see but not fall into would only ever be found in production.
      const ground = await readMoonGround(server.config.root, roundGroundFrom);
      // 개발 기록은 서비스 파일과 섞지 않는다.
      const players = createPlayers({ file: 'data/players.dev.json' });
      const rocks = createRocks({ file: 'data/rocks.dev.json' });
      const nations = createNations({ file: 'data/nations.dev.json' });
      const creatures = createCreatures({ file: 'data/creatures.dev.json' });
      const api = createSharedApi(
        new SharedWorld({ ground: ground ?? undefined }),
        { encodeSnapshot, players, rocks, nations, creatures },
      );
      server.middlewares.use((request, response, next) => {
        // The creatures are the site's own traffic, in development as well,
        // so a crawler can be imitated with `curl` against the dev server.
        creatures.note(request);
        if (!api.handle(request, response)) next();
      });
      // Vite runs its own socket for reloading pages, so an upgrade this room
      // does not take is left for it rather than closed.
      server.httpServer?.on('upgrade', (request, socket, head) => {
        api.upgrade(request, socket, head);
      });
      server.httpServer?.once('close', () => { api.close(); players.close(); rocks.close(); nations.close(); creatures.close(); });
    },
    async configurePreviewServer(server) {
      const runtime = pathToFileURL(resolve('dist-ssr/SharedWorld.js')).href;
      const { SharedWorld, encodeSnapshot, roundGroundFrom } = await import(runtime);
      const ground = await readMoonGround(server.config.root, roundGroundFrom);
      // 개발 기록은 서비스 파일과 섞지 않는다.
      const players = createPlayers({ file: 'data/players.dev.json' });
      const rocks = createRocks({ file: 'data/rocks.dev.json' });
      const nations = createNations({ file: 'data/nations.dev.json' });
      const creatures = createCreatures({ file: 'data/creatures.dev.json' });
      const api = createSharedApi(
        new SharedWorld({ ground: ground ?? undefined }),
        { encodeSnapshot, players, rocks, nations, creatures },
      );
      server.middlewares.use((request, response, next) => {
        // The creatures are the site's own traffic, in development as well,
        // so a crawler can be imitated with `curl` against the dev server.
        creatures.note(request);
        if (!api.handle(request, response)) next();
      });
      server.httpServer.on('upgrade', (request, socket, head) => {
        api.upgrade(request, socket, head);
      });
      server.httpServer.once('close', () => { api.close(); players.close(); rocks.close(); nations.close(); creatures.close(); });
    },
  }],
  test: {
    // These tests are CPU bound, and several run a whole simulation or a real
    // server. Run together they compete for cores, and a file that takes five
    // seconds on its own has been seen taking thirty, failing on the default
    // five-second limit while nothing was actually wrong. A generous ceiling
    // still catches a test that hangs. The VM pool below is slower again on
    // the heavy physics files, and 30 seconds was no longer enough for the
    // merged-pair relaxation test.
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
          exclude: ["**/node_modules/**", "**/dist/**", "**/dist-ssr/**", "server/vite-shared.test.mjs"],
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
