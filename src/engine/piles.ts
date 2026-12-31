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

/** How much room a price wants around itself. */
const GAP = 3;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const boxOf = ({ x, y, half, high }: Bubble): Box => ({ left: x - half - GAP, right: x + half + GAP, top: y - high - GAP * 3, bottom: y + GAP });
const meet = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Takes the prices best first, and the part of the screen that's free from top to
 * bottom. Says which ones wait, and which of those each shown one stands for. A
 * price that only the search box or the bottom edge covers stands behind no other.
 */
export function pileUp(bubbles: Bubble[], top: number, bottom: number): { hidden: Set<string>; piles: Map<string, string[]> } {
  const shown: (Bubble & { box: Box })[] = [];
  const behind: Bubble[] = [];
  const hidden = new Set<string>();
  for (const bubble of bubbles) {
    const box = boxOf(bubble);
    const covered = box.top < top || box.bottom > bottom;
    if (!covered && !shown.some((s) => meet(s.box, box))) {
      shown.push({ ...bubble, box });
      continue;
    }
    hidden.add(bubble.id);
    if (!covered) behind.push(bubble);
  }
  const piles = new Map<string, string[]>(shown.map(({ id }) => [id, []]));
  // Only now is it clear which ones show.
  for (const { id, x, y } of behind) {
    const far = (s: Bubble) => (s.x - x) ** 2 + (s.y - y) ** 2;
    const nearest = shown.reduce((best, s) => (far(s) < far(best) ? s : best));
    piles.get(nearest.id)?.push(id);
  }
  return { hidden, piles };
}
