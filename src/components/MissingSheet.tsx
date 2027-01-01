import { Suspense, lazy, useMemo, useState } from 'react';
import { NO_ROOM_MILES, cleanName, spelled } from '../engine/changes.ts';
import { miles, nearest } from '../engine/geo.ts';
import type { Me, Spot } from '../engine/geo.ts';
import type { Station } from '../engine/stations.ts';
import type { Row } from '../hooks/useRows.ts';
import { ErrorScreen } from './ErrorScreen.tsx';
import type { View } from './MapView.tsx';
import { NameEntry } from './NameEntry.tsx';

const MapView = lazy(() => import('./MapView.tsx'));
/** The map has to be this close for a pin to mean one station, in miles from its middle to a corner. */
const CLOSE = 0.7;
const REACH = 2;
/** The pin starts where the person is. Left there, the spot that goes out in public is theirs, so it asks first. */
const ON_ME_MILES = 0.02;
/** A location rougher than this, in miles, is no place to put a station. */
const SURE = 0.1;

interface Props {
  /** Where to start looking: where the person is, or the picture was taken, or the map was. */
  start: Spot;
  /** Where this phone is, when that's known. */
  me: Me | null;
  stations: Station[];
  known: string[];
  onAdd: (name: string, spot: Spot) => void;
  onOpen: (station: Station) => void;
  onRename: (station: Station) => void;
}

/** A station the map doesn't have: the person puts the pin on it and says what its sign says. */
export function MissingSheet({ start, me, stations, known, onAdd, onOpen, onRename }: Props) {
  const [text, setText] = useState('');
  const [view, setView] = useState<Pick<View, 'lat' | 'lng' | 'reach'> | null>(null);
  const [failed, setFailed] = useState(false);
  const target = useMemo(() => ({ ...start, zoom: 17 }), [start]);
  const rows = useMemo(() => nearest(stations, start, REACH, 0).map((station): Row => ({ station, distance: 0, shown: null, standing: 'none' })), [stations, start]);
  const here = me && me.accuracy <= SURE ? me : null;
  const spot = failed ? here : view;
  const taken = spot ? stations.find((s) => miles(s, spot) < NO_ROOM_MILES) : undefined;
  const far = !failed && view !== null && view.reach > CLOSE;
  const typed = cleanName(text);
  const name = typed && spelled(typed, known);
  const onMe = me !== null && spot !== null && miles(me, spot) < ON_ME_MILES;
  const ready = name !== null && spot !== null && !taken && !far;
  const noMap = <p className="hint">{here ? 'The map didn’t load, so the station goes where you are now.' : 'The map didn’t load. Try again once you have a signal.'}</p>;

  return (
    <form
      className="post"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && name && spot) onAdd(name, { lat: Number(spot.lat.toFixed(4)), lng: Number(spot.lng.toFixed(4)) });
      }}
    >
      <header className="station-head">
        <h2>Add a missing station</h2>
        <p>Move the map until the pin is on it.</p>
      </header>
      {failed ? (
        noMap
      ) : (
        <div className="which-map pin-map">
          <ErrorScreen fallback={noMap}>
            <Suspense fallback={<div className="map" />}>
              <MapView
                target={target}
                me={me}
                rows={rows}
                far={false}
                selected={null}
                onMove={setView}
                onPick={(id) => {
                  const station = stations.find((s) => s.id === id);
                  if (station) onOpen(station);
                }}
                onFail={() => setFailed(true)}
              />
            </Suspense>
          </ErrorScreen>
          <svg className="pin" viewBox="0 0 24 32" aria-hidden="true">
            <path d="M12 1.5C6 1.5 1.5 6 1.5 12c0 7.5 10.5 18.5 10.5 18.5S22.5 19.5 22.5 12C22.5 6 18 1.5 12 1.5Z" />
            <circle cx="12" cy="12" r="4" />
          </svg>
        </div>
      )}
      {taken ? (
        <p className="hint">
          {taken.name} is already here.{' '}
          <button type="button" className="link" onClick={() => onRename(taken)}>
            Wrong name?
          </button>{' '}
          Or move the pin.
        </p>
      ) : far ? (
        <p className="hint">Zoom in until you see the corner it’s on.</p>
      ) : (
        onMe && <p className="hint">The pin is right where you are now. If the station isn’t here, move the map.</p>
      )}
      <NameEntry value={text} known={known} onChange={setText} />
      <button type="submit" className="big wide" disabled={!ready}>
        {name ? `Add ${name}${onMe ? ' right here' : ''}` : 'Add it'}
      </button>
      <p className="small center">You see it right away, and everyone else once a second person agrees. Goes out in public: the name and the spot. Nothing about you.</p>
    </form>
  );
}
