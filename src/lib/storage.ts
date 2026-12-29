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

export function write(name: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    // Private browsing or a full phone: it lasts until the page closes.
  }
}
