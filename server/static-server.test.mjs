import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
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
  await writeFile(join(root, "robots.txt"), "User-agent: *\nAllow: /\n");
  await writeFile(join(root, "sitemap.xml"), "<urlset></urlset>");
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

  /**
   * What a crawler reads before anything else, served as what it is.
   *
   * An `.xml` the server had no type for went out as a byte stream, which is
   * not a sitemap as far as a crawler is concerned.
   */
  it("serves the crawler's two files as text and as XML", async () => {
    const robots = await request("/robots.txt");
    expect(robots.status).toBe(200);
    expect(robots.type).toBe("text/plain; charset=utf-8");
    expect(robots.cache).toBe("no-cache");

    const sitemap = await request("/sitemap.xml");
    expect(sitemap.status).toBe(200);
    expect(sitemap.type).toBe("application/xml; charset=utf-8");
  });
});

/**
 * The hook the creature register hangs on.
 *
 * Its own server, because the one above is shared by every test here and a
 * watcher that counted their requests would be counting the wrong thing.
 */
describe("the request hook", () => {
  it("sees every request, before the answer, and cannot spoil one", async () => {
    const root = await mkdtemp(join(tmpdir(), "jelly-watch-"));
    await writeFile(join(root, "index.html"), "<!doctype html><title>watched</title>");
    const seen = [];
    const watched = createStaticServer(root, null, request => {
      seen.push(request.url);
      // A watcher that throws must not take the answer down with it.
      if (request.url === "/boom") throw new Error("no");
    });
    await new Promise(done => watched.listen(0, "127.0.0.1", done));
    const where = watched.address().port;
    const ask = path => new Promise((done, fail) => {
      get({ host: "127.0.0.1", port: where, path }, response => {
        response.resume();
        response.on("end", () => done(response.statusCode));
      }).on("error", fail);
    });

    expect(await ask("/")).toBe(200);
    expect(await ask("/healthz")).toBe(200);
    expect(await ask("/boom")).toBe(200);
    expect(seen).toEqual(["/", "/healthz", "/boom"]);
    await new Promise(done => watched.close(done));
  });
});

/**
 * The files themselves, as the repository holds them.
 *
 * The site has changed address once already (jelly to moon, 2026-12-13), and
 * a sitemap that still names the old host is worse than none: the crawler is
 * told to go somewhere that is not this site. So the two files are read here
 * and made to agree with each other.
 */
describe("what the crawler is told", () => {
  it("opens the whole site and keeps the API out of it", async () => {
    const robots = await readFile(resolve("public/robots.txt"), "utf8");
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).toMatch(/^Disallow: \/api\/$/m);
  });

  it("points at a sitemap on this site, holding this site's address", async () => {
    const robots = await readFile(resolve("public/robots.txt"), "utf8");
    const sitemap = await readFile(resolve("public/sitemap.xml"), "utf8");
    const told = robots.match(/^Sitemap: (\S+)$/m)?.[1];
    expect(told).toBeTruthy();
    const where = new URL(told);
    expect(where.pathname).toBe("/sitemap.xml");

    expect(sitemap).toContain("http://www.sitemaps.org/schemas/sitemap/0.9");
    const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(one => one[1]);
    expect(listed.length).toBeGreaterThan(0);
    // Every address listed belongs to the host the sitemap itself is at.
    for (const one of listed) expect(new URL(one).origin).toBe(where.origin);
  });
});
