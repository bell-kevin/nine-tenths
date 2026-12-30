/** Writes the tags a phone's camera puts in a picture, for tests that need a picture with a time and a place. */
interface Tags {
  /** The camera's own clock, such as "2026:12:28 17:20:00". */
  taken?: string;
  /** Such as "-07:00". */
  zone?: string;
  place?: { lat: number; lng: number };
  /** The satellites' clock, in UTC. */
  heard?: string;
  /** What Android leaves of a place: every field there, and nothing in it. */
  blanked?: boolean;
  little?: boolean;
}

type Entry = [tag: number, type: number, values: number[] | string];

export function tagBytes({ taken, zone, place, heard, blanked = false, little = false }: Tags): Uint8Array {
  const bytes: number[] = little ? [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0] : [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8];
  const put = (at: number, value: number, size: number) => {
    for (let i = 0; i < size; i++) bytes[at + i] = Math.floor(value / 256 ** (little ? i : size - 1 - i)) % 256;
  };
  const part = (entries: Entry[]) => {
    const start = bytes.length;
    const long: [number, Entry][] = [];
    for (let i = 0; i < 2 + entries.length * 12 + 4; i++) bytes.push(0);
    put(start, entries.length, 2);
    entries.forEach((entry, i) => {
      const [tag, type, values] = entry;
      const here = start + 2 + i * 12;
      put(here, tag, 2);
      put(here + 2, type, 2);
      put(here + 4, type === 2 ? values.length + 1 : type === 5 ? values.length / 2 : values.length, 4);
      if (type === 4) put(here + 8, values[0] as number, 4);
      else if (type === 2 && values.length < 4) [...(values as string)].forEach((c, k) => (bytes[here + 8 + k] = c.charCodeAt(0)));
      else long.push([here + 8, entry]);
    });
    for (const [pointer, [, type, values]] of long) {
      put(pointer, bytes.length, 4);
      if (type === 2) bytes.push(...[...(values as string)].map((c) => c.charCodeAt(0)), 0);
      else
        for (const v of values as number[]) {
          bytes.push(0, 0, 0, 0);
          put(bytes.length - 4, v, 4);
        }
    }
    return start;
  };
  // The first table points at the two others, which come after it.
  part([[0x8769, 4, [0]], [0x8825, 4, [0]]]);
  const camera: Entry[] = [];
  if (taken) camera.push([0x9003, 2, taken]);
  if (zone) camera.push([0x9011, 2, zone]);
  const exif = part(camera);
  const angle = (v: number) => (blanked ? [0, 0, 0, 0, 0, 0] : [Math.floor(v), 1, Math.floor((v % 1) * 60), 1, Math.round((((v % 1) * 60) % 1) * 60 * 100), 100]);
  const gps = part(
    place
      ? [
          [1, 2, blanked ? '' : place.lat < 0 ? 'S' : 'N'],
          [2, 5, angle(Math.abs(place.lat))],
          [3, 2, blanked ? '' : place.lng < 0 ? 'W' : 'E'],
          [4, 5, angle(Math.abs(place.lng))],
          ...(heard && !blanked ? ([[7, 5, heard.slice(11).split(':').flatMap((n) => [Number(n), 1])], [29, 2, heard.slice(0, 10)]] satisfies Entry[]) : []),
        ]
      : [],
  );
  put(8 + 2 + 8, exif, 4);
  put(8 + 2 + 12 + 8, gps, 4);
  return Uint8Array.from(bytes);
}

/** A JPEG with these tags in it. */
export function tagged(jpeg: Uint8Array, tags: Tags): Uint8Array {
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tagBytes(tags)];
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body, ...jpeg.subarray(2)]);
}
