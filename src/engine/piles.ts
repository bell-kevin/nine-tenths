/**
 * Which prices show on the map and which wait as dots, when they'd lie on top of
 * each other. The best one shows. Every price that waits behind another counts for
 * the shown one nearest to its own station, not for whichever covers it: seen from
 * far off, a bubble reaches over a few states, and its count should say what's there.
 */

/** A price on the screen, in pixels: where its tip points, and how far it reaches to each side and up. */
export interface Bubble {
  id: string;
  x: number;
  y: number;
  half: number;
  high: number;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The part of the map that can be seen, and the buttons and cards that lie on it. */
export interface Free extends Box {
  blocks: Box[];
  /** The dot where the person is. No price lies on it as long as there's another way. */
  me?: Box | null;
}

export interface Piles {
  hidden: Set<string>;
  /** What each shown price stands for besides itself. */
  piles: Map<string, string[]>;
  /** How far a bubble moves to one side to stay whole. Its tip stays where it is. */
  slides: Map<string, number>;
}

/** How much room a price wants around itself. */
const GAP = 3;
/** The lowest part of a bubble is its tip and its edge, with no digits in it. */
const TIP = 12;
/** Two edges this close only touch. */
const TOUCH = 0.01;

const boxOf = ({ x, y, half, high }: Bubble, rise: number, slide = 0): Box => ({ left: x + slide - half - GAP, right: x + slide + half + GAP, top: y - high - rise - GAP * 3, bottom: y + GAP });
const meet = (a: Box, b: Box) => a.left < b.right - TOUCH && a.right > b.left + TOUCH && a.top < b.bottom - TOUCH && a.bottom > b.top + TOUCH;
const isOn = ({ x, y }: Bubble, b: Box) => x > b.left && x < b.right && y > b.top && y < b.bottom;

const isClear = (box: Box, free: Free) => box.left >= free.left - TOUCH && box.right <= free.right + TOUCH && !free.blocks.some((b) => meet(box, b));

/** The shortest way to one side that gets the whole bubble into view. Null when there's none, or the station itself can't be seen. */
function slideFor(bubble: Bubble, rise: number, free: Free): number | null {
  const box = boxOf(bubble, rise);
  const { me = null } = free;
  if (bubble.x < free.left || bubble.x > free.right || box.top < free.top || box.bottom > free.bottom || free.blocks.some((b) => isOn(bubble, b))) return null;
  const ways = [0, free.left - box.left, free.right - box.right, ...[...free.blocks, ...(me ? [me] : [])].flatMap((b) => [b.right - box.left, b.left - box.right])]
    .filter((slide) => Math.abs(slide) <= bubble.half && isClear(boxOf(bubble, rise, slide), free))
    .sort((a, b) => Math.abs(a) - Math.abs(b));
  return ways.find((slide) => !me || !meet({ ...boxOf(bubble, rise, slide), bottom: bubble.y - TIP }, me)) ?? ways[0] ?? null;
}

const moveBox = (box: Box, by: number): Box => ({ ...box, left: box.left + by, right: box.right + by });

function pileOnce(bubbles: Bubble[], free: Free, riseOf: (id: string) => number): Piles {
  const shown: (Bubble & { box: Box })[] = [];
  const slides = new Map<string, number>();
  /** A bubble that came in from the side of the screen can need the place of its neighbor, which moves over if it can. */
  const makeWay = (box: Box, slide: number) => {
    const [other, ...more] = shown.filter((s) => meet(s.box, box));
    if (!other) return true;
    if (more.length > 0 || slide === 0) return false;
    const by = slide < 0 ? box.left - other.box.right : box.right - other.box.left;
    const moved = moveBox(other.box, by);
    const whole = (slides.get(other.id) ?? 0) + by;
    if (Math.abs(whole) > other.half || !isClear(moved, free) || shown.some((s) => s !== other && meet(s.box, moved))) return false;
    other.box = moved;
    slides.set(other.id, whole);
    return true;
  };
  const behind: Bubble[] = [];
  const hidden = new Set<string>();
  for (const bubble of bubbles) {
    const rise = riseOf(bubble.id);
    const slide = slideFor(bubble, rise, free);
    const box = boxOf(bubble, rise, slide ?? 0);
    if (slide !== null && makeWay(box, slide)) {
      shown.push({ ...bubble, box });
      slides.set(bubble.id, slide);
      continue;
    }
    hidden.add(bubble.id);
    // With room for the price and none for its count, it stands behind another one, or its pile would be lost.
    if (slide !== null || (rise > 0 && slideFor(bubble, 0, free) !== null)) behind.push(bubble);
  }
  const piles = new Map<string, string[]>(shown.map(({ id }) => [id, []]));
  // Only now is it clear which ones show.
  for (const { id, x, y } of shown.length > 0 ? behind : []) {
    const far = (s: Bubble) => (s.x - x) ** 2 + (s.y - y) ** 2;
    const nearest = shown.reduce((best, s) => (far(s) < far(best) ? s : best));
    piles.get(nearest.id)?.push(id);
  }
  return { hidden, piles, slides };
}

/**
 * Takes the prices best first. "rise" is how much higher a bubble gets with a
 * count on top of it. A price that has no room because of a button, a card or the
 * edge of the map stands behind no other.
 */
export function pileUp(bubbles: Bubble[], free: Free, rise = 0): Piles {
  // A count needs room too, and making that room can give another price a count.
  const counted = new Set<string>();
  for (;;) {
    const result = pileOnce(bubbles, free, (id) => (counted.has(id) ? rise : 0));
    const more = [...result.piles].filter(([id, behind]) => behind.length > 0 && !counted.has(id));
    if (rise === 0 || more.length === 0) return result;
    for (const [id] of more) counted.add(id);
  }
}

/**
 * How much of each side of the map is covered, so that its middle is the middle of what can be seen. "high" and "wide"
 * are the map's size and "edge" is where the list begins. Phones measure in parts of a pixel, and the map takes no side
 * that's even a little less than nothing.
 */
export function paddingFor(blocks: Box[], wide: number, high: number, edge: number): Box {
  const padding = { top: 0, bottom: high - edge, left: 0, right: 0 };
  for (const b of blocks) {
    if (b.right - b.left > wide * 0.4 || b.top > high / 2) {
      if (b.top > high / 2) padding.bottom = Math.max(padding.bottom, high - b.top);
      else padding.top = Math.max(padding.top, b.bottom);
    } else if (b.left < wide / 4) padding.left = Math.max(padding.left, b.right);
  }
  // A card beside the map leaves it all of its height.
  if (padding.left > 0) padding.top = 0;
  const upTo = (side: number, most: number) => Math.max(0, Math.min(side, most));
  return { top: upTo(padding.top, high / 3), bottom: upTo(padding.bottom, high / 3), left: upTo(padding.left, wide / 2), right: 0 };
}

/** Where the map looks. */
export interface View {
  lat: number;
  lng: number;
  zoom: number;
}

/** This much closer than the whole country still looks like all of it, with a coast cut off. */
const NEARLY = 0.4;
/** A smaller step than this is a finger that wasn't quite still. */
const STEP = 0.05;

/**
 * Where the map goes when somebody stops zooming at about the whole country: to all of it, so that both coasts and their
 * prices are on the screen. "from" is the zoom they came from. Null when it stays where they left it: closer in, far away
 * from there, or on the way in to one part of the country.
 */
export function wholeView(at: View, whole: View, from: number): View | null {
  const near = at.lat > 5 && at.lat < 62 && at.lng > -150 && at.lng < -50;
  if (!near || at.zoom > whole.zoom + NEARLY) return null;
  const all = { lat: whole.lat, lng: whole.lng, zoom: Math.min(at.zoom, whole.zoom) };
  if (at.zoom < from - STEP) return all;
  const middle = Math.abs(at.lat - whole.lat) < 8 && Math.abs(at.lng - whole.lng) < 6;
  return middle && from < whole.zoom - STEP && at.zoom > whole.zoom ? all : null;
}
