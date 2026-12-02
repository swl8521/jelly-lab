import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createSharedApi } from './server/shared-api.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'shared-jelly-api',
    async configureServer(server) {
      const { SharedWorld } = await server.ssrLoadModule('/src/shared/SharedWorld.ts');
      const api = createSharedApi(new SharedWorld());
      server.middlewares.use((request, response, next) => {
        if (!api.handle(request, response)) next();
      });
      server.httpServer?.once('close', () => api.close());
    },
    async configurePreviewServer(server) {
      const runtime = pathToFileURL(resolve('dist-ssr/SharedWorld.js')).href;
      const { SharedWorld } = await import(runtime);
      const api = createSharedApi(new SharedWorld());
      server.middlewares.use((request, response, next) => {
        if (!api.handle(request, response)) next();
      });
      server.httpServer.once('close', () => api.close());
    },
  }],
})
