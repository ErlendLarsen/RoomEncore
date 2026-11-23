import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(resolve(__dirname, "../public/sw.js"), "utf8");

type Handler = (e: any) => void;
function loadSW(fetchImpl: (req: any) => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, Map<string, Response>>();
  const key = (r: any) => (typeof r === "string" ? r : new URL(r.url).pathname);
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const s = stores.get(name)!;
    return {
      put: async (k: any, r: Response) => { s.set(key(k), r); },
      addAll: async (ks: string[]) => { for (const k of ks) s.set(k, await fetchImpl(new Request("https://h" + k))); },
      match: async (k: any) => s.get(key(k)),
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (k: any) => { for (const s of stores.values()) if (s.has(key(k))) return s.get(key(k)); },
  };
  const self = { addEventListener: (t: string, h: Handler) => { handlers[t] = h; }, skipWaiting: () => {}, clients: { claim: () => {} } };
  new Function("self", "caches", "fetch", "location", src)(self, caches, fetchImpl, { origin: "https://h" });
  const run = async (type: string, extra: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<unknown> | undefined;
    handlers[type]!({ ...extra, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<unknown>) => { responded = p; } });
    await Promise.all(waits);
    const r = await responded;
    await new Promise((res) => setTimeout(res, 0));
    return r;
  };
  return { run, stores };
}
const cached = (stores: Map<string, Map<string, Response>>) => new Set([...stores.values()].flatMap((s) => [...s.keys()]));

describe("service worker", () => {
  it("does not cache a failed navigation", async () => {
    const sw = loadSW(async () => new Response("err", { status: 500 }));
    await sw.run("fetch", { request: { url: "https://h/", method: "GET", mode: "navigate" } });
    expect(cached(sw.stores).has("/")).toBe(false);
  });

  it("install precaches the hashed assets the shell references", async () => {
    const html = '<script src="/assets/index-abc.js"></script><link href="/assets/index-abc.css" rel="stylesheet">';
    const sw = loadSW(async (req) => new Response((typeof req === "string" ? req : new URL(req.url).pathname) === "/" ? html : "x"));
    await sw.run("install");
    const c = cached(sw.stores);
    for (const p of ["/", "/manifest.webmanifest", "/assets/index-abc.js", "/assets/index-abc.css"]) expect(c.has(p)).toBe(true);
  });
});
