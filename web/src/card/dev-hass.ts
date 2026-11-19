import { TOKEN_KEY } from "../pairing";
import type { HassLike } from "./ha-transport";
import "./roomencore-panel";

/** Dev only (card-dev.html): a stand-in for Home Assistant's `hass` that sends the card's websocket commands straight
 *  to a local RoomEncore server, so the card can be checked without HA. Token: `?token=` or the web app's stored one. */
const token = new URLSearchParams(location.search).get("token") ?? localStorage.getItem(TOKEN_KEY) ?? "";
const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

const hass: HassLike = {
  user: { is_admin: new URLSearchParams(location.search).get("admin") !== "0" },
  themes: { darkMode: true },
  async callWS<T>(msg: Record<string, unknown>): Promise<T> {
    if (msg.type === "roomencore/info") throw new Error("no art view outside Home Assistant");
    const init: RequestInit = { method: String(msg.method), headers: auth };
    if (msg.body !== undefined) init.body = JSON.stringify(msg.body);
    const res = await fetch(String(msg.path), init);
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null } as T;
  },
  connection: {
    async subscribeMessage<T>(cb: (m: T) => void) {
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/v1/ws?token=${encodeURIComponent(token)}`);
      ws.onmessage = (e) => cb(JSON.parse(String(e.data)) as T);
      ws.onclose = () => cb({ type: "status", status: "closed" } as T);
      return () => ws.close();
    },
  },
};

const card = document.createElement("roomencore-panel") as HTMLElement & { setConfig(c: object): void; hass: HassLike };
card.setConfig({ type: "custom:roomencore-panel" });
card.hass = hass;
document.body.append(card);
