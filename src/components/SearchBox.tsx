import { useEffect, useId, useRef, useState } from 'react';
import { findPlaces, readQuery } from '../engine/search.ts';
import type { Place } from '../engine/search.ts';
import type { Spot } from '../engine/geo.ts';
import { loadPlaces } from '../net/data.ts';
import { SearchIcon } from './Icons.tsx';

interface Props {
  near: Spot | null;
  /** Where the map is now, shown while the box is empty. */
  here: string;
  onPick: (place: Place) => void;
}

type Found = { text: string; places: Place[]; failed: boolean };

export function SearchBox({ near, here, onPick }: Props) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const query = readQuery(text);

  useEffect(() => {
    const wanted = readQuery(text);
    if (!wanted) return;
    let stale = false;
    loadPlaces(wanted.file).then(
      (rows) => {
        if (stale) return;
        setFound({ text, places: findPlaces(wanted, rows, near), failed: false });
        setActive(0);
      },
      () => {
        if (!stale) setFound({ text, places: [], failed: true });
      },
    );
    return () => {
      stale = true;
    };
  }, [text, near]);

  const places = query && found ? found.places : [];
  const settled = query !== null && found?.text === text;

  const pick = (place: Place) => {
    setText('');
    setFound(null);
    input.current?.blur();
    onPick(place);
  };

  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (places[active]) pick(places[active]);
      }}
    >
      <label className="search-box">
        <SearchIcon />
        <input
          ref={input}
          type="text"
          value={text}
          placeholder={here || 'Town or ZIP code'}
          aria-label="Town or ZIP code"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          role="combobox"
          aria-expanded={places.length > 0}
          aria-controls={listId}
          aria-activedescendant={places.length > 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (places.length > 0) setActive((active + (e.key === 'ArrowDown' ? 1 : places.length - 1)) % places.length);
            } else if (e.key === 'Escape') setText('');
          }}
        />
      </label>
      {(places.length > 0 || settled) && (
        <div className="results">
          <ul id={listId} role="listbox" aria-label="Matching places">
            {places.map((p, i) => (
              <li key={p.label} id={`${listId}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(p)}>
                {p.label}
              </li>
            ))}
          </ul>
          {settled && places.length === 0 && (
            <p>{found.failed ? "The list of towns didn't load. Check your signal and try again." : 'No town or ZIP code like that.'}</p>
          )}
        </div>
      )}
    </form>
  );
}
