/** Offline shell, only over https: browsers refuse service workers on plain http (except localhost). */
export function registerSW(loc: Pick<Location, "protocol">, nav: { serviceWorker?: { register(url: string, opts: RegistrationOptions): Promise<unknown> } }) {
  if (loc.protocol !== "https:" || !nav.serviceWorker) return false;
  void nav.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { /* the app works without it */ });
  return true;
}
