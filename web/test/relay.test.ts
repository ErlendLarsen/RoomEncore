import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module served as a static file
import { targetFor } from "../../site/spotify-callback/relay.js";

const o=(s: string)=>btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const q = (origin: string, extra = "code=abc") => `?${extra}&state=${encodeURIComponent("nonce." + o(origin))}`;
const ok = (r: any) => (expect(r.ok).toBe(true), r.url as string);
const bad = (r: any) => (expect(r.ok).toBe(false), expect(r.reason).toBeTruthy());

describe("relay targetFor", () => {
  it("accepts private IPs, .local, .home.arpa, bare names, localhost over http", () => {
    for (const h of ["http://192.168.1.5:8080", "http://10.0.0.2", "http://172.16.3.4", "http://172.31.0.1", "http://169.254.1.1", "http://ha.local:8123", "http://x.home.arpa", "http://homeassistant:8123", "http://localhost:5173"]) {
      expect(ok(targetFor(q(h)))).toMatch(new RegExp("^" + h.replace(/[.]/g, "\\.") + "/spotify-callback\\?"));
    }
  });
  it("accepts loopback range and private IPv6 over http", () => {
    for (const h of ["http://127.0.0.1:8080", "http://127.1.2.3", "http://[::1]:8080", "http://[fd12::1]", "http://[fc00::1]", "http://[fe80::1]"]) ok(targetFor(q(h)));
  });
  it("refuses public IPv6 over http but allows https", () => {
    bad(targetFor(q("http://[2001:db8::1]:8080")));
    ok(targetFor(q("https://[2001:db8::1]:8080")));
  });
  it("accepts any https origin", () => {
    expect(ok(targetFor(q("https://x.ui.nabu.casa")))).toMatch(/^https:\/\/x\.ui\.nabu\.casa\/spotify-callback\?/);
  });
  it("refuses public http hosts and look-alike ranges", () => {
    for (const h of ["http://example.com", "http://172.32.0.1", "http://8.8.8.8", "http://192.168.1.5.evil.com", "http://evil.local.com"]) bad(targetFor(q(h)));
  });
  it("refuses origins with path, query or credentials", () => {
    for (const h of ["https://a.example.com/x", "https://a.example.com?x=1", "http://u:p@192.168.1.5", "https://a.example.com/"]) bad(targetFor(q(h)));
  });
  it("refuses bad schemes, missing or malformed state, and spotify errors", () => {
    bad(targetFor(q("javascript:alert(1)")));
    bad(targetFor("?code=abc"));
    bad(targetFor("?code=abc&state=nonce"));
    bad(targetFor("?code=abc&state=nonce.%%%"));
    bad(targetFor(q("https://a.example.com", "")));
    bad(targetFor(q("http://192.168.1.5", "error=access_denied")));
  });
  it("url-encodes code and state", () => {
    const url = ok(targetFor(q("http://192.168.1.5", "code=a%26b%3Dc")));
    const p = new URL(url).searchParams;
    expect(p.get("code")).toBe("a&b=c");
    expect(p.get("state")).toMatch(/^nonce\./);
    expect(url).toContain("code=a%26b%3Dc");
  });
});
