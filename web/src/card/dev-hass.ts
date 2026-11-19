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
if (new URLSearchParams(location.search).has("strip")) {
  // `?strip`: mimic the House card's page strip (horizontal scroll-snap, Music on the second page), so touch
  // gestures can be checked the way they meet the card on the House dashboard.
  const style = document.createElement("style");
  style.textContent = `.hz{position:fixed;inset:0;display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;
    overscroll-behavior-x:contain;scrollbar-width:none}.hz::-webkit-scrollbar{display:none}
    .col{position:relative;flex:0 0 100%;height:100%;box-sizing:border-box;overflow:hidden;scroll-snap-align:start;scroll-snap-stop:always}
    .col roomencore-panel{display:block;height:100%}.house{display:grid;place-items:center;color:#fff;font:20px system-ui}`;
  const hz = document.createElement("div");
  hz.className = "hz";
  hz.innerHTML = `<section class="col house">House page</section><section class="col music"></section>`;
  hz.querySelector(".music")!.append(card);
  document.head.append(style);
  document.body.append(hz);
  requestAnimationFrame(() => hz.scrollTo({ left: hz.clientWidth }));
} else document.body.append(card);

