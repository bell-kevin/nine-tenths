import { Fragment, useState } from 'react';
import { milesText } from '../engine/geo.ts';
import { sourceText } from '../engine/open.ts';
import { ageText, plainPrice } from '../engine/prices.ts';
import { addressText } from '../engine/stations.ts';
import type { Standing } from '../engine/trust.ts';
import type { Row } from '../hooks/useRows.ts';
import { PlusIcon } from './Icons.tsx';
import { Dot, Sign } from './Sign.tsx';

const HEADINGS: Record<Standing, string> = {
  today: 'Last 24 hours',
  older: 'A few days old',
  unsure: 'Not sure about these',
  none: 'No price yet',
};
const PAGE = 30;

interface Props {
  rows: Row[];
  now: number;
  onPick: (row: Row) => void;
  onAdd: (row: Row) => void;
}

export function StationList({ rows, now, onPick, onAdd }: Props) {
  const [most, setMost] = useState(PAGE);
  const shown = rows.slice(0, most);
  return (
    <>
      <ul className="list">
        {shown.map((row, i) => {
          const { station, shown: price, standing } = row;
          const first = i === 0 || shown[i - 1].standing !== standing;
          return (
            <li key={station.id}>
              {first && <h2 className="list-heading">{HEADINGS[standing]}</h2>}
              <div className="row">
                {price ? (
                  <Sign tenths={price.tenths} tone={standing === 'unsure' ? 'unsure' : standing === 'older' ? 'faded' : i === 0 ? 'best' : 'plain'} />
                ) : (
                  <button type="button" className="add" onClick={() => onAdd(row)} aria-label={`Add a price at ${station.name}, ${addressText(station)}`}>
                    <PlusIcon /> Add
                  </button>
                )}
                <button type="button" className="row-main" onClick={() => onPick(row)}>
                  <span className="row-name">{station.name}</span>
                  <span className="row-line">
                    {milesText(row.distance)}
                    {addressText(station) && (
                      <>
                        <Dot />
                        {addressText(station)}
                      </>
                    )}
                  </span>
                  {price && (
                    <span className="row-line row-age">
                      {ageText(now - price.at)}
                      {[
                        price.open && sourceText(price.open),
                        price.reports > 1 && `${price.reports} reports agree`,
                        price.odd && 'needs a second report',
                        price.rival && `a ${price.rival.open ? 'traffic camera' : 'newer report'} says ${plainPrice(price.rival.tenths)}`,
                      ]
                        .filter((note) => typeof note === 'string')
                        .map((note) => (
                          <Fragment key={note}>
                            <Dot />
                            {note}
                          </Fragment>
                        ))}
                    </span>
                  )}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > most && (
        <button type="button" className="quiet wide" onClick={() => setMost(most + PAGE)}>
          Show more stations
        </button>
      )}
      <p className="small list-end">
        A station missing?{' '}
        <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
          Add it on OpenStreetMap
        </a>{' '}
        and it shows up here the next month.
      </p>
    </>
  );
}
