import { describe, expect, it } from "vitest";
import {
  botKeyOf, classify, clientIpOf, confirmHost, isPageRequest, networkOf, normalize,
} from "./botClass.mjs";

/** Names taken from what these crawlers actually send. */
const NAMES = {
  google: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  bing: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36",
  gpt: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
  claude: "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  ahrefs: "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  chrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
};

describe("classify", () => {
  it("recognizes the existing search and AI crawlers by name", () => {
    expect(classify(NAMES.google)).toMatchObject({ type: "googlebot", claimed: false });
    expect(classify(NAMES.bing)).toMatchObject({ type: "bingbot", claimed: false });
    // These two publish address lists rather than reverse DNS, so the name is
    // all there is: taken at its word, and said to be a claim.
    expect(classify(NAMES.gpt)).toMatchObject({ type: "gptbot", claimed: true });
    expect(classify(NAMES.claude)).toMatchObject({ type: "claudebot", claimed: true });
  });

  it("recognizes Facebook link previews and Naver Yeti as claimed crawlers", () => {
    expect(classify("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"))
      .toMatchObject({ type: "facebookpreview", claimed: true });
    expect(classify("Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)"))
      .toMatchObject({ type: "yeti", claimed: true });
    expect(classify(`${NAMES.chrome} [FBAN/FB4A;FBAV/500.0]`)).toBeNull();
    expect(classify(`${NAMES.chrome} NotYeti/1.1`)).toBeNull();
  });

  it("calls every other robot an unknown one", () => {
    for (const name of [NAMES.ahrefs, "curl/8.4.0", "python-requests/2.31.0", "Go-http-client/1.1"]) {
      expect(classify(name)).toMatchObject({ type: "other", claimed: false });
    }
  });

  it("recognizes the documented Daum search crawler as claimed", () => {
    expect(classify("Mozilla/5.0 (compatible; Daum/4.1; +https://cs.daum.net/faq/service/15/category/4118/detail/28966)"))
      .toMatchObject({ type: "daumbot", claimed: true });
    expect(classify(`${NAMES.chrome} NotDaum/4.1`)).toBeNull();
  });

  it("leaves people alone, and anything too anonymous to judge", () => {
    expect(classify(NAMES.chrome)).toBeNull();
    expect(classify(NAMES.safari)).toBeNull();
    // No name at all: scanners often send none, but so does a stripping
    // proxy, and a creature born from a person would be a lie.
    expect(classify("")).toBeNull();
    expect(classify(undefined)).toBeNull();
    expect(classify("-")).toBeNull();
    expect(classify("x".repeat(600))).toBeNull();
  });
});

describe("isPageRequest", () => {
  it("counts documents, robots.txt and the sitemap", () => {
    for (const path of ["/", "/?shared=1", "/experiment", "/index.html", "/robots.txt", "/sitemap.xml"]) {
      expect(isPageRequest("GET", path.split("?")[0])).toBe(true);
    }
  });

  it("leaves out assets, the API, the health check and anything written", () => {
    for (const path of [
      "/assets/index-abc123.js", "/favicon.svg", "/audio/bgm-loop.opus",
      "/api/shared/rocks", "/healthz", "/wp-login.php", "/.env",
    ]) {
      expect(isPageRequest("GET", path)).toBe(false);
    }
    expect(isPageRequest("POST", "/")).toBe(false);
    expect(isPageRequest("GET", "http://elsewhere/")).toBe(false);
  });
});

describe("botKeyOf", () => {
  it("is the same robot through a version change, and not through an address one", () => {
    const one = "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)";
    const two = "Mozilla/5.0 (compatible; AhrefsBot/8.1; +http://ahrefs.com/robot/)";
    expect(botKeyOf("k", "1.2.3.4", one)).toBe(botKeyOf("k", "1.2.3.4", two));
    expect(botKeyOf("k", "1.2.3.4", one)).not.toBe(botKeyOf("k", "5.6.7.8", one));
    expect(normalize(one)).toBe(normalize(two));
  });

  it("is one robot for a whole network, so a scanner is one creature", () => {
    // What the pushing-out rule used to do, now that there is no ceiling to
    // push against (로드맵 A절 6-나): ten thousand addresses in one network
    // are one creature, not ten thousand.
    const ua = NAMES.ahrefs;
    expect(botKeyOf("k", "203.0.113.7", ua)).toBe(botKeyOf("k", "203.0.113.200", ua));
    expect(botKeyOf("k", "203.0.113.7", ua)).not.toBe(botKeyOf("k", "203.0.114.7", ua));
    // And two different robots in one network are still two.
    expect(botKeyOf("k", "203.0.113.7", ua)).not.toBe(botKeyOf("k", "203.0.113.7", NAMES.chrome));
  });

  it("gives the address away to nobody", () => {
    const key = botKeyOf("k", "203.0.113.7", NAMES.ahrefs);
    expect(key).not.toContain("203");
    expect(key).toHaveLength(20);
    // A different key is a different Moon: the hash is keyed, so the same
    // robot cannot be recognised by anyone who does not hold the key.
    expect(botKeyOf("other", "203.0.113.7", NAMES.ahrefs)).not.toBe(key);
  });
});

describe("clientIpOf", () => {
  const ask = (remote, headers) => clientIpOf({ socket: { remoteAddress: remote }, headers });

  it("believes the tunnel only over the tunnel's own connection", () => {
    expect(ask("127.0.0.1", { "cf-connecting-ip": "203.0.113.7" })).toBe("203.0.113.7");
    expect(ask("::1", { "cf-connecting-ip": "203.0.113.7" })).toBe("203.0.113.7");
    // Straight from the outside, the header is somebody writing their own.
    expect(ask("198.51.100.4", { "cf-connecting-ip": "203.0.113.7" })).toBe("198.51.100.4");
  });

  it("never reads the header anyone can prepend to", () => {
    expect(ask("127.0.0.1", { "x-forwarded-for": "203.0.113.7, 198.51.100.4" })).toBe("127.0.0.1");
  });
});

describe("confirmHost", () => {
  const google = [".googlebot.com", ".google.com"];

  it("wants the lookup to come back both ways", async () => {
    const lookup = {
      reverse: async () => ["crawl-66-249-66-1.googlebot.com"],
      resolve4: async () => ["66.249.66.1"],
    };
    expect(await confirmHost("66.249.66.1", google, lookup)).toBe(true);
  });

  it("refuses a reverse record that does not resolve back", async () => {
    // A reverse record is set by whoever owns the address, so on its own it
    // proves nothing at all.
    const lookup = {
      reverse: async () => ["definitely.googlebot.com"],
      resolve4: async () => ["203.0.113.7"],
    };
    expect(await confirmHost("198.51.100.4", google, lookup)).toBe(false);
  });

  it("refuses another domain, no answer, and nothing to check", async () => {
    expect(await confirmHost("198.51.100.4", google, {
      reverse: async () => ["host.example.com"], resolve4: async () => ["198.51.100.4"],
    })).toBe(false);
    expect(await confirmHost("198.51.100.4", google, {
      reverse: async () => { throw new Error("NXDOMAIN"); },
    })).toBe(false);
    expect(await confirmHost("198.51.100.4", [], {})).toBe(false);
  });
});

describe("networkOf", () => {
  it("cuts an address down to the block it was handed out in", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.0/24");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.0/24");
    expect(networkOf("2001:db8:1234:5678::1")).toBe("2001:db8:1234::/48");
    // Nothing that looks like an address is passed through as it came.
    expect(networkOf("")).toBe("");
    expect(networkOf("not-an-address")).toBe("not-an-address");
    // Four numbers is enough to cut; whether they are a real address is the
    // socket's business, and this only ever sees what a socket gave it.
    expect(networkOf("999.1.1.1")).toBe("999.1.1.0/24");
  });
});
