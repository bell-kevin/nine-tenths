import { useState } from 'react';
import { cleanName, nameKey, spelled } from '../engine/changes.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { NameEntry } from './NameEntry.tsx';

/** A station whose sign says something else than the map does. */
export function NameSheet({ station, known, onSave }: { station: Station; known: string[]; onSave: (name: string) => void }) {
  const [text, setText] = useState('');
  const typed = cleanName(text);
  const name = typed && spelled(typed, known);
  const same = name !== null && nameKey(name) === nameKey(station.name);
  return (
    <form
      className="post"
      onSubmit={(e) => {
        e.preventDefault();
        if (name && !same) onSave(name);
      }}
    >
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>{addressText(station)}</p>
      </header>
      <NameEntry value={text} known={known.filter((n) => nameKey(n) !== nameKey(station.name))} onChange={setText} />
      <button type="submit" className="big wide" disabled={!name || same}>
        {same ? 'That’s its name already' : name ? `Save ${name}` : 'Save'}
      </button>
      <p className="small center">You see it right away, and everyone else once a second person says the same. Goes out in public: this station and its name. Nothing about you.</p>
    </form>
  );
}
