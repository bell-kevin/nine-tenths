/** Small things kept on this phone. Everything still works when saving isn't allowed. */
const PREFIX = 'nine-tenths:';

export function read<T>(name: string, fallback: T): T {
  try {
    const text = localStorage.getItem(PREFIX + name);
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
}

/** False when it couldn't be saved, such as in private browsing or on a full phone. Then it lasts until the page closes. */
export function write(name: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
