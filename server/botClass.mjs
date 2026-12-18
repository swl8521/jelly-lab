import { createHmac } from "node:crypto";
import { promises as dns } from "node:dns";

/**
 * Telling a robot from a person, and one robot from another.
 *
 * The Moon's creatures are the site's own traffic: a crawler that calls here
 * becomes one. So this has to answer three questions about a request, and
 * answer them cheaply enough to run on every single one.
 *
 * **Is it even a page?** Only documents count, and `robots.txt` and the
 * sitemap with them - those two are read by crawlers and nothing else, so
 * they are the clearest signal there is. Everything else is left out: assets,
 * the room's API, the health check. That one rule does what a list of
 * exclusions for images, styles and scripts would have done.
 *
 * **Is it a robot?** A name that says so, or a name that is no browser's. A
 * request with no name at all is counted as neither: scanners often send
 * none, but so do people behind a stripping proxy, and a creature born from a
 * person would be a lie about what the Moon is showing.
 *
 * **Which robot?** A service this knows, confirmed where the service makes
 * that possible. Google and Bing both publish reverse DNS, so a request
 * claiming to be theirs is checked both ways - the address must resolve to
 * their domain and that name must resolve back to the address - and a claim
 * that fails the check is **not** given their name. It becomes an unknown
 * robot, which is what it is.
 *
 * OpenAI and Anthropic publish address lists rather than reverse DNS, so
 * there is nothing to check here: those are taken at their word and marked
 * as claimed, never as confirmed. The page says which is which.
 */

/**
 * The services the Moon knows by name.
 *
 * `hosts` is what a confirmed reverse lookup has to end with. Empty means the
 * service cannot be checked this way: see the note above.
 */
export const SERVICES = [
  {
    id: "googlebot",
    match: /googlebot|google-inspectiontool|storebot-google|googleother/i,
    hosts: [".googlebot.com", ".google.com", ".googleusercontent.com"],
  },
  {
    id: "bingbot",
    match: /bingbot|adidxbot|bingpreview/i,
    hosts: [".search.msn.com"],
  },
  {
    id: "gptbot",
    match: /gptbot|oai-searchbot|chatgpt-user/i,
    hosts: [],
  },
  {
    id: "claudebot",
    match: /claudebot|claude-web|claude-user|anthropic-ai/i,
    hosts: [],
  },
  {
    id: "facebookpreview",
    match: /^facebookexternalhit(?:\/|\s|$)/i,
    hosts: [],
  },
  {
    id: "yeti",
    match: /(?:^|[\s;(])Yeti\/[0-9]/i,
    hosts: [],
  },
  {
    id: "daumbot",
    match: /(?:^|[\s;(])Daum\/[0-9]/i,
    hosts: [],
  },
];

/** What a name has to carry to be a robot at all, beyond the services above. */
const ROBOTIC = /bot\b|bot[-_/ ]|crawler|crawl(ing)?\b|spider|slurp|scraper|fetcher|archiver|indexer|monitor|curl\/|wget|python-requests|aiohttp|okhttp|java\/|go-http-client|libwww|headless/i;
/** Paths that are the site talking to itself, never a crawler reading a page. */
const PRIVATE = /^\/(api\/|healthz$)/;
/** What a page request's path ends with, when it ends with anything. */
const PAGES = new Set([".html", ".htm", ".txt", ".xml"]);

/**
 * Whether this request is one a crawler makes to read the site.
 *
 * A path with no dot in its last part is a document: the server hands back
 * the page for anything it does not recognise, so that is what a crawler
 * gets. `.txt` and `.xml` are here for `robots.txt` and the sitemap.
 */
export function isPageRequest(method, pathname) {
  if (method !== "GET" && method !== "HEAD") return false;
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return false;
  if (PRIVATE.test(pathname)) return false;
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  const dot = last.lastIndexOf(".");
  // No dot is a document, because the server hands back the page for every
  // path it does not know. A name that is nothing but a suffix - `.env`,
  // `.git` - is what a scanner asks for, and no page of this site.
  if (dot < 0) return true;
  return dot > 0 && PAGES.has(last.slice(dot).toLowerCase());
}

/**
 * What kind of caller this name is: a service, an unknown robot, or nobody.
 *
 * `null` for a person, and for a request too anonymous to judge. `claimed`
 * says the name was taken at its word, because the service it names has no
 * reverse DNS to check it against.
 */
export function classify(userAgent) {
  if (typeof userAgent !== "string") return null;
  const name = userAgent.trim();
  if (name.length < 8 || name.length > 512) return null;

  for (const service of SERVICES) {
    if (service.match.test(name)) {
      return { type: service.id, hosts: service.hosts, claimed: service.hosts.length === 0 };
    }
  }
  // A robot's name usually borrows a browser's - "Mozilla/5.0 (compatible;
  // ...)" - so a robotic word anywhere in it wins. A name with none of them
  // is a person's, and so is a name this cannot place: guessing would put
  // people on the Moon.
  if (ROBOTIC.test(name)) return { type: "other", hosts: [], claimed: false };
  return null;
}

/**
 * The name of a robot, without its version or its platform.
 *
 * Only for the identifier below, so that one robot updating itself is still
 * one robot. Digits go because every version number is in them.
 */
export function normalize(userAgent) {
  return String(userAgent).toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 200);
}

/**
 * The network an address sits in: the first three bytes of an IPv4 address,
 * or the first three groups of an IPv6 one.
 *
 * Which is to say a `/24` and a `/48`, the blocks these are handed out in.
 * Anything that does not look like an address is passed through whole.
 */
export function networkOf(ip) {
  const address = String(ip).trim().replace(/^::ffff:/i, "");
  const four = address.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (four) return `${four[1]}.${four[2]}.${four[3]}.0/24`;
  if (address.includes(":")) {
    const groups = address.split(":");
    if (groups.length >= 4) return `${groups.slice(0, 3).join(":")}::/48`;
  }
  return address;
}

/**
 * A name for an unconfirmed robot, which gives nothing away.
 *
 * The address is in it, because that is most of what separates one scanner
 * from another, and the address is exactly what must never leave the server.
 * So the two are put through a keyed hash and only the hash is kept: the
 * record on disk and the answer on the wire hold no address at all.
 *
 * **The network, not the address** (2026-12-15, 로드맵 A절 6-나). There is no
 * ceiling on how many creatures may live any more, and so no rule that used
 * to push the oldest unconfirmed one off the Moon to make room. A scanner
 * coming in on ten thousand addresses would have been ten thousand
 * creatures; by the `/24` it is one. That is the job the pushing used to do.
 *
 * An estimate, and nothing more - a coarser one than before. Two robots in
 * one network look like one robot, and one robot that moves between networks
 * looks like two.
 */
export function botKeyOf(secret, ip, userAgent) {
  return createHmac("sha256", secret)
    .update(`${networkOf(ip)}\n${normalize(userAgent)}`)
    .digest("hex").slice(0, 20);
}

/**
 * Which address the request came from, as far as this server may believe.
 *
 * Only the tunnel's own header, and only when the connection is the tunnel's:
 * `cloudflared` runs beside the server and talks to it over loopback, so a
 * forwarding header on a connection from anywhere else is somebody writing
 * their own. `x-forwarded-for` is never read - the tunnel always sets
 * `cf-connecting-ip`, and the other can hold a list that anyone can prepend to.
 */
export function clientIpOf(request, header = "cf-connecting-ip") {
  const socket = request.socket?.remoteAddress ?? "";
  const local = socket === "127.0.0.1" || socket === "::1" || socket === "::ffff:127.0.0.1";
  const told = local ? request.headers?.[header] : undefined;
  const given = Array.isArray(told) ? told[0] : told;
  if (typeof given === "string" && given.length > 0 && given.length < 64) return given.trim();
  return socket;
}

/**
 * Whether this address really belongs to the service it says it does.
 *
 * Forward-confirmed reverse DNS, which is how Google and Bing ask to be
 * checked: the address resolves to a name in their domain, and that name
 * resolves back to the same address. One without the other proves nothing -
 * a reverse record is set by whoever owns the address.
 */
export async function confirmHost(ip, hosts, lookup = dns) {
  if (!hosts?.length || !ip) return false;
  try {
    const names = await lookup.reverse(ip);
    const found = names.find(one => {
      const name = String(one).toLowerCase().replace(/\.$/, "");
      return hosts.some(host => name.endsWith(host));
    });
    if (!found) return false;
    const back = ip.includes(":") ? await lookup.resolve6(found) : await lookup.resolve4(found);
    return back.includes(ip);
  } catch {
    // No answer is no proof. The caller treats that as a claim that failed.
    return false;
  }
}
