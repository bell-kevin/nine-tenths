import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { milesText } from '../engine/geo.ts';
import type { From } from '../engine/geo.ts';
import { sourceText } from '../engine/open.ts';
import { entryFor } from '../engine/entry.ts';
import { nitroText } from '../engine/nitro.ts';
import { DEAL_TEXT, FREE, FUEL_NAMES, ageText, plainPrice } from '../engine/prices.ts';
import { addressText, streetText, townText } from '../engine/stations.ts';
import { dayText } from '../engine/averages.ts';
import type { LocalAverage } from '../engine/averages.ts';
import type { Shown, Standing } from '../engine/trust.ts';
import { isBest, together } from '../hooks/useRows.ts';
import type { Row } from '../hooks/useRows.ts';
import { ArrowIcon, PlusIcon } from './Icons.tsx';
import { Dot, Sign } from './Sign.tsx';

const HEADINGS: Record<Standing, string> = {
  today: 'Last 24 hours',
  older: 'A few days old',
  unsure: 'Not sure about these',
  none: 'No price yet',
};
const PAGE = 30;


/** What else there is to know about a price, in a few words each. */
const notesOn = (price: Shown): string[] =>
  [
    price.cash !== undefined && `${plainPrice(price.cash)} ${DEAL_TEXT.cash}`,
    price.open && sourceText(price.open),
    price.reports > 1 && `${price.reports} reports agree`,
    price.odd && 'needs a second report',
    price.rival && `a ${price.rival.open ? 'traffic camera' : 'newer report'} says ${plainPrice(price.rival.tenths)}`,
  ].filter((note) => typeof note === 'string');

interface Props {
  rows: Row[];
  now: number;
  average: LocalAverage | null;
  /** The map shows more than one town, so the list has only stations with a price. */
  far: boolean;
  from: From;
  /** The phone is looking for where it is. */
  locating: boolean;
  /** Asks where the person is, and leaves the map alone. */
  onMeasure: () => void;
  onPick: (row: Row) => void;
  onAdd: (row: Row) => void;
  /** A station isn't in the list. */
  onMissing: () => void;
  /** Questions about stations around here, after the last one. */
  children?: ReactNode;
}

export function StationList({ rows, now, average, far, from, locating, onMeasure, onPick, onAdd, onMissing, children }: Props) {
  const [most, setMost] = useState(PAGE);
  const [opened, setOpened] = useState<string[]>([]);
  const groups = useMemo(() => together(rows), [rows]);
  const shown = groups.slice(0, most);
  const priced = rows.filter((r) => r.shown).length;
  const one = (row: Row) => <StationRow key={row.station.id} row={row} far={far} here={from.exact} best={isBest(row, rows)} now={now} onPick={onPick} onAdd={onAdd} />;
  return (
    <>
      {from.is !== 'me' && (
        <p className="list-from">
          Miles are from the middle of the map{from.is === 'away' && ', because you’re far from here'}.{' '}
          {from.is === 'map' && (
            <button type="button" className="link" disabled={locating} onClick={onMeasure}>
              {locating ? 'Finding you…' : 'Measure from me'}
            </button>
          )}
        </p>
      )}
      <ul className="list">
        {shown.map((group, i) => {
          const [row] = group;
          const first = i === 0 || shown[i - 1][0].standing !== row.standing;
          const isOpen = opened.includes(row.station.id);
          return (
            <Fragment key={row.station.id}>
              {first && (
                <li className="list-top">
                  {/* Seen from far off, every station here has a price for something. */}
                  <h2 className="list-heading">{far && row.standing === 'none' ? 'Other prices' : HEADINGS[row.standing]}</h2>
                  {i === 0 && far && priced > 0 && <p>{priced === 1 ? '1 price' : `${priced} prices`} on this map</p>}
                  {i === 0 && average && (
                    <p className="average">
                      Average {average.day && `on ${average.day} `}
                      <strong>{plainPrice(average.tenths)}</strong>
                      {!average.day && average.change !== null && average.change !== 0 && (
                        <span className={average.change < 0 ? 'under' : 'over'}>
                          {' '}
                          {average.change < 0 ? 'down' : 'up'} {Math.abs(average.change)}¢
                        </span>
                      )}
                    </p>
                  )}
                </li>
              )}
              {group.length === 1 ? (
                one(row)
              ) : (
                <>
                  <GroupRow group={group} best={isBest(row, rows)} now={now} open={isOpen} onToggle={() => setOpened(isOpen ? opened.filter((id) => id !== row.station.id) : [...opened, row.station.id])} />
                  {isOpen && group.map(one)}
                </>
              )}
            </Fragment>
          );
        })}
      </ul>
      {groups.length > most && (
        <button type="button" className="quiet wide" onClick={() => setMost(most + PAGE)}>
          Show more stations
        </button>
      )}
      {far && <p className="list-end">Zoom in to see the stations that don't have a price yet.</p>}
      {!far && children}
      <p className="small list-end">
        {!far && (
          <>
            A station missing?{' '}
            <button type="button" className="link" onClick={onMissing}>
              Add it
            </button>
            .{' '}
          </>
        )}
        {average && `The average is for the ${average.area} area on ${dayText(average.week)}, from the U.S. Energy Information Administration. ${average.day ? 'It’s the newest we have.' : '"Up" and "down" are since the week before.'}`}
      </p>
    </>
  );
}

function RowPrice({ price, standing, best, now }: { price: Shown; standing: Standing; best: boolean; now: number }) {
  return (
    <>
      <Sign tenths={price.tenths} tone={standing === 'unsure' ? 'unsure' : standing === 'older' ? 'faded' : best ? 'best' : 'plain'} />
      <span className="row-age">{ageText(now - price.at)}</span>
    </>
  );
}

function StationRow({ row, far, here, best, now, onPick, onAdd }: { row: Row; far: boolean; here: boolean; best: boolean; now: number; onPick: (row: Row) => void; onAdd: (row: Row) => void }) {
  const { station, shown: price, standing, other, nitro, free, sells } = row;
  const place = far ? townText(station) : streetText(station);
  const entry = entryFor(station);
  const notes = [
    ...(nitro ? [nitroText(nitro, price, now)] : []),
    ...(sells ? ['Sells ethanol-free gas'] : []),
    ...(free && other?.fuel !== FREE ? [`${plainPrice(free.tenths)} ethanol-free`] : []),
    ...(price ? notesOn(price) : other ? [`${FUEL_NAMES[other.fuel]} ${plainPrice(other.shown.tenths)}`, ageText(now - other.shown.at)] : []),
  ];
  return (
    <li className="row">
      <div className="row-price">
        {price ? (
          <RowPrice price={price} standing={standing} best={best} now={now} />
        ) : (
          <button type="button" className="add" onClick={() => onAdd(row)} aria-label={`Add a price at ${station.name}, ${addressText(station)}`}>
            <PlusIcon /> Add
          </button>
        )}
      </div>
      <button type="button" className="row-main" onClick={() => onPick(row)}>
        <span className="row-name">{station.name}</span>
        <span className="row-line">
          {milesText(row.distance, here)}
          {place && (
            <>
              <Dot />
              {place}
            </>
          )}
        </span>
        {entry && <span className="row-need">{entry.short}</span>}
        {notes.length > 0 && (
          <span className="row-note">
            {notes.map((note, n) => (
              <Fragment key={note}>
                {n > 0 && <Dot />}
                {note}
              </Fragment>
            ))}
          </span>
        )}
      </button>
    </li>
  );
}

/** Several stations whose owner sets one price: one line, which opens to show each of them. */
function GroupRow({ group, best, now, open, onToggle }: { group: Row[]; best: boolean; now: number; open: boolean; onToggle: () => void }) {
  const [{ station, shown: price, standing }] = group;
  if (!price) return null;
  return (
    <li className="row row-group">
      <div className="row-price">
        <RowPrice price={price} standing={standing} best={best} now={now} />
      </div>
      <button type="button" className="row-main" aria-expanded={open} onClick={onToggle}>
        <span className="row-name">
          {station.name}, {group.length} stops
        </span>
        <span className="row-line">
          Nearest {milesText(Math.min(...group.map((r) => r.distance)))}
        </span>
        <span className="row-note">
          One price at all of them
        </span>
        <ArrowIcon />
      </button>
    </li>
  );
}
