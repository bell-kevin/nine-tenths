import { CameraIcon } from './Icons.tsx';

/** Shown once, before the first picture: what will happen, in the time it takes to glance at it. */
export function CameraSheet({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="post">
      <h2 className="photo-title">Snap the signs you pass, and share them all at the end</h2>
      <ul className="facts-list">
        <li>
          <strong>Not while driving.</strong> It’s for a passenger, or once you’re parked.
        </li>
        <li>
          <strong>One tap for each sign.</strong> It takes three quick pictures and keeps what they agree on.
        </li>
        <li>
          <strong>The pictures stay on your phone.</strong> They’re read right here and never uploaded.
        </li>
        <li>
          <strong>Your location</strong> picks each station. That stays on your phone too.
        </li>
        <li>
          <strong>First time:</strong> it gets a sign reader, about {Math.round(__READER_SIZE__ / 1e6)} MB.
        </li>
      </ul>
      <button type="button" className="big wide" onClick={onOpen}>
        <CameraIcon /> Open the camera
      </button>
    </div>
  );
}
