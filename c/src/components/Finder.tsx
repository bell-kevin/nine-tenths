import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Lens, LensError } from '../lib/lens.ts';
import type { NoLens } from '../lib/lens.ts';
import { CameraIcon, CheckIcon, CloseIcon, PicturesIcon } from './Icons.tsx';

interface Props {
  /** How many signs have been taken so far. */
  count: number;
  /** How the latest one is coming along: "3 prices read". */
  latest: string;
  /** Set when these pictures are for a sign that's already there. */
  again: string | null;
  /** Gets the pictures of one press. "same" is for one more go at the last sign. */
  onTake: (pictures: Blob[], at: number, same: boolean) => void;
  onDone: () => void;
  onClose: () => void;
  /** The camera is running, so a question about the location won't cover the one about the camera. */
  onReady: () => void;
  /** This camera won't do, on this phone or for now. */
  onFail: (why: NoLens) => void;
  /** The phone's own camera app, for when this one won't do. */
  onPhoneCamera: () => void;
  /** Pictures from the phone's gallery. */
  onEarlier: () => void;
}

const SORRY: Record<NoLens, string> = {
  refused: 'This site isn’t allowed to use the camera here. Your phone’s own camera app works too.',
  none: 'The camera didn’t start here. Your phone’s own camera app works too.',
  coarse: 'Your phone’s own camera app takes sharper pictures than this page can.',
};

/** One tap each. Two fingers get to anything in between. */
const STEPS = [1, 2, 4, 8];
/** Stays where it was put from one sign to the next, but not for the next drive. */
const ZOOM_KEPT_MS = 3 * 60_000;
let lastZoom = { times: 1, at: 0 };
const zoomBefore = () => (Date.now() - lastZoom.at < ZOOM_KEPT_MS ? lastZoom.times : 1);

/** The camera, filling the screen: one big button, one press for each sign. */
export function Finder({ count, latest, again, onTake, onDone, onClose, onReady, onFail, onPhoneCamera, onEarlier }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const lens = useRef<Lens | null>(null);
  const [state, setState] = useState<'starting' | 'ready' | 'taking' | NoLens>('starting');
  /** "cut" is the part of it that only enlarges the picture. */
  const [zoom, setZoom] = useState({ most: 1, now: 1, cut: 1, own: 1 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ apart: number; zoom: number } | null>(null);
  const [flash, setFlash] = useState(0);
  const tell = useRef({ onReady, onFail });
  useEffect(() => {
    tell.current = { onReady, onFail };
  });

  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    box.showModal();
    box.focus();
    return () => box.close();
  }, []);

  const show = (to: number) => {
    const camera = lens.current;
    if (!camera) return 1;
    const now = Math.min(camera.closest, Math.max(1, to));
    const cut = camera.zoomTo(now);
    setZoom({ most: camera.closest, now, cut, own: camera.own });
    return now;
  };
  const zoomTo = (to: number) => {
    lastZoom = { times: show(to), at: Date.now() };
  };
  const apart = () => {
    const [a, b] = [...fingers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onFinger = (e: PointerEvent) => {
    if (e.type === 'pointerdown' || fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size !== 2) return;
    if (pinch.current === null) pinch.current = { apart: Math.max(20, apart()), zoom: zoom.now };
    else zoomTo((pinch.current.zoom * apart()) / pinch.current.apart);
  };
  const offFinger = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    pinch.current = null;
  };

  useEffect(() => {
    let gone = false;
    let awake: { release: () => Promise<void> } | null = null;
    const start = async () => {
      const screen = video.current;
      if (!screen) return;
      try {
        const opened = await Lens.open(screen);
        if (gone) return opened.close();
        lens.current = opened;
        show(zoomBefore());
        setState('ready');
        // Some phones only say what their camera can do once it has been running for a moment.
        setTimeout(() => {
          if (lens.current === opened) show(zoomBefore());
        }, 800);
        tell.current.onReady();
        // A dark screen would mean unlocking the phone for every sign.
        awake = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
      } catch (error) {
        if (gone) return;
        const why = error instanceof LensError ? error.why : 'none';
        setState(why);
        tell.current.onFail(why);
      }
    };
    // Phones take the camera back when the page goes to the background.
    const wake = () => {
      if (document.hidden) {
        lens.current?.close();
        lens.current = null;
      } else if (!lens.current) {
        setState('starting');
        void start();
      }
    };
    void start();
    document.addEventListener('visibilitychange', wake);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', wake);
      lens.current?.close();
      lens.current = null;
      void awake?.release().catch(() => {});
    };
  }, []);

  const take = async (same: boolean) => {
    if (!lens.current || !video.current || state !== 'ready') return;
    const at = Date.now();
    setState('taking');
    setFlash((n) => n + 1);
    navigator.vibrate?.(40);
    try {
      const pictures = await lens.current.take();
      if (pictures.length > 0) onTake(pictures, at, same);
      setState('ready');
    } catch {
      setState('none');
    }
  };

  const failed = state === 'refused' || state === 'none' || state === 'coarse';
  const steps = STEPS.filter((step) => step <= zoom.most);
  const near = steps.filter((step) => step <= zoom.now + 0.05).at(-1);
  return (
    <dialog
      ref={dialog}
      className="finder"
      tabIndex={-1}
      aria-label="Camera"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <video ref={video} className="finder-view" style={zoom.cut > 1 ? { transform: `scale(${zoom.cut})` } : undefined} playsInline muted autoPlay hidden={failed} />
      {!failed && <div className="finder-view finder-pinch" onPointerDown={onFinger} onPointerMove={onFinger} onPointerUp={offFinger} onPointerCancel={offFinger} />}
      {flash > 0 && <div key={flash} className="finder-flash" />}
      <div className="finder-top">
        <p>{again ? `Again: ${again}` : 'One tap for each sign'}</p>
        <button type="button" className="round" onClick={onClose} aria-label="Close the camera">
          <CloseIcon />
        </button>
      </div>
      {failed && (
        <div className="finder-sorry">
          <p>{SORRY[state]}</p>
          <button type="button" className="big amber" onClick={onPhoneCamera}>
            <CameraIcon /> Open the camera app
          </button>
          {!again && (
            <button type="button" className="finder-side" onClick={onEarlier}>
              <PicturesIcon /> Upload pictures
            </button>
          )}
        </div>
      )}
      <div className="finder-low">
        <p className="finder-latest" role="status">
          {state === 'starting' ? 'Starting the camera…' : latest || (failed ? '' : zoom.own < 1.5 && zoom.now > 1.5 ? 'Far sign? Your camera app gets closer. Upload that picture after.' : 'For a passenger, or once you’re parked')}
        </p>
        {!failed && zoom.most > 1.4 && (
          <div className="finder-steps" role="group" aria-label="Zoom">
            {steps.map((step) => (
              <button key={step} type="button" className="finder-step" aria-pressed={step === near} aria-label={`Zoom ${step} times`} onClick={() => zoomTo(step)}>
                {step === near ? `${Number(zoom.now.toFixed(1))}×` : `${step}×`}
              </button>
            ))}
          </div>
        )}
        {!failed && (
          <div className="finder-row">
            <div>
              {count > 0 && !again ? (
                <button type="button" className="finder-side" onClick={() => void take(true)} disabled={state !== 'ready'}>
                  Same sign again
                </button>
              ) : (
                !again && (
                  <button type="button" className="finder-side" onClick={onEarlier}>
                    <PicturesIcon /> Upload pictures
                  </button>
                )
              )}
            </div>
            <button
              type="button"
              className="shutter"
              onClick={() => void take(again !== null)}
              disabled={state !== 'ready'}
              aria-label={again ? 'Take it again' : count > 0 ? 'Take the next sign' : 'Take the sign'}
            />
            <div>
              {count > 0 && (
                <button type="button" className="finder-side finder-done" onClick={onDone}>
                  <CheckIcon /> {count === 1 ? 'Check it' : `Check ${count}`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
