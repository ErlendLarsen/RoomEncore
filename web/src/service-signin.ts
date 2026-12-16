import type { ApiClient } from "@roomencore/client";

/** Start an added service's link sign-in. Call it straight from the tap: the tab opens before any await (iOS Safari
 *  blocks a later window.open), then points at the login. `before` runs first, e.g. adding the service.
 *  True when the sign-in is waiting for the user's "Done". */
export async function startSignIn(api: Pick<ApiClient, "connect">, provider: string,
                                  before?: () => Promise<unknown>): Promise<boolean> {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  try {
    await before?.();
    const step = await api.connect(provider, {});
    if (!step.url) { tab?.close(); return false; }
    if (tab) tab.location.href = step.url; else window.open(step.url, "_blank");
    return true;
  } catch (e) {
    tab?.close();
    throw e;
  }
}
