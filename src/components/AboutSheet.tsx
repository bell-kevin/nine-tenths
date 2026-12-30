import { useEffect, useState } from 'react';
import { loadSummary } from '../net/data.ts';
import { Dot, Mark } from './Sign.tsx';
import { ShareIcon } from './Icons.tsx';

export function AboutSheet({ relays, onShare }: { relays: { open: number; total: number }; onShare: () => void }) {
  const [stations, setStations] = useState<{ made: string; count: number } | null>(null);
  useEffect(() => {
    loadSummary().then(setStations, () => {});
  }, []);

  return (
    <div className="about">
      <Mark />
      <h2>Nine Tenths</h2>
      <p>
        Gas prices from the people who drive past them. It’s named for the little nine on every gas sign. Free and open source, with no sign-in, no ads and no tracking.
      </p>
      <button type="button" className="big second wide" onClick={onShare}>
        <ShareIcon /> Invite people near you
      </button>

      <h3>What gets shared</h3>
      <p>
        When you share a price, the station, the prices and the time go out in public. That’s all. There’s no name or account, and each station gets its own made-up key, so people reading them can’t tie them together.
      </p>
      <p>
        Your exact location stays on this phone. The map and the price relays do see which area you’re looking at and your internet address, the way every website does.
      </p>

      <h3>Prices from a picture</h3>
      <p>
        Tap once for each sign you pass, and check and share them all at the end, or once you’re home. Signs wait on your phone for 3 days. Pictures you took earlier work too, and each price goes out with the time of its picture. Your phone reads them right there in the browser: three quick pictures of each sign, keeping what they agree on. The pictures never leave it. You see the prices before anything is shared, and a digit it can’t make out is left for you. Leave it to a passenger, or do it once you’re parked.
      </p>

      <h3>Can someone post a fake price?</h3>
      <p>
        Yes, so every price shows its age and how many reports agree. A lone price that’s far from normal can’t be the cheapest until a second report backs it up. That stops slips and pranks, not someone determined. If a price is wrong, share the right one: the newest report counts.
      </p>
      <p>
        It’s the same with stations. One that you add or rename changes on your phone right away, and for everyone else once a second person agrees.
      </p>

      <h3>Where it all comes from</h3>
      <p>
        Prices travel through public Nostr relays run by volunteers ({relays.open} of {relays.total} answering now) and disappear after a week. A few come from elsewhere, and say so: read by a computer from public road cameras with a gas sign in view, or posted online by whoever runs the stations. Weekly averages are from the U.S. Energy Information Administration. Stations are from{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>
        {stations && `, ${stations.count.toLocaleString('en-US')} of them as of ${new Date(`${stations.made}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`}. The map is from OpenFreeMap.
      </p>
      <p>
        <a href="https://github.com/bell-kevin/nine-tenths" target="_blank" rel="noreferrer">
          See the code on GitHub
        </a>
        <Dot />
        <a href="./licenses.txt" target="_blank" rel="noreferrer">
          Licenses
        </a>
      </p>
    </div>
  );
}
