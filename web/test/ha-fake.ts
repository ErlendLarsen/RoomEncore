import { vi } from "vitest";
import type { HassLike } from "../src/card/ha-transport";
import { household } from "./fixtures";

type Route = { status: number; body?: unknown };

/** A fake `hass`: callWS answers `roomencore/request` from `routes` (by "METHOD /path"), `roomencore/info` from `info`,
 *  and `config/entity_registry/get` from `registry`; subscribe hands out `push`. */
export function fakeHass(opts: {
  admin?: boolean; routes?: Record<string, Route>; info?: () => Promise<unknown>;
  entities?: HassLike["entities"]; states?: HassLike["states"];
  registry?: Record<string, { unique_id: string; platform: string }> | "fail";
} = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const subs: Array<Record<string, unknown>> = [];
  let listener: ((m: unknown) => void) | null = null;
  const unsub = vi.fn();
  const routes: Record<string, Route> = { "GET /api/v1/state": { status: 200, body: household() }, "GET /api/v1/scenes": { status: 200, body: [] }, ...opts.routes };
  const hass: HassLike = {
    user: { is_admin: opts.admin ?? true },
    entities: opts.entities,
    states: opts.states,
    callWS: vi.fn(async (msg: Record<string, unknown>) => {
      sent.push(msg);
      if (msg.type === "roomencore/info") return opts.info ? opts.info() : { art_key: "k 1", entry_id: "e1" };
      if (msg.type === "config/entity_registry/get") {
        const r = opts.registry && opts.registry !== "fail" ? opts.registry[String(msg.entity_id)] : undefined;
        if (!r) throw new Error("not found");
        return r;
      }
      const r = routes[`${String(msg.method)} ${String(msg.path)}`];
      return r ?? { status: 404, body: { error: "not_found", detail: "no route" } };
    }) as HassLike["callWS"],
    connection: {
      subscribeMessage: vi.fn(async (cb: (m: unknown) => void, msg: Record<string, unknown>) => {
        subs.push(msg); listener = cb; return unsub;
      }) as HassLike["connection"]["subscribeMessage"],
    },
  };
  return { hass, routes, sent, subs, unsub, push: (m: unknown) => listener?.(m) };
}
