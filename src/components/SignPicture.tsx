import { useEffect, useRef } from 'react';
import { signArea } from '../reader/area.ts';
import type { PictureText } from '../reader/client.ts';
import type { Point } from '../reader/image.ts';
import type { SignReading } from '../reader/signs.ts';

interface Props {
  file: Blob | null;
  text: PictureText | null;
  reading: SignReading | null;
  /** For a picture that showed no prices: the person taps the sign in it, and that part is read closer. */
  onPoint?: (at: Point) => void;
}

/** The part of the picture with the prices in it, so the person can compare at a glance. */
export function SignPicture({ file, text, reading, onPoint }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!file) return;
    let stale = false;
    void createImageBitmap(file).then(
      (image) => {
        const target = canvas.current;
        const pen = target?.getContext('2d');
        if (stale || !target || !pen) return image.close();
        const scale = text ? image.width / text.width : 1;
        const area =
          text && reading && reading.prices.length > 0
            ? signArea(reading.boxes, text.width, text.height)
            : { x: 0, y: 0, width: image.width / scale, height: image.height / scale };
        const wide = Math.min(1000, area.width * scale);
        target.width = Math.round(wide);
        target.height = Math.round((wide * area.height) / area.width);
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(image, area.x * scale, area.y * scale, area.width * scale, area.height * scale, 0, 0, target.width, target.height);
        image.close();
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [file, text, reading]);
  // With nothing read, the number pad needs the room more.
  const small = reading !== null && reading.prices.length === 0;
  const picture = <canvas ref={canvas} className={small ? 'picture picture-small' : 'picture'} role="img" aria-label={reading ? 'The prices in your picture' : 'Your picture'} width="4" height="2" />;
  if (!onPoint) return picture;
  return (
    <button
      type="button"
      className="picture-point"
      aria-label="Look closer at the sign you tap"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        // From a keyboard there's no telling where, so then it's the middle.
        onPoint(e.detail === 0 ? { x: 0.5, y: 0.5 } : { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
      }}
    >
      {picture}
    </button>
  );
}
