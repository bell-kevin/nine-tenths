import { useRef } from 'react';
import type { PointerEvent } from 'react';
import { InfoIcon, ListIcon, WholeIcon } from './Icons.tsx';

/** A pull this long, in pixels, moves the list. */
const PULL = 32;
/** Less than this is a finger that isn't quite still. */
const STILL = 6;

/**
 * The top edge of the list. Tap it or pull it down for the whole map, and tap
 * it or pull it up to bring the list back.
 */
export function Handle({ full, movable, onFull, onAbout }: { full: boolean; movable: boolean; onFull: (full: boolean) => void; onAbout: () => void }) {
  const start = useRef<number | null>(null);
  const pulled = useRef(false);
  const follow = (e: PointerEvent<HTMLDivElement>, by: number) => {
    const panel = e.currentTarget.parentElement;
    if (panel) panel.style.translate = by === 0 ? '' : `0 ${full ? Math.max(-PULL, Math.min(0, by)) : Math.max(0, by)}px`;
  };
  return (
    <div
      className={movable ? 'handle handle-pull' : 'handle'}
      onPointerDown={(e) => {
        pulled.current = false;
        if (movable) start.current = e.clientY;
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        const by = e.clientY - start.current;
        if (!pulled.current && Math.abs(by) < STILL) return;
        if (!pulled.current) e.currentTarget.setPointerCapture(e.pointerId);
        pulled.current = true;
        follow(e, by);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const by = e.clientY - start.current;
        start.current = null;
        follow(e, 0);
        if (pulled.current && (full ? by < -PULL : by > PULL)) onFull(!full);
      }}
      onPointerCancel={(e) => {
        start.current = null;
        follow(e, 0);
      }}
    >
      <span className="handle-name">Nine Tenths</span>
      {movable && (
        <button
          type="button"
          className="handle-main"
          aria-expanded={!full}
          onClick={() => {
            // The end of a pull isn't a tap.
            if (!pulled.current) onFull(!full);
            pulled.current = false;
          }}
        >
          {full ? <ListIcon /> : <WholeIcon />} {full ? 'Show list' : 'Full map'}
        </button>
      )}
      <button type="button" className="handle-about" onClick={onAbout} aria-label="About Nine Tenths">
        <InfoIcon />
      </button>
    </div>
  );
}
