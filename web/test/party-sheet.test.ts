import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSettings, Group, HostParty, MusicProvider, PartyRequest } from "@roomencore/client";
import "../src/views/party-sheet";
import type { PartySheet } from "../src/views/party-sheet";

const req = (p: Partial<PartyRequest>): PartyRequest => ({ id: 1, guest_id: 1, ref: "x", title: "Hit", artist: "Band", art: null,
  uri: "u", status: "pending", created_at: 1790000200, ...p });

const active = (p: Partial<Extract<HostParty, { active: true }>> = {}): HostParty => ({
  active: true, code: "abc", started_at: 1790000000, group_id: "G1", service: "spotify", approval: true,
  max_waiting: 3, max_total: null, join_path: "/party#c=abc", join_url: "http://192.168.1.5:8584/party#c=abc",
  guests: [{ id: 1, name: "Ada", blocked: false, joined_at: 1790000100 }],
  // Newest first, as the server sends them.
  requests: [req({ id: 3, title: "Nope", status: "rejected" }), req({ id: 2, title: "Old", status: "queued" }), req({})], ...p });

const providers: MusicProvider[] = [
  { id: "spotify", name: "Spotify", status: "connected", capabilities: ["search"], library_kinds: [] },
  { id: "radio", name: "Radio", status: "connected", capabilities: [], library_kinds: [] },
  { id: "s303", name: "Cloud Tunes", status: "connected", capabilities: ["search"], library_kinds: ["browse"], service_id: 303 },
  { id: "tidal", name: "Tidal", status: "not_connected", capabilities: ["search"], library_kinds: [] },
];
const settings = { location: null, country: null, history_enabled: true, away_mode: false, public_url: null } as AppSettings;

function fakeApi(party: HostParty = { active: false }) {
  return {
    party: vi.fn(async () => party),
    providers: vi.fn(async () => providers),
    settings: vi.fn(async () => settings),
    startParty: vi.fn(async (_s: unknown) => ({}) as never),
    endParty: vi.fn(async () => undefined),
    rotatePartyCode: vi.fn(async () => ({}) as never),
    approveRequest: vi.fn(async () => ({}) as never),
    rejectRequest: vi.fn(async () => ({}) as never),
    removeRequest: vi.fn(async () => undefined),
    blockGuest: vi.fn(async () => ({}) as never),
    setPublicUrl: vi.fn(async () => settings),
  };
}

const groups = [{ id: "G1", name: "Kitchen" }, { id: "G2", name: "Patio" }] as Group[];
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };

async function mount(api = fakeApi(), canEdit = true) {
  const el = document.createElement("re-party-sheet") as PartySheet;
  el.api = api as never;
  el.groups = groups;
  el.selected = "G2";
  el.canEdit = canEdit;
  document.body.append(el);
  el.open = true;
  await tick(); await el.updateComplete;
  return el;
}
const $ = (el: Element, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement | null;
const $$ = (el: Element, s: string) => [...el.shadowRoot!.querySelectorAll(s)] as HTMLElement[];
const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
const click = async (el: PartySheet, s: string) => { $(el, s)!.click(); await tick(); await el.updateComplete; };

afterEach(() => { document.body.replaceChildren(); });

describe("<re-party-sheet>", () => {
  it("offers the selected speaker and only connected services that search", async () => {
    const el = await mount();
    expect(($(el, "select[name=speaker]") as HTMLSelectElement).value).toBe("G2");
    const opts = $$(el, "select[name=service] option").map((o) => (o as HTMLOptionElement).value);
    expect(opts).toEqual(["spotify"]);
  });

  it("leaves added services out of the guest search list", async () => {
    const el = await mount();
    expect($$(el, "select[name=service] option").map((o) => o.textContent!.trim())).toEqual(["Spotify"]);
  });

  it("starts a party with the chosen settings", async () => {
    const api = fakeApi();
    const el = await mount(api);
    ($(el, "input[name=approval]") as HTMLInputElement).checked = false;
    ($(el, "input[name=max_waiting]") as HTMLInputElement).value = "5";
    ($(el, "input[name=max_total]") as HTMLInputElement).value = "20";
    api.party.mockResolvedValue(active());
    await click(el, "button.start");
    expect(api.startParty).toHaveBeenCalledWith({ group_id: "G2", service: "spotify", approval: false, max_waiting: 5, max_total: 20 });
    expect($(el, ".qr svg")).not.toBeNull();
  });

  it("sends no total limit when the field is empty", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await click(el, "button.start");
    expect(api.startParty.mock.calls[0]![0]).toMatchObject({ approval: true, max_waiting: 3, max_total: null });
  });

  it("shows the QR, link, pending, recent and guests when active", async () => {
    const el = await mount(fakeApi(active()));
    expect($(el, ".qr svg")).not.toBeNull();
    expect(text(el)).toContain("http://192.168.1.5:8584/party#c=abc");
    expect(text(el)).toContain("Pending");
    expect(text(el)).toContain("Ada");
    expect($$(el, "button.remove")).toHaveLength(1); // only the queued one
  });

  it("approves, rejects, removes and blocks", async () => {
    const api = fakeApi(active());
    const el = await mount(api);
    await click(el, "button.approve");
    expect(api.approveRequest).toHaveBeenCalledWith(1);
    await click(el, "button.reject");
    expect(api.rejectRequest).toHaveBeenCalledWith(1);
    await click(el, "button.remove");
    expect(api.removeRequest).toHaveBeenCalledWith(2);
    await click(el, "button.block");
    expect(api.blockGuest).toHaveBeenCalledWith(1, true);
    expect(api.party.mock.calls.length).toBeGreaterThan(4); // refreshed after each
  });

  it("asks before ending and makes a new link", async () => {
    const api = fakeApi(active());
    const el = await mount(api);
    await click(el, "button.end");
    expect(api.endParty).not.toHaveBeenCalled();
    await click(el, "button.confirm-end");
    expect(api.endParty).toHaveBeenCalled();
    await click(el, "button.rotate");
    expect(api.rotatePartyCode).toHaveBeenCalled();
  });

  it("warns when the link is localhost and saves a public address", async () => {
    const api = fakeApi(active({ join_url: "http://localhost:8584/party#c=abc" }));
    const el = await mount(api);
    expect(text(el)).toContain("can't open localhost");
    ($(el, "input[name=public_url]") as HTMLInputElement).value = "https://music.example.com";
    $(el, "form.public")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await tick();
    expect(api.setPublicUrl).toHaveBeenCalledWith("https://music.example.com");
  });

  it("clears the public address when saved empty", async () => {
    const api = fakeApi(active());
    const el = await mount(api);
    $(el, "form.public")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await tick();
    expect(api.setPublicUrl).toHaveBeenCalledWith(null);
  });

  it("says it can't reach RoomEncore when saving the address gets no answer", async () => {
    const api = fakeApi(active());
    api.setPublicUrl.mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await mount(api);
    $(el, "form.public")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await tick(); await el.updateComplete;
    expect($(el, "[role=alert]")!.textContent).toBe("Couldn't reach RoomEncore.");
  });

  it("shows the server's error when starting fails", async () => {
    const api = fakeApi();
    const { ApiError } = await import("@roomencore/client");
    api.startParty.mockRejectedValue(new ApiError(422, "invalid_request", "spotify is not a connected service that can search"));
    const el = await mount(api);
    await click(el, "button.start");
    expect($(el, "[role=alert]")!.textContent).toContain("not a connected service");
  });

  it("lists pending oldest first and recent newest first", async () => {
    const requests = [5, 4, 3, 2, 1].map((id) => req({ id, title: `S${id}`, status: id % 2 ? "pending" : "queued" }));
    const el = await mount(fakeApi(active({ requests })));
    const titles = (h: string) => {
      const ul = [...el.shadowRoot!.querySelectorAll("h3")].find((x) => x.textContent === h)!.nextElementSibling!;
      return [...ul.querySelectorAll(".t")].map((t) => t.textContent);
    };
    expect(titles("Pending")).toEqual(["S1", "S3", "S5"]);
    expect(titles("Recent")).toEqual(["S4", "S2"]);
  });

  it("shows the newest of many recent songs", async () => {
    const requests = Array.from({ length: 30 }, (_, i) => req({ id: 30 - i, title: `S${30 - i}`, status: "queued" }));
    const el = await mount(fakeApi(active({ requests })));
    const shown = $$(el, "button.remove").map((b) => b.getAttribute("aria-label"));
    expect(shown[0]).toBe("Remove S30");
    expect(shown).not.toContain("Remove S1");
  });

  it("drops a half-finished end confirmation when the party ends elsewhere", async () => {
    const api = fakeApi(active());
    const el = await mount(api);
    await click(el, "button.end");
    api.party.mockResolvedValue({ active: false });
    await el.refresh(); await el.updateComplete;
    api.party.mockResolvedValue(active());
    await el.refresh(); await el.updateComplete;
    expect($(el, "button.confirm-end")).toBeNull();
    expect($(el, "button.end")).not.toBeNull();
  });

  it("shows generic copy for a validation error", async () => {
    const api = fakeApi();
    const { ApiError } = await import("@roomencore/client");
    api.startParty.mockRejectedValue(new ApiError(422, "http_error"));
    const el = await mount(api);
    await click(el, "button.start");
    expect($(el, "[role=alert]")!.textContent).toBe("Something went wrong. Try again.");
  });

  it("is read-only without edit rights", async () => {
    const el = await mount(fakeApi(active()), false);
    expect($$(el, "button.approve, button.end, button.block, button.rotate").every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(($(el, "input[name=public_url]") as HTMLInputElement).disabled).toBe(true);
  });
});
