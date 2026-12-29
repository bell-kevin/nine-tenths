import { useEffect, useMemo, useRef, useState } from 'react';
import { averageFor } from '../engine/averages.ts';
import type { Averages, LocalAverage } from '../engine/averages.ts';
import { miles, milesText } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { FUELS } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { Place } from '../engine/search.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import type { Typed } from '../engine/typing.ts';
import { whichStation } from '../engine/where.ts';
import type { Fix } from '../lib/fixes.ts';
import { signArea } from '../reader/area.ts';
import { ReaderError, readText } from '../reader/client.ts';
import type { PictureText } from '../reader/client.ts';
import { readSign } from '../reader/signs.ts';
import type { SignReading } from '../reader/signs.ts';
import { CameraIcon } from './Icons.tsx';
import { PriceEntry } from './PriceEntry.tsx';
import { SearchBox } from './SearchBox.tsx';
import { Dot } from './Sign.tsx';

type Result = { text: PictureText } | { failed: ReaderError['why'] };

interface Props {
  file: Blob;
  /** Set when the picture was taken from a station's own page. */
  known: Station | null;
  /** undefined while the phone is still working it out, null when it can't or won't say. */
  fix: Fix | null | undefined;
  stations: Station[];
  stationsLoading: boolean;
  /** Where the map is, to pick from when there's no location. */
  middle: Spot | null;
  averages: Averages | null;
  onPlace: (place: Place) => void;
  onAgain: () => void;
  onPost: (station: Station, prices: Prices) => void;
}

const FAILED: Record<ReaderError['why'], string> = {
  loading: 'The sign reader didn’t load. Check your signal and take another picture, or type the prices.',
  picture: 'That picture won’t open here. Take another one, or type the prices.',
  reading: 'This phone couldn’t read the picture. You can type the prices instead.',
};

export function PhotoSheet({ file, known, fix, stations, stationsLoading, middle, averages, onPlace, onAgain, onPost }: Props) {
  const [result, setResult] = useState<Result | null>(null);
  const [part, setPart] = useState(0);
  const [picked, setPicked] = useState<Station | null>(known);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    let stale = false;
    readText(file, (p) => !stale && setPart(p)).then(
      (text) => !stale && setResult({ text }),
      (error: unknown) => !stale && setResult({ failed: error instanceof ReaderError ? error.why : 'reading' }),
    );
    return () => {
      stale = true;
    };
  }, [file]);

  // Once the phone knows where it is, the area's averages help tell a price from any other number.
  const settled = known !== null || fix === null || (fix !== undefined && !stationsLoading);
  const near = useMemo(() => {
    const spot = fix ?? middle;
    return known ?? (spot ? ([...stations].sort((a, b) => miles(spot, a) - miles(spot, b))[0] ?? null) : null);
  }, [known, fix, middle, stations]);
  const averagesHere = (s: Station | null) => Object.fromEntries(FUELS.map((f) => [f, s ? averageFor(averages, f, s, s.state) : null])) as Record<Fuel, LocalAverage | null>;
  const text = result && 'text' in result ? result.text : null;
  const reading = useMemo(() => {
    if (!text || !settled) return null;
    return readSign(text.lines, near ? Object.fromEntries(FUELS.map((f) => [f, averageFor(averages, f, near, near.state)?.tenths ?? null])) : {});
  }, [text, settled, near, averages]);
  const guess = useMemo(() => {
    if (known) return { station: known, choices: [] };
    if (fix) return whichStation(stations, fix, fix.accuracy, reading?.words ?? []);
    // No location: offer what's on the map and let the person say.
    return middle ? { station: null, choices: whichStation(stations, middle, 0, reading?.words ?? []).choices } : { station: null, choices: [] };
  }, [known, fix, middle, stations, reading]);
  const station = picked ?? (choosing ? null : guess.station);

  if (!result || !settled) {
    return (
      <div className="post">
        <h2 className="photo-title">Reading the sign…</h2>
        <Picture file={file} text={null} reading={null} />
        <p className="center" role="status">
          {part > 0 && part < 1 ? `Getting the sign reader, just this once: ${Math.round(part * 100)}%` : result ? 'Finding the station…' : 'The picture stays on your phone.'}
        </p>
      </div>
    );
  }

  const given: Partial<Typed> = Object.fromEntries((reading?.prices ?? []).map((p) => [p.fuel, p.digits]));
  const found = Object.keys(given).length > 0;
  const help = !reading
    ? FAILED[(result as { failed: ReaderError['why'] }).failed]
    : !found
      ? 'No prices could be read from that one. Try again a little closer, or type them here.'
      : reading.guessedFuels
        ? 'The fuel names were hard to read. Is each price under the right one?'
        : reading.cashToo
          ? 'This sign has cash and card prices. These are the card ones.'
          : 'Same as the sign? Tap a price to change it.';

  return (
    <div className="post">
      {station ? (
        <header className="station-head">
          <h2>{station.name}</h2>
          <p>
            {fix && milesText(miles(fix, station))}
            {fix && addressText(station) && <Dot />}
            {addressText(station)}{' '}
            {!known && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setPicked(null);
                  setChoosing(true);
                }}
              >
                Another station?
              </button>
            )}
          </p>
        </header>
      ) : (
        <section className="which" aria-label="Which station is this?">
          <h2 className="photo-title">Which station is this?</h2>
          {!fix && (
            <>
              <p className="small">Your phone didn’t share its location, so pick the station here.</p>
              <SearchBox near={middle} here="" onPick={onPlace} />
            </>
          )}
          <ul className="choices">
            {guess.choices.map((s) => (
              <li key={s.id}>
                <button type="button" className="choice" onClick={() => setPicked(s)}>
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
          {guess.choices.length === 0 && fix && <p className="hint">No station is on the map around here yet.</p>}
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
      )}

      <Picture file={file} text={text} reading={reading} />
      <PriceEntry
        given={found ? given : undefined}
        start="regular"
        averages={averagesHere(station ?? near)}
        farAway={false}
        help={help}
        caution={reading?.guessedFuels}
        blocked={station ? undefined : 'Pick the station first'}
        onPost={(prices) => station && onPost(station, prices)}
      />
      <button type="button" className="quiet" onClick={onAgain}>
        <CameraIcon /> Take another picture
      </button>
    </div>
  );
}

/** The part of the picture with the prices in it, so the person can compare at a glance. */
function Picture({ file, text, reading }: { file: Blob; text: PictureText | null; reading: SignReading | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stale = false;
    void createImageBitmap(file).then(
      (image) => {
        const target = canvas.current;
        const pen = target?.getContext('2d');
        if (stale || !target || !pen) return image.close();
        const scale = text ? image.width / text.width : 1;
        const area =
          text && reading && reading.prices.length > 0
            ? signArea(
                reading.boxes,
                text.width,
                text.height,
              )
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
  return <canvas ref={canvas} className={small ? 'picture picture-small' : 'picture'} role="img" aria-label={reading ? 'The prices in your picture' : 'Your picture'} width="4" height="2" />;
}
