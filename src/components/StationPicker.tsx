import { Suspense, lazy, useMemo, useState } from 'react';
import { miles, milesText } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import type { Place } from '../engine/search.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import type { Row } from '../hooks/useRows.ts';
import type { Snap, Trip } from '../reader/trip.ts';
import { ErrorScreen } from './ErrorScreen.tsx';
import type { View } from './MapView.tsx';
import { SearchBox } from './SearchBox.tsx';
import { Dot } from './Sign.tsx';

const MapView = lazy(() => import('./MapView.tsx'));
const FEW = 6;
const MORE = 12;
/** The map has to be this close before its stations are worth loading, in miles from its middle to a corner. */
const CLOSE = 12;
const MOVED = 1;

/** Which station a sign belongs to, when the picture alone can't say: from a list, by town, or on the map. */
export function StationPicker({ trip, sign, onPicked }: { trip: Trip; sign: Snap; onPicked: () => void }) {
  const [most, setMost] = useState(FEW);
  const [onMap, setOnMap] = useState(false);
  const { fix } = sign;
  const { choices } = trip.guess(sign);
  const pick = (station: Station) => {
    onPicked();
    trip.pick(sign.id, station);
  };

  return (
    <section className="which" aria-label="Which station is this?">
      <h2 className="photo-title">Which station is this?</h2>
      {!fix && (
        <>
          <p className="small">
            {sign.hidden
              ? 'Your phone took the place out of this picture before this page got it. Type the town, then pick the station.'
              : sign.earlier
                ? 'This picture doesn’t say where it was taken. Type the town, then pick the station.'
                : 'Your phone didn’t say exactly where this was, so pick the station here.'}
          </p>
          <SearchBox near={sign.near} here="" onPick={(p: Place) => void trip.lookNear(sign.id, p)} />
        </>
      )}
      {onMap ? (
        <PickerMap trip={trip} sign={sign} onPick={pick} />
      ) : (
        <>
          <ul className="choices">
            {choices.slice(0, most).map((s) => (
              <li key={s.id}>
                <button type="button" className="choice" onClick={() => pick(s)}>
                  <span className="row-name">{s.name}</span>
                  <span className="row-line">
                    {fix && milesText(miles(fix, s))}
                    {fix && addressText(s) && <Dot />}
                    {addressText(s)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {choices.length === 0 && <p className="hint">{fix || sign.near ? 'No station is on the map around here yet.' : 'Type a town to see its stations.'}</p>}
        </>
      )}
      <div className="again">
        {!onMap && choices.length > most && (
          <button type="button" className="quiet" onClick={() => setMost(most + MORE)}>
            Show more
          </button>
        )}
        {(fix ?? sign.near) && (
          <button type="button" className="quiet" onClick={() => setOnMap(!onMap)}>
            {onMap ? 'Pick from a list' : 'Pick on the map'}
          </button>
        )}
      </div>
      {fix && (
        <p className="small">
          Not listed?{' '}
          <a href={`https://www.openstreetmap.org/note/new#map=19/${fix.lat.toFixed(4)}/${fix.lng.toFixed(4)}`} target="_blank" rel="noreferrer">
            Tell OpenStreetMap
          </a>{' '}
          and it’ll show up here later.
        </p>
      )}
    </section>
  );
}

function PickerMap({ trip, sign, onPick }: { trip: Trip; sign: Snap; onPick: (station: Station) => void }) {
  const spot = sign.fix ?? sign.near;
  // A town that was typed moves the map; moving the map by hand doesn't move it again.
  const [byHand, setByHand] = useState<Spot | null>(null);
  const [start, setStart] = useState(spot);
  if (spot && start !== spot && byHand !== spot) setStart(spot);
  const target = useMemo(() => ({ lat: start?.lat ?? 0, lng: start?.lng ?? 0, zoom: sign.fix ? 15 : 13 }), [start, sign.fix]);
  const stations = sign.around ?? [];
  const rows = stations.map((station): Row => ({ station, distance: 0, shown: null, standing: 'none' }));
  const move = (view: View) => {
    if (sign.fix || !spot || view.reach > CLOSE || miles(view, spot) < MOVED) return;
    const next = { lat: view.lat, lng: view.lng };
    setByHand(next);
    void trip.lookNear(sign.id, next);
  };
  return (
    <div className="which-map">
      <ErrorScreen fallback={<p className="hint">The map didn’t load. Pick from the list instead.</p>}>
        <Suspense fallback={<div className="map" />}>
          <MapView
            target={target}
            me={null}
            rows={rows}
            far={false}
            selected={null}
            onMove={move}
            onPick={(id) => {
              const station = stations.find((s) => s.id === id);
              if (station) onPick(station);
            }}
            onFail={() => {}}
          />
        </Suspense>
      </ErrorScreen>
      <p className="small center">Tap the station’s dot.</p>
    </div>
  );
}
