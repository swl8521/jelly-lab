import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createStaticServer, resolveRequest } from "./static-server.mjs";

let server;
let port;

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), "jelly-dist-"));
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "index.html"), "<!doctype html><title>jelly</title>");
  await writeFile(join(root, "assets", "index-abc123.js"), "console.log(1)");
  server = createStaticServer(root);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  port = server.address().port;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
});

// node:http keeps this far faster than fetch on Windows, where each pool costs seconds.
function request(path, method = "GET") {
  return new Promise((done, fail) => {
    get({ host: "127.0.0.1", port, path, method }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => done({
        status: response.statusCode,
        type: response.headers["content-type"],
        cache: response.headers["cache-control"],
        body,
      }));
    }).on("error", fail);
  });
}

describe("Static server", () => {
  it("keeps every request inside the build directory", () => {
    const root = resolve("dist");
    // The URL parser turns backslashes into separators and removes dot segments,
    // so these land inside the root rather than above it.
    for (const path of [
      "/../package.json", "/%2e%2e/package.json", "/assets/../../package.json",
      String.raw`/..\package.json`,
    ]) {
      expect(resolveRequest(root, path)?.filePath).toBe(join(root, "package.json"));
    }
    // An encoded separator survives parsing, so the root check has to catch it.
    expect(resolveRequest(root, "/..%2fpackage.json")).toBeNull();
    expect(resolveRequest(root, "/%2e%2e%2fpackage.json")).toBeNull();
    expect(resolveRequest(root, "/assets/%00.js")).toBeNull();
    expect(resolveRequest(root, "/assets/index-abc123.js")?.filePath)
      .toBe(join(root, "assets", "index-abc123.js"));
    expect(resolveRequest(root, "/")?.filePath).toBe(join(root, "index.html"));
  });

  it("caches hashed assets forever and revalidates documents", async () => {
    const asset = await request("/assets/index-abc123.js");
    expect(asset.status).toBe(200);
    expect(asset.type).toBe("text/javascript; charset=utf-8");
    expect(asset.cache).toBe("public, max-age=31536000, immutable");
    expect(asset.body).toBe("console.log(1)");

    const document = await request("/");
    expect(document.status).toBe(200);
    expect(document.type).toBe("text/html; charset=utf-8");
    expect(document.cache).toBe("no-cache");
    expect(document.body).toContain("jelly");
  });

  it("answers the deploy health check and serves the page for unknown paths", async () => {
    const health = await request("/healthz");
    expect(health.status).toBe(200);
    expect(health.body).toBe("ok");

    // No router: an unknown document path still returns the app.
    const unknown = await request("/experiment");
    expect(unknown.status).toBe(200);
    expect(unknown.body).toContain("jelly");

    // A missing asset must not be masked by the page.
    expect((await request("/assets/missing-1.js")).status).toBe(404);

    const head = await request("/", "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });
});
