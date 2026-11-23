/**
 * At most one `send` per `ms`, never two in flight; the latest value always goes out last.
 * Each caller's promise settles with the send that carried its value (or a later one).
 */
export function throttle<A>(send: (a: A) => Promise<unknown>, ms: number): (a: A) => Promise<void> {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let pending: { a: A } | null = null;
  let waiters: Array<{ res: () => void; rej: (e: unknown) => void }> = [];

  const schedule = () => {
    if (timer || inFlight || !pending) return;
    const wait = last + ms - Date.now();
    if (wait <= 0) fire();
    else timer = setTimeout(() => { timer = null; schedule(); }, wait);
  };

  const fire = () => {
    last = Date.now();
    inFlight = true;
    const a = pending!.a;
    const ws = waiters;
    pending = null;
    waiters = [];
    const done = () => { inFlight = false; schedule(); };
    send(a).then(() => { ws.forEach((w) => w.res()); done(); }, (e) => { ws.forEach((w) => w.rej(e)); done(); });
  };

  return (a) => new Promise<void>((res, rej) => {
    pending = { a };
    waiters.push({ res, rej });
    schedule();
  });
}
