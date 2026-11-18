// Node 26 defines a global localStorage that is undefined without --localstorage-file and hides happy-dom's.
const m = new Map<string, string>();
const storage = {
  getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
  removeItem: (k: string) => void m.delete(k), clear: () => m.clear(),
  key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
} as Storage;
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
