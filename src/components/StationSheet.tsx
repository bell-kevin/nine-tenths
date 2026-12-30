import { Fragment } from 'react';
import { milesText } from '../engine/geo.ts';
import { FUELS, FUEL_NAMES, againstAverage, ageText, centsFrom, plainPrice } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { sourceText } from '../engine/open.ts';
import { addressText, hoursText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { OLDER, pricesShown } from '../engine/trust.ts';
import type { Shown } from '../engine/trust.ts';
import { directionsTo, osmPage } from '../lib/directions.ts';
import type { Mine } from '../net/board.ts';
import { CameraIcon, CheckIcon, PicturesIcon, RouteIcon } from './Icons.tsx';
import { Dot, Sign } from './Sign.tsx';

interface Props {
  station: Station;
  distance: number;
  shown: Partial<Record<Fuel, Shown | null>>;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  mine: Mine | null;
  /** This phone's report has reached a relay, so others can see it. */
  isOut: boolean;
  now: number;
  onAdd: (fuel?: Fuel) => void;
  onCamera: () => void;
  /** A picture of this sign from the phone's gallery. */
  onSaved: () => void;
  onStillRight: (current: { prices: Prices; cash: Prices }) => void;
  onTakeBack: () => void;
}

export function StationSheet({ station, distance, shown, averages, mine, isOut, now, onAdd, onCamera, onSaved, onStillRight, onTakeBack }: Props) {
  const facts = [hoursText(station), station.diesel && 'Diesel', station.e85 && 'E85', station.members && 'Members only'].filter((fact) => typeof fact === 'string' && fact !== '') as string[];
  const prices = FUELS.flatMap((fuel) => (shown[fuel] ? [shown[fuel]] : []));
  const source = prices.find((p) => p.open)?.open;
  const newest = Math.max(0, ...prices.map((p) => p.at));
  const current = pricesShown(shown);
  // Worth asking once the newest price has had time to change, and only while it's recent enough to be likely.
  const canConfirm = Object.keys(current.prices).length > 0 && now - newest <= OLDER && !(mine && now - mine.at < 3600);

  return (
    <>
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>
          {milesText(distance)}
          {addressText(station) && <Dot />}
          {addressText(station)}
        </p>
        {facts.length > 0 && (
          <p className="facts">
            {facts.map((fact, i) => (
              <Fragment key={fact}>
                {i > 0 && <Dot />}
                {fact}
              </Fragment>
            ))}
          </p>
        )}
      </header>

      <ul className="fuels">
        {/* The ones with a price first, so the empty ones can be small. */}
        {[...FUELS].sort((a, b) => Number(!shown[a]) - Number(!shown[b])).map((fuel) => {
          const price = shown[fuel];
          const average = averages[fuel];
          return (
            <li key={fuel}>
              <button type="button" className={price ? 'fuel' : 'fuel fuel-none'} onClick={() => onAdd(fuel)} aria-label={price ? `${FUEL_NAMES[fuel]} ${plainPrice(price.tenths)}${price.cash === undefined ? '' : `, ${plainPrice(price.cash)} with cash`}: change the price` : `${FUEL_NAMES[fuel]}: add a price`}>
                <span className="fuel-name">{FUEL_NAMES[fuel]}</span>
                {price ? (
                  <>
                    <Sign tenths={price.tenths} tone={price.odd ? 'unsure' : now - price.at > OLDER ? 'faded' : 'plain'} />
                    {price.cash !== undefined && <span className="fuel-cash">{plainPrice(price.cash)} with cash</span>}
                    <span className="fuel-note">
                      {ageText(now - price.at)}
                      {price.open && <Dot />}
                      {price.open && sourceText(price.open)}
                      {price.reports > 1 && <Dot />}
                      {price.reports > 1 && `${price.reports} reports agree`}
                    </span>
                    {price.odd ? (
                      <span className="fuel-note over">Far from normal here. It needs a second report.</span>
                    ) : price.rival ? (
                      <span className="fuel-note over">{price.rival.open ? 'A traffic camera' : 'A newer report'} says {plainPrice(price.rival.tenths)}</span>
                    ) : (
                      average && (
                        <span className={`fuel-note ${centsFrom(price.tenths, average.tenths) <= -2 ? 'under' : ''}`}>
                          {againstAverage(price.tenths, average.tenths)}
                        </span>
                      )
                    )}
                  </>
                ) : (
                  <span className="fuel-empty">Add price</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {canConfirm && (
        <button type="button" className="big second" onClick={() => onStillRight(current)}>
          <CheckIcon /> Still right
        </button>
      )}
      <div className="pair">
        <button type="button" className="big" onClick={onCamera}>
          <CameraIcon /> Snap the sign
        </button>
        <button type="button" className="big second" onClick={onSaved}>
          <PicturesIcon /> Upload the sign
        </button>
        <button type="button" className="big second" onClick={() => onAdd()}>
          Type prices
        </button>
        <a className="big second" href={directionsTo(station)} target="_blank" rel="noreferrer">
          <RouteIcon /> Directions
        </a>
      </div>

      {source && (
        <p className="small">
          {source.kind === 'camera' ? 'A computer read this off a picture from a public road camera. It can be wrong. Camera: ' : 'Posted openly by: '}
          {source.link ? (
            <a href={source.link} target="_blank" rel="noreferrer">
              {source.name}
            </a>
          ) : (
            source.name
          )}
          .
        </p>
      )}
      {mine && (
        <p className="small">
          {isOut ? `You shared prices here ${ageText(now - mine.at)}.` : !mine.sure ? 'Your prices here never got out, so only this phone shows them.' : "Your prices here are still on their way, so nobody else sees them yet. Keep this page open and it keeps trying."}{' '}
          <button type="button" className="link" onClick={onTakeBack}>
            Take them back
          </button>
        </p>
      )}
      <p className="small">
        Closed, or in the wrong place?{' '}
        <a href={osmPage(station)} target="_blank" rel="noreferrer">
          Fix it on OpenStreetMap
        </a>
      </p>
    </>
  );
}
