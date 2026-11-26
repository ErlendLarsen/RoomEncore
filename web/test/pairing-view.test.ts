import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@roomencore/client";
import "../src/views/pairing-view";
import type { PairingView } from "../src/views/pairing-view";
import { TOKEN_KEY } from "../src/pairing";

const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const $ = (el: Element, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement | null;

async function mount(claim: (code: string) => Promise<string>) {
  const el = document.createElement("re-pairing") as PairingView;
  el.claim = claim;
  document.body.append(el);
  await el.updateComplete;
  return el;
}

async function enter(el: PairingView, code: string) {
  ($(el, "input[name=code]") as HTMLInputElement).value = code;
  ($(el, "form.code") as HTMLFormElement).requestSubmit();
  await tick(); await el.updateComplete;
}

afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe("<re-pairing> code", () => {
  it("claims the code, saves the token and fires paired", async () => {
    const claim = vi.fn(async () => "tok");
    const el = await mount(claim);
    const paired = vi.fn();
    el.addEventListener("paired", (e) => paired((e as CustomEvent).detail));
    await enter(el, "042137");
    expect(claim).toHaveBeenCalledWith("042137");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("tok");
    expect(paired).toHaveBeenCalledWith("tok");
  });

  it("says when the code is wrong or expired", async () => {
    const el = await mount(async () => { throw new ApiError(404, "not_found"); });
    await enter(el, "000000");
    expect($(el, "#code-err")!.textContent).toContain("wrong or has expired");
  });

  it("says when there were too many tries", async () => {
    const el = await mount(async () => { throw new ApiError(429, "rate_limited"); });
    await enter(el, "000000");
    expect($(el, "#code-err")!.textContent).toContain("Too many tries");
  });

  it("still offers the token paste", async () => {
    const el = await mount(async () => "tok");
    expect($(el, "input[name=token]")).not.toBeNull();
  });

  it("shows a notice handed in by the app", async () => {
    const el = await mount(async () => "tok");
    el.notice = "That code is wrong or has expired.";
    await el.updateComplete;
    expect($(el, "#code-err")!.textContent).toContain("wrong or has expired");
  });
});
