/**
 * At most one `send` per `ms`; the latest value always goes out last.
 * Each caller's promise settles with the send that carried its value (or a later one).
 */
export function throttle<A>(send: (a: A) => Promise<unknown>, ms: number): (a: A) => Promise<void> {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { a: A } | null = null;
  let waiters: Array<{ res: () => void; rej: (e: unknown) => void }> = [];

  const fire = () => {
    timer = null;
    last = Date.now();
    const a = pending!.a;
    const ws = waiters;
    pending = null;
    waiters = [];
    send(a).then(() => ws.forEach((w) => w.res()), (e) => ws.forEach((w) => w.rej(e)));
  };

  return (a) => new Promise<void>((res, rej) => {
    pending = { a };
    waiters.push({ res, rej });
    if (timer) return;
    const wait = last + ms - Date.now();
    if (wait <= 0) fire();
    else timer = setTimeout(fire, wait);
  });
}
