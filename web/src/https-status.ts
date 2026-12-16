import type { HttpsStatus } from "@roomencore/client";

export type HttpsWarning = { key: string; text: string };

const SOON_MS = 21 * 86_400_000;
/** Worth telling, but the setup can still work: they leave the row "On". */
const NOTES = new Set(["expires_soon", "no_resolve"]);

const PROBLEMS: Record<string, [what: string, fix: string]> = {
  cert_missing: ["the certificate file is missing", "check the certificate file setting"],
  key_missing: ["the key file is missing", "check the key file setting"],
  cert_unreadable: ["the certificate or key can't be read", "check that both are valid PEM files that RoomEncore may read (a damaged chain or a too-weak key also causes this)"],
  key_mismatch: ["the key doesn't belong to the certificate", "use the two files that were issued together"],
  key_encrypted: ["the key is protected by a password", "use a key without one"],
};

function problemText(state: HttpsStatus["state"], problem: string): string {
  const [what, fix] = PROBLEMS[problem] ?? ["the certificate can't be loaded", "check both files"];
  // In "error" the server read the files at start, so a fix only shows after a restart. In "on" it reloads them itself.
  return state === "error"
    ? `HTTPS is down because ${what}: ${fix}, then restart RoomEncore.`
    : `The old certificate is still served because, in the renewed files, ${what}: ${fix} (no restart needed).`;
}

/** What is wrong and how to fix it, one sentence each. */
export function warnings(s: HttpsStatus, now: number): HttpsWarning[] {
  const out: HttpsWarning[] = [];
  const add = (key: string, text: string) => out.push({ key, text });
  if (s.problem) add("problem", problemText(s.state, s.problem));
  if (s.expires) {
    const left = Date.parse(s.expires) - now, date = s.expires.slice(0, 10);
    if (left <= 0) add("expired", `The certificate expired on ${date}, so devices reject it: renew it.`);
    else if (left <= SOON_MS) add("expires_soon", `The certificate expires on ${date}: check that its renewal runs.`);
  }
  if (s.public_url_covered === false) {
    add("not_covered", "The certificate doesn't cover your public address: change the address for QR codes in Settings, or get a certificate for that name.");
  }
  if (s.port_mismatch) {
    add("wrong_port", "The public address doesn't use the server's port: add the port to the address for QR codes in Settings (for example https://roomencore.example.com:8584), or ignore this if a port mapping (such as Docker's) or a reverse proxy on the same machine forwards that port.");
  }
  if (!s.address && s.state === "on" && !s.names.length) {
    add("no_address", "The certificate names no host, so there is no address to open: get a certificate for a name such as roomencore.example.com.");
  } else if (!s.address && s.names.length) {
    add("no_address", "There is no address to open: set the address for QR codes in Settings to an https name the certificate covers.");
  }
  if (s.dns && !s.dns.addresses.length) {
    add("no_resolve", `The server can't look up ${s.dns.name}. Some routers hide names that point to private addresses, so if Test from this device works, your devices are fine; if not, add a DNS record that points the name at this server's network address.`);
  } else if (s.dns && s.dns.points_here === false) {
    add("elsewhere", `${s.dns.name} points to ${s.dns.addresses.join(", ")}, not to this server: change its DNS record to the server's network address.`);
  }
  return out;
}

/** The value on the System row. */
export function summary(s: HttpsStatus, now: number): "Off" | "Problem" | "On" {
  if (s.state === "off") return "Off";
  return s.state === "error" || warnings(s, now).some((w) => !NOTES.has(w.key)) ? "Problem" : "On";
}
