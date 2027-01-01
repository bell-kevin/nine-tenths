/**
 * The site's own data files, as text, each loaded once. The copy that the phone
 * saved comes first, so there's something on the screen right away, also without a
 * signal. Then the site is asked whether that's still the newest one, and if it
 * isn't, whoever shows it hears so.
 */

/** The service worker puts this on a file from the phone's saved copies (see sw.js). */
const SAVED = 'x-saved';
/** And with this on a request, it goes to the site and not to the saved copy. */
const NEWEST = 'x-newest';
/** Several files often change together, so whoever shows them hears it once. */
const TOGETHER_MS = 150;

export class Files {
  /** Goes up whenever a file turned out to have changed. */
  changes = 0;
  private kept = new Map<string, Promise<string>>();
  private asking = new Set<string>();
  private listeners = new Set<() => void>();
  private telling: ReturnType<typeof setTimeout> | undefined;
  private ask: typeof fetch;

  constructor(ask: typeof fetch = (...what) => fetch(...what)) {
    this.ask = ask;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = () => this.changes;

  /** What's in a file. One that failed can be tried again. */
  text(path: string): Promise<string> {
    let text = this.kept.get(path);
    if (!text) {
      text = this.first(path);
      this.kept.set(path, text);
      text.catch(() => this.kept.delete(path));
    }
    return text;
  }

  private async first(path: string): Promise<string> {
    const res = await this.ask(`./data/${path}`);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    if (res.headers.has(SAVED)) void this.recheck(path);
    return res.text();
  }

  /** Asks the site for the newest copy, and says whether it's another one. Without a signal, the one on hand stays. */
  async recheck(path: string): Promise<boolean> {
    if (this.asking.has(path)) return false;
    this.asking.add(path);
    try {
      const res = await this.ask(`./data/${path}`, { cache: 'no-cache', headers: { [NEWEST]: '1' } });
      const now = await res.text();
      if (!res.ok || now === (await this.kept.get(path))) return false;
      JSON.parse(now); // Some networks answer everything with a sign-in page.
      this.kept.set(path, Promise.resolve(now));
      this.tell();
      return true;
    } catch {
      return false; // The copy on hand is still a good one.
    } finally {
      this.asking.delete(path);
    }
  }

  /** The same for every file that's been used. */
  recheckAll = () => Promise.all([...this.kept.keys()].map((path) => this.recheck(path)));

  private tell() {
    this.telling ??= setTimeout(() => {
      this.telling = undefined;
      this.changes++;
      for (const listener of this.listeners) listener();
    }, TOGETHER_MS);
  }
}
