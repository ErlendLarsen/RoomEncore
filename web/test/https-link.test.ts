import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient, HouseholdStore } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import "../src/views/home-view";
import type { HomeView } from "../src/views/home-view";
import "../src/views/https-link";
import type { HttpsLink } from "../src/views/https-link";
import { household } from "./fixtures";

const URL_ = "https://roomencore.example:8584";

async function mount(url: string | null = URL_, protocol = "http:") {
  const el = document.createElement("re-https-link") as HttpsLink;
  Object.assign(el, { url, protocol });
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const link = (el: HttpsLink) => el.shadowRoot!.querySelector("a");
async function dismiss(el: HttpsLink) {
  el.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-label=Dismiss]")!.click();
  await el.updateComplete;
}

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); vi.restoreAllMocks(); });

describe("<re-https-link>", () => {
  it("links to the https address over http", async () => {
    const el = await mount();
    expect(el.shadowRoot!.querySelectorAll("a")).toHaveLength(1);
    expect(link(el)!.getAttribute("href")).toBe(URL_);
    expect(link(el)!.textContent).toBe("Install the app: open the https address");
  });

  it("shows nothing over https or without an address", async () => {
    expect(link(await mount(URL_, "https:"))).toBeNull();
    expect(link(await mount(null))).toBeNull();
  });

  it("stays dismissed", async () => {
    const el = await mount();
    await dismiss(el);
    expect(link(el)).toBeNull();
    expect(localStorage.getItem("roomencore.httpsLinkDismissed")).toBe("1");
    el.remove();
    expect(link(await mount())).toBeNull();
  });

  it("still hides when storage throws", async () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const el = await mount();
    expect(link(el)).not.toBeNull();
    await dismiss(el);
    expect(link(el)).toBeNull();
  });
});

describe("Home and the https address", () => {
  async function home() {
    const el = document.createElement("re-home") as HomeView;
    el.state = household();
    document.body.append(el);
    await el.updateComplete;
    return el;
  }

  it("passes it to the link, and has none by default (the HA card)", async () => {
    const el = await home();
    const child = () => el.shadowRoot!.querySelector("re-https-link") as HttpsLink;
    expect(child().url).toBeNull();
    el.httpsUrl = URL_;
    await el.updateComplete;
    expect(child().url).toBe(URL_);
  });

  it("takes it from /health on connect, and ignores a failure", async () => {
    vi.spyOn(HouseholdStore.prototype, "start").mockResolvedValue();
    vi.spyOn(window, "fetch").mockReturnValue(new Promise(() => {}));
    let down = true;
    const health = vi.spyOn(ApiClient.prototype, "health").mockImplementation(async () => {
      if (down) throw new Error("down");
      return { status: "ok", version: "1", https_url: URL_ };
    });
    const app = document.createElement("re-app") as AppRoot;
    document.body.append(app);
    const url = () => (app as unknown as { httpsUrl: string | null }).httpsUrl;
    app.connect("t");
    await vi.waitFor(() => expect(health).toHaveBeenCalled());
    expect(url()).toBeNull();
    down = false;
    app.connect("t");
    await vi.waitFor(() => expect(url()).toBe(URL_));
  });
});
