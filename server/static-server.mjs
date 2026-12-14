// 자체 서버에서 빌드 결과(dist)를 로컬 주소에만 제공한다.
// 외부에 직접 노출하지 않고 Cloudflare Tunnel이 TLS와 외부 연결을 담당한다.
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * 요청 경로를 dist 안의 파일로 바꾼다. dist를 벗어나는 경로는 null을 돌려준다.
 * 파일 이름에 해시가 붙은 자산만 장기 캐시 대상이다.
 */
export function resolveRequest(root, requestPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestPath, "http://127.0.0.1").pathname);
  } catch {
    return null;
  }
  if (pathname.includes("\0")) return null;

  const rootDir = resolve(root);
  const candidate = resolve(rootDir, `.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`);
  if (candidate !== rootDir && !candidate.startsWith(rootDir + sep)) return null;

  const extension = extname(candidate).toLowerCase();
  const isAsset = candidate.startsWith(resolve(rootDir, "assets") + sep);
  return {
    filePath: candidate,
    contentType: CONTENT_TYPES[extension] ?? "application/octet-stream",
    // 해시가 붙은 자산은 영구 캐시, 문서는 항상 재검증한다.
    cacheControl: isAsset ? "public, max-age=31536000, immutable" : "no-cache",
    isDocument: extension === ".html" || extension === "",
  };
}

async function findFile(root, requestPath) {
  const target = resolveRequest(root, requestPath);
  if (target === null) return null;
  try {
    const info = await stat(target.filePath);
    if (info.isFile()) return { ...target, size: info.size };
  } catch {
    // 아래의 index.html 대체로 넘어간다.
  }
  // 라우터가 없는 단일 화면이므로, 알 수 없는 문서 요청은 index.html로 돌려준다.
  if (!target.isDocument) return null;
  const fallback = join(resolve(root), "index.html");
  try {
    const info = await stat(fallback);
    if (info.isFile()) {
      return {
        filePath: fallback, contentType: CONTENT_TYPES[".html"],
        cacheControl: "no-cache", isDocument: true, size: info.size,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * `watch` is called with every request, before any answer is worked out.
 *
 * That is where the Moon's creatures come from: the register reads the
 * requests this server is already answering (`server/creatures.mjs`). It is
 * given the request and nothing else, it may not reply, and it is expected to
 * return at once - anything it does slowly it does on its own time.
 */
export function createStaticServer(root, api, watch) {
  const server = createServer(async (request, response) => {
    try { watch?.(request); } catch (trouble) { console.error("watch:", trouble); }
    if (api?.handle(request, response)) return;
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { "allow": "GET, HEAD" }).end();
      return;
    }
    if (request.url === "/healthz") {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end(request.method === "HEAD" ? undefined : "ok");
      return;
    }

    const file = await findFile(root, request.url ?? "/");
    if (file === null) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end(request.method === "HEAD" ? undefined : "not found");
      return;
    }

    response.writeHead(200, {
      "content-type": file.contentType,
      "content-length": file.size,
      "cache-control": file.cacheControl,
      "x-content-type-options": "nosniff",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(file.filePath).pipe(response);
  });

  // 스냅샷을 바이트로 보내는 소켓. 공유방 경로가 아닌 업그레이드는 거절한다.
  server.on("upgrade", (request, socket, head) => {
    if (api?.upgrade?.(request, socket, head)) return;
    socket.destroy();
  });

  return server;
}
