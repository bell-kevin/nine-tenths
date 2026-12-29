/** Plain pixels, the same shape as the browser's ImageData, so the reader also runs in tests. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A tilted rectangle around some text: its middle, its size, and its tilt in radians. */
export interface Box extends Point {
  width: number;
  height: number;
  angle: number;
}

/** One pixel between four, for all three colors. */
function sample(image: Pixels, x: number, y: number, out: Float32Array, at: number, stride: number) {
  const { data, width, height } = image;
  const cx = Math.min(width - 1.001, Math.max(0, x));
  const cy = Math.min(height - 1.001, Math.max(0, y));
  const x0 = cx | 0;
  const y0 = cy | 0;
  const fx = cx - x0;
  const fy = cy - y0;
  const i = (y0 * width + x0) * 4;
  const down = width * 4;
  for (let c = 0; c < 3; c++) {
    const top = data[i + c] * (1 - fx) + data[i + 4 + c] * fx;
    const bottom = data[i + down + c] * (1 - fx) + data[i + down + 4 + c] * fx;
    out[at + c * stride] = top * (1 - fy) + bottom * fy;
  }
}

/**
 * Cuts a tilted box out of the picture and straightens it. The result holds all
 * the blues, then the greens, then the reds, which is how the models were trained.
 */
export function cut(image: Pixels, box: Box, width: number, height: number, mean: number[], spread: number[]): Float32Array {
  const plane = width * height;
  const out = new Float32Array(plane * 3);
  const rgb = new Float32Array(3);
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const stepX = box.width / width;
  const stepY = box.height / height;
  // Shrinking a lot: average a few spots per pixel so thin strokes don't vanish.
  const spots = Math.min(4, Math.max(1, Math.round(Math.max(stepX, stepY))));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < spots; sy++) {
        for (let sx = 0; sx < spots; sx++) {
          const u = (x + (sx + 0.5) / spots) * stepX - box.width / 2;
          const v = (y + (sy + 0.5) / spots) * stepY - box.height / 2;
          sample(image, box.x + u * cos - v * sin - 0.5, box.y + u * sin + v * cos - 0.5, rgb, 0, 1);
          r += rgb[0];
          g += rgb[1];
          b += rgb[2];
        }
      }
      const n = spots * spots * 255;
      const i = y * width + x;
      out[i] = (b / n - mean[0]) / spread[0];
      out[plane + i] = (g / n - mean[1]) / spread[1];
      out[plane * 2 + i] = (r / n - mean[2]) / spread[2];
    }
  }
  return out;
}

/** The smallest tilted rectangle around some points. */
export function boxAround(points: Point[]): Box {
  const hull = hullOf(points);
  let best: Box | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of hull) {
      const u = p.x * cos + p.y * sin;
      const v = p.y * cos - p.x * sin;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const width = maxU - minU;
    const height = maxV - minV;
    if (best && width * height >= best.width * best.height) continue;
    const u = (minU + maxU) / 2;
    const v = (minV + maxV) / 2;
    best = { x: u * cos - v * sin, y: u * sin + v * cos, width, height, angle };
  }
  if (!best) return { x: points[0].x, y: points[0].y, width: 1, height: 1, angle: 0 };
  // Text on a sign runs across, so take the reading that tilts least.
  let { width, height, angle } = best;
  while (angle > Math.PI / 4) {
    angle -= Math.PI / 2;
    [width, height] = [height, width];
  }
  while (angle <= -Math.PI / 4) {
    angle += Math.PI / 2;
    [width, height] = [height, width];
  }
  return { ...best, width, height, angle };
}

function hullOf(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const turn = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const line: Point[] = [];
    for (const p of list) {
      while (line.length >= 2 && turn(line[line.length - 2], line[line.length - 1], p) <= 0) line.pop();
      line.push(p);
    }
    line.pop();
    return line;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
