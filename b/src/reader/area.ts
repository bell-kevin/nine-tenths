import type { Box } from './image.ts';

/** The part of the picture that holds these boxes. "wider" is how much more to take in, for finding the names and prices around them. */
export function signArea(boxes: Box[], width: number, height: number, wider = 0.3): { x: number; y: number; width: number; height: number } {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    const [across, down] = [Math.abs(Math.cos(b.angle)), Math.abs(Math.sin(b.angle))];
    const halfWide = (b.width * across + b.height * down) / 2;
    const halfHigh = (b.width * down + b.height * across) / 2;
    // Names are usually to the left of a price or above it, about as far away as the price is wide.
    left = Math.min(left, b.x - halfWide - b.width * 1.1 * wider);
    right = Math.max(right, b.x + halfWide + b.width * 0.6 * wider);
    top = Math.min(top, b.y - halfHigh - b.height * 1.1 * wider);
    bottom = Math.max(bottom, b.y + halfHigh + b.height * 0.9 * wider);
  }
  left = Math.max(0, left);
  top = Math.max(0, top);
  return { x: left, y: top, width: Math.min(width, right) - left, height: Math.min(height, bottom) - top };
}
