import { afterEach, describe, expect, it } from "vitest";
import "../src/views/search-view";

afterEach(() => document.body.replaceChildren());

async function search(query: string) {
  const el = Object.assign(document.createElement("re-search"), {
    model: { query, kind: "all", groups: [], paging: new Set(), moreFailed: new Set(), providers: [], provider: "all" },
  }) as unknown as HTMLElement & { updateComplete: Promise<unknown> };
  document.body.append(el);
  await el.updateComplete;
  return el.shadowRoot!.textContent!;
}

describe("Search before a query", () => {
  it("says what to do until there are two letters", async () => {
    expect(await search("")).toContain("Type at least two letters.");
    expect(await search("a")).toContain("Type at least two letters.");
  });
  it("says nothing once searching can start", async () => {
    expect(await search("ab")).not.toContain("Type at least two letters.");
  });
});
