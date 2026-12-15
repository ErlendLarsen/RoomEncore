import { afterEach, describe, expect, it } from "vitest";
import "../src/views/playlist-manage-sheet";
import { deleteMessage } from "../src/views/playlist-manage-sheet";
import type { PlaylistManageSheet } from "../src/views/playlist-manage-sheet";

afterEach(() => { document.body.innerHTML = ""; });

async function make(props: Partial<PlaylistManageSheet>) {
  const el = document.createElement("re-playlist-manage-sheet") as PlaylistManageSheet;
  Object.assign(el, { open: true, heading: "H", value: "", message: "", mode: "create" }, props);
  const events: Array<[string, unknown]> = [];
  for (const n of ["submit", "close"]) el.addEventListener(n, (e) => events.push([n, (e as CustomEvent).detail]));
  document.body.append(el);
  await el.updateComplete;
  return { el, events };
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const type = async (el: PlaylistManageSheet, text: string) => {
  const i = q(el, "input") as HTMLInputElement;
  i.value = text; i.dispatchEvent(new Event("input")); await el.updateComplete;
};

describe("<re-playlist-manage-sheet>", () => {
  it("create submits the trimmed name", async () => {
    const { el, events } = await make({ mode: "create" });
    await type(el, "  Road trip ");
    q(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(events).toEqual([["submit", "Road trip"]]);
  });

  it("refuses a name of only spaces", async () => {
    const { el, events } = await make({ mode: "create" });
    await type(el, "   ");
    q(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(events).toEqual([]);
  });

  it("rename starts with the current name", async () => {
    const { el } = await make({ mode: "rename", value: "Mix" });
    expect((q(el, "input") as HTMLInputElement).value).toBe("Mix");
  });

  it("delete shows the message, no input, and confirms with an empty name", async () => {
    const { el, events } = await make({ mode: "delete", message: "Sure?" });
    expect(q(el, "input")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Sure?");
    q(el, "[data-confirm]").click();
    expect(events).toEqual([["submit", ""]]);
  });

  it("Escape and the scrim close", async () => {
    const { el, events } = await make({ mode: "delete" });
    q(el, ".panel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    q(el, ".scrim").click();
    expect(events).toEqual([["close", null], ["close", null]]);
  });

  it("deleteMessage says unfollow for Spotify", () => {
    expect(deleteMessage("Mix", "spotify")).toContain("Spotify library");
    expect(deleteMessage("Mix", "sonos")).toBe('Delete "Mix"? This can\'t be undone.');
  });
});
