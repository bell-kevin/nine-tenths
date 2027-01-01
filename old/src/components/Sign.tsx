import { plainPrice, signText } from '../engine/prices.ts';

/** A price the way a station's sign shows it: big digits and a small raised nine. */
export function Sign({ tenths, tone = 'plain' }: { tenths: number; tone?: 'plain' | 'best' | 'faded' | 'unsure' }) {
  const [main, last] = signText(tenths);
  return (
    <span className={`sign sign-${tone}`} role="img" aria-label={plainPrice(tenths)}>
      <span className="sign-digits">{main}</span>
      {last && <span className="sign-nine">{last}</span>}
    </span>
  );
}

/** The dot between two facts on one line. The spaces are real ones, so they grow with the text when a phone enlarges it. */
export const Dot = () => <span className="dot"> · </span>;

/** The app's mark: nine tenths. */
export const Mark = () => <img className="mark" src="./icon.svg" alt="" width="64" height="64" />;
