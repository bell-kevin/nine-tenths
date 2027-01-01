import { Fragment } from 'react';
import type { From } from '../engine/geo.ts';
import { nitroText } from '../engine/nitro.ts';
import type { NitroPrice } from '../engine/nitro.ts';
import { COMMON, DEAL_TEXT, FREE, FUELS, FUEL_NAMES, againstAverage, ageText, centsFrom, plainPrice } from '../engine/prices.ts';
import type { Fuel, SignPrices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { sourceText } from '../engine/open.ts';
import { isAdded, nameKey } from '../engine/changes.ts';
import { entryFor } from '../engine/entry.ts';
import { addressText, hoursText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { OLDER, pricesShown } from '../engine/trust.ts';
import type { Shown } from '../engine/trust.ts';
import { directionsTo, osmPage } from '../lib/directions.ts';
import { CameraIcon, CheckIcon, PicturesIcon, RouteIcon } from './Icons.tsx';
import { Away } from './Away.tsx';
import { Dot, Sign } from './Sign.tsx';

interface Props {
  station: Station;
  distance: number;
  from: From;
  shown: Partial<Record<Fuel, Shown | null>>;
  /** What the fuels are with Nitro, at a Maverik. */
  nitro: Partial<Record<Fuel, NitroPrice>>;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  /** What this phone shared here: when, whether it goes out by itself, and whether it has reached a relay, so others can see it. */
  mine: { at: number; sure: boolean; isOut: boolean } | null;
  now: number;
  onAdd: (fuel?: Fuel) => void;
  onCamera: () => void;
  /** A picture of this sign from the phone's gallery. */
  onSaved: () => void;
  /** One other person says it has this name now, and it takes a second one. "known" is false for a name no other station has. */
  ask: { name: string; known: boolean } | null;
  /** What this phone says about the station's name, or that it's there: whether others go by it too, and whether it got out. */
  word: { agreed: boolean; isOut: boolean } | null;
  onRename: () => void;
  onAgree: (yes: boolean) => void;
  onUnsay: () => void;
  onStillRight: (current: SignPrices) => void;
  onTakeBack: () => void;
}

export function StationSheet({ station, distance, from, shown, nitro, averages, mine, now, onAdd, onCamera, onSaved, ask, word, onRename, onAgree, onUnsay, onStillRight, onTakeBack }: Props) {
  const facts = [hoursText(station), station.diesel && 'Diesel', station.e85 && 'E85', station.ethanolfree && 'Ethanol-free gas'].filter((fact) => typeof fact === 'string' && fact !== '') as string[];
  const entry = entryFor(station);
  const hasFree = station.ethanolfree || Boolean(shown[FREE] ?? nitro[FREE]);
  const prices = FUELS.flatMap((fuel) => (shown[fuel] ? [shown[fuel]] : []));
  const source = prices.find((p) => p.open)?.open;
  const newest = Math.max(0, ...[...prices, ...Object.values(nitro)].map((p) => p.at));
  const current = pricesShown(shown, nitro);
  // Worth asking once the newest price has had time to change, and only while it's recent enough to be likely.
  const canConfirm = Object.keys({ ...current.prices, ...current.nitro }).length > 0 && now - newest <= OLDER && !(mine && now - mine.at < 3600);

  return (
    <>
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>
          <Away distance={distance} from={from} />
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
        {entry && <p className="need">{entry.whole}</p>}
      </header>
      {ask && (
        <section className="hint forgotten" aria-label="What does the sign say?">
          <p>
            {ask.known ? (
              <>
                Someone says the sign says <strong>{ask.name}</strong> now. Does it?
              </>
            ) : (
              'Someone says this station has another name now. What does the sign say?'
            )}
          </p>
          <div className="forgotten-choice">
            <button type="button" className="big second" onClick={() => (ask.known ? onAgree(true) : onRename())}>
              {ask.known ? 'Yes' : 'Type it'}
            </button>
            <button type="button" className="big second" onClick={() => onAgree(false)}>
              {ask.known ? 'No' : `Still ${station.name}`}
            </button>
          </div>
        </section>
      )}

      <ul className="fuels">
        {/* The ones with a price first, so the empty ones can be small. */}
        {[...(hasFree ? FUELS : COMMON)].sort((a, b) => Number(!shown[a] && !nitro[a]) - Number(!shown[b] && !nitro[b])).map((fuel) => {
          const price = shown[fuel] ?? null;
          const less = nitro[fuel];
          const average = averages[fuel];
          const deal = less ? nitroText(less, price, now) : price?.cash !== undefined ? `${plainPrice(price.cash)} ${DEAL_TEXT.cash}` : '';
          return (
            <li key={fuel}>
              <button type="button" className={price || less ? 'fuel' : 'fuel fuel-none'} onClick={() => onAdd(fuel)} aria-label={`${[`${FUEL_NAMES[fuel]}${price ? ` ${plainPrice(price.tenths)}` : ''}`, deal].filter(Boolean).join(', ')}: ${price ? 'change the' : 'add a'} price`}>
                <span className="fuel-name">{FUEL_NAMES[fuel]}</span>
                {price ? (
                  <>
                    <Sign tenths={price.tenths} tone={price.odd ? 'unsure' : now - price.at > OLDER ? 'faded' : 'plain'} />
                    {deal && <span className="fuel-cash">{deal}</span>}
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
                        <span className={`fuel-note ${centsFrom(price.tenths, average.tenths) <= -2 && !average.day ? 'under' : ''}`}>
                          {againstAverage(price.tenths, average.tenths, average.day)}
                        </span>
                      )
                    )}
                  </>
                ) : (
                  <>
                    {deal && <span className="fuel-cash">{deal}</span>}
                    <span className="fuel-empty">{deal ? 'Add the normal price' : 'Add price'}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!hasFree && (
        <button type="button" className="link small" onClick={() => onAdd(FREE)}>
          Add an ethanol-free price
        </button>
      )}
      {Object.keys(nitro).length > 0 && <p className="small">Nitro is Maverik’s own card, which pays from your checking account. Without it you pay the normal price.</p>}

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
          {mine.isOut ? `You shared prices here ${ageText(now - mine.at)}.` : !mine.sure ? 'Your prices here never got out, so only this phone shows them.' : "Your prices here are still on their way, so nobody else sees them yet. Keep this page open and it keeps trying."}{' '}
          <button type="button" className="link" onClick={onTakeBack}>
            Take them back
          </button>
        </p>
      )}
      {station.by && (
        <p className="small">
          {station.was ? `The map calls it ${station.was}. ` : ''}
          {station.by === 'people' ? (station.was ? 'People here say its sign says something else now.' : 'People here added this station.') : station.was ? 'You gave it its new name.' : 'You added this station.'}{' '}
          {word && (word.agreed ? 'Others say so too, so everyone sees it.' : word.isOut ? 'Others see it once a second person agrees.' : 'That’s still on its way to the others. Keep this page open and it keeps trying.')}{' '}
          {word ? (
            <button type="button" className="link" onClick={onUnsay}>
              {station.was ? 'Undo it' : 'Take it off'}
            </button>
          ) : (
            !station.was && (
              <button type="button" className="link" onClick={() => onAgree(false)}>
                Not there?
              </button>
            )
          )}
        </p>
      )}
      <p className="small">
        <button type="button" className="link" onClick={onRename}>
          {nameKey(station.name) === 'gasstation' ? 'Add its name' : 'Wrong name?'}
        </button>
        {!isAdded(station.id) && (
          <>
            {' '}
            <Dot /> Closed, or in the wrong place?{' '}
            <a href={osmPage(station)} target="_blank" rel="noreferrer">
              Fix it on OpenStreetMap
            </a>
          </>
        )}
      </p>
    </>
  );
}
