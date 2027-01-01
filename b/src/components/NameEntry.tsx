import { cleanName, nameKey, namesLike } from '../engine/changes.ts';

/** The name on a sign: typed, or tapped from the names that fit. */
export function NameEntry({ value, known, onChange }: { value: string; known: string[]; onChange: (name: string) => void }) {
  const offers = namesLike(value, known).filter((n) => nameKey(n) !== nameKey(value));
  return (
    <div className="name">
      <label>
        <strong>What does its sign say?</strong>
        <input type="text" value={value} maxLength={40} placeholder="Name on the sign" autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="words" enterKeyHint="done" onChange={(e) => onChange(e.target.value)} />
      </label>
      {value.trim().length > 1 && cleanName(value) === null && <p className="small over">Just the name, in letters and numbers.</p>}
      {offers.length > 0 && (
        <div className="when-choices" role="group" aria-label="Names to pick from">
          {offers.map((n) => (
            <button key={n} type="button" className="when-choice" onClick={() => onChange(n)}>
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
