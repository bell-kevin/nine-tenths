import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { averageFor } from './engine/averages.ts';
import type { Averages, LocalAverage } from './engine/averages.ts';
import { cellsNear, geohash, miles, nearest, tilesNear } from './engine/geo.ts';
import type { Spot } from './engine/geo.ts';
import { FUELS, plainPrice } from './engine/prices.ts';
import type { Fuel, Prices } from './engine/prices.ts';
import type { Place } from './engine/search.ts';
import type { Station } from './engine/stations.ts';
import type { Shown } from './engine/trust.ts';
import type { OpenPrices } from './engine/open.ts';
import { useRows } from './hooks/useRows.ts';
import type { Row } from './hooks/useRows.ts';
import { Fixes } from './lib/fixes.ts';
import type { Fix } from './lib/fixes.ts';
import { read, write } from './lib/storage.ts';
import { Board } from './net/board.ts';
import { loadAverages, loadStations } from './net/data.ts';
import { loadOpenPrices } from './net/open.ts';
import { warmUp } from './reader/client.ts';
import { AboutSheet } from './components/AboutSheet.tsx';
import { FuelTabs } from './components/FuelTabs.tsx';
import { CameraIcon, InfoIcon, LocateIcon } from './components/Icons.tsx';
import { CameraSheet } from './components/CameraSheet.tsx';
import { PhotoSheet } from './components/PhotoSheet.tsx';
import { PostSheet } from './components/PostSheet.tsx';
import { SearchBox } from './components/SearchBox.tsx';
import { Sheet } from './components/Sheet.tsx';
import { Mark } from './components/Sign.tsx';
import { StationList } from './components/StationList.tsx';
import { StationSheet } from './components/StationSheet.tsx';
import type { View } from './components/MapView.tsx';
import relayUrls from './relays.json';

const MapView = lazy(() => import('./components/MapView.tsx'));

/** The list always looks at least this far, so a zoomed-in map still offers a choice. */
const LEAST_REACH = 6;
const MOST_REACH = 25;
/** In open country, look this much farther for a few stations to pick from. */
const FEW = 4;
const COUNTRY_REACH = 80;
const FAR_FROM_STATION = 2;
/** How often to look for new prices from road cameras. */
const OPEN_EVERY_MS = 10 * 60 * 1000;

type Panel =
  | { kind: 'station'; id: string }
  | { kind: 'post'; id: string; fuel: Fuel }
  | { kind: 'about' }
  /** The first time only: what the camera button does. "id" is set when it came from a station's own page. */
  | { kind: 'camera'; id: string | null }
  | { kind: 'photo'; id: string | null; file: File; count: number }
  | null;
interface Notice {
  text: string;
  undo?: () => void;
}
interface Target extends Spot {
  zoom: number;
}

// The browser tests build with their own stand-in relays, so they never post to the real ones.
const board = new Board((import.meta.env.VITE_RELAYS as string | undefined)?.split(' ') ?? relayUrls);

const fixes = new Fixes();

/** A link such as #at=39.8,-89.6 opens the map there. */
function fromLink(): Target | null {
  const found = /^#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash);
  if (!found) return null;
  const [lat, lng] = [Number(found[1]), Number(found[2])];
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng, zoom: 11 } : null;
}

const dayText = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const seconds = () => Math.floor(Date.now() / 1000);

export function App() {
  const [target, setTarget] = useState<Target | null>(() => fromLink() ?? read<Target | null>('place', null));
  const [view, setView] = useState<View | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [me, setMe] = useState<Spot | null>(null);
  const [locating, setLocating] = useState(false);
  const [fuel, setFuel] = useState<Fuel>(() => {
    const kept = read<Fuel>('fuel', 'regular');
    return FUELS.includes(kept) ? kept : 'regular';
  });
  const [averages, setAverages] = useState<Averages | null>(null);
  const [stations, setStations] = useState<{ list: Station[]; failed: boolean; loading: boolean; around: Spot | null }>({ list: [], failed: false, loading: true, around: null });
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [mapWorks, setMapWorks] = useState(true);
  const [now, setNow] = useState(seconds);
  const [retry, setRetry] = useState(0);
  /** Where the latest picture was taken: undefined while the phone works it out, null when it can't say. */
  const [photoFix, setPhotoFix] = useState<Fix | null | undefined>(undefined);
  const camera = useRef<HTMLInputElement>(null);
  const cameraFor = useRef<string | null>(null);
  const pictures = useRef(0);
  const [openPrices, setOpenPrices] = useState<OpenPrices>(() => new Map());
  const version = useSyncExternalStore(board.subscribe, board.snapshot);

  const middle: Spot | null = view ?? target;
  const lat = middle?.lat ?? null;
  const lng = middle?.lng ?? null;
  const reach = Math.min(MOST_REACH, Math.max(LEAST_REACH, view?.reach ?? LEAST_REACH));

  useEffect(() => {
    loadAverages().then(setAverages, () => {});
    void board.sendWaiting();
    const timer = setInterval(() => setNow(seconds()), 30000);
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadOpenPrices().then((prices) => prices && setOpenPrices(prices));
    };
    refresh();
    const again = setInterval(refresh, OPEN_EVERY_MS);
    return () => {
      clearInterval(timer);
      clearInterval(again);
    };
  }, []);

  // Stations and prices for wherever the map is looking.
  useEffect(() => {
    if (lat === null || lng === null) return;
    let stale = false;
    const spot = { lat, lng };
    const load = async () => {
      const list = await loadStations(tilesNear(spot, MOST_REACH));
      return list.filter((s) => miles(spot, s) <= MOST_REACH).length >= FEW ? list : loadStations(tilesNear(spot, COUNTRY_REACH));
    };
    load().then(
      (list) => {
        if (!stale) setStations({ list, failed: false, loading: false, around: spot });
      },
      () => {
        if (!stale) setStations({ list: [], failed: true, loading: false, around: spot });
      },
    );
    return () => {
      stale = true;
    };
  }, [lat, lng, retry]);

  const nearby = useMemo(() => {
    if (lat === null || lng === null) return [];
    return nearest(stations.list, { lat, lng }, reach, FEW);
  }, [stations.list, lat, lng, reach]);

  // Listen for prices in every square on the map, and at each station in the list.
  useEffect(() => {
    if (lat === null || lng === null) return;
    board.relays.watch([...new Set([...cellsNear({ lat, lng }, reach), ...nearby.map((s) => geohash(s))])].sort());
  }, [lat, lng, reach, nearby]);

  // Distances are from the person when they're around here, and from the middle of the map when they're looking elsewhere.
  const from = useMemo<Spot>(() => {
    const spot = { lat: lat ?? 0, lng: lng ?? 0 };
    return me && miles(me, spot) < 60 ? me : spot;
  }, [me, lat, lng]);

  const { rows, prices } = useRows(nearby, from, fuel, averages, board, version, openPrices, now);
  const state = nearby[0]?.state ?? '';
  const average = middle && state ? averageFor(averages, fuel, middle, state) : null;

  const goTo = useCallback((spot: Spot, zoom: number) => {
    const next = { lat: Number(spot.lat.toFixed(3)), lng: Number(spot.lng.toFixed(3)), zoom };
    setTarget(next);
    setView(null);
    write('place', next);
    if (location.hash) history.replaceState(history.state, '', location.pathname);
  }, []);

  const locate = useCallback(
    (asked: boolean) => {
      if (!('geolocation' in navigator)) {
        if (asked) setNotice({ text: "This browser can't share a location. Type your town instead." });
        return;
      }
      if (asked) setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setLocating(false);
          const spot = { lat: p.coords.latitude, lng: p.coords.longitude };
          setMe(spot);
          setPlaceName('');
          goTo(spot, 12.5);
        },
        (error) => {
          setLocating(false);
          if (!asked) return;
          setNotice({
            text: error.code === error.PERMISSION_DENIED ? 'Location is turned off for this site. Type your town or ZIP code instead.' : "Your phone couldn't find its location. Try again, or type your town.",
          });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
      );
    },
    [goTo],
  );

  // Someone who already said yes to location shouldn't have to press anything.
  useEffect(() => {
    if (fromLink()) return;
    navigator.permissions?.query({ name: 'geolocation' }).then(
      (p) => {
        if (p.state === 'granted') locate(false);
      },
      () => {},
    );
  }, [locate]);

  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(noticeTimer.current);
    if (notice) noticeTimer.current = setTimeout(() => setNotice(null), notice.undo ? 9000 : 6000);
  }, [notice]);

  const onMove = useCallback((next: View) => {
    setView((before) => (before && miles(before, next) < 0.05 && Math.abs(before.reach - next.reach) < 0.1 ? before : next));
    write('place', { lat: Number(next.lat.toFixed(3)), lng: Number(next.lng.toFixed(3)), zoom: 12 });
  }, []);
  const pickStation = useCallback((id: string) => setPanel({ kind: 'station', id }), []);
  const mapFailed = useCallback(() => setMapWorks(false), []);

  useEffect(() => {
    const again = () => setMapWorks(true);
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, []);

  const openCamera = (id: string | null) => {
    cameraFor.current = id;
    if (!read('camera-known', false) && panel?.kind !== 'camera') {
      setPanel({ kind: 'camera', id });
      return;
    }
    write('camera-known', true);
    // Fetch the reader and listen for the location while the person lines up the sign.
    warmUp();
    if (id === null) void fixes.start();
    camera.current?.click();
  };
  const onPicture = (file: File) => {
    const id = cameraFor.current;
    pictures.current++;
    const count = pictures.current;
    setPhotoFix(undefined);
    setPanel({ kind: 'photo', id, file, count });
    if (id !== null) return;
    void fixes.at(Math.min(file.lastModified || Date.now(), Date.now())).then((fix) => {
      if (count !== pictures.current) return;
      setPhotoFix(fix);
      if (!fix) return;
      setMe(fix);
      setPlaceName('');
      goTo(fix, 14);
    });
  };

  const find = (id: string) => stations.list.find((s) => s.id === id) ?? null;
  const open = panel && panel.kind !== 'about' && panel.id !== null ? find(panel.id) : null;
  const shownAt = (id: string) => Object.fromEntries(FUELS.map((f) => [f, prices[f].get(id) ?? null])) as Record<Fuel, Shown | null>;
  const averagesAt = (s: Station) => Object.fromEntries(FUELS.map((f) => [f, averageFor(averages, f, s, s.state)])) as Record<Fuel, LocalAverage | null>;

  const post = async (station: Station, given: Prices) => {
    setPanel({ kind: 'station', id: station.id });
    setNow(seconds());
    setNotice({ text: 'Sharing…' });
    const result = await board.post(station, given);
    setNow(seconds());
    const undo = () => {
      void board.takeBack(station);
      setNotice({ text: 'Taken back.' });
    };
    if (result === 'shared') setNotice({ text: 'Shared. Thank you!', undo });
    else if (result === 'waiting') setNotice({ text: "No signal right now. It's saved and goes out by itself.", undo });
    else setNotice({ text: "The price relays didn't take it. Check that your phone's clock is right, then try again.", undo });
  };

  const pickFuel = (next: Fuel) => {
    setFuel(next);
    write('fuel', next);
  };

  const share = async () => {
    // One decimal is a few miles: enough to open near the right town, without saying where this phone is.
    const at = middle ? `#at=${middle.lat.toFixed(1)},${middle.lng.toFixed(1)}` : '';
    const url = `${location.origin}${location.pathname}${at}`;
    const text = 'Share gas prices near us. No sign-in, no app to install.';
    try {
      if (navigator.share) await navigator.share({ title: 'Nine Tenths', text, url });
      else {
        await navigator.clipboard.writeText(url);
        setNotice({ text: 'Link copied.' });
      }
    } catch {
      // They closed the share menu.
    }
  };

  // Once the list has slid up under the search box, give the box a solid background.
  const started = target !== null;
  const panelTop = useRef<HTMLDivElement>(null);
  const [slidUp, setSlidUp] = useState(false);
  useEffect(() => {
    if (!panelTop.current) return;
    const watcher = new IntersectionObserver(([entry]) => setSlidUp(!entry.isIntersecting && entry.boundingClientRect.top < innerHeight / 2), { rootMargin: '-64px 0px 0px' });
    watcher.observe(panelTop.current);
    return () => watcher.disconnect();
  }, [started, mapWorks]);

  const relays = board.relays.status();
  const anyPrice = rows.some((r) => r.shown);
  const cutOff = middle !== null && relays.open === 0 && !relays.trying;

  const search = (
    <SearchBox
      near={me ?? middle}
      here={placeName}
      onPick={(p: Place) => {
        setPlaceName(p.label);
        goTo(p, 12);
      }}
    />
  );

  const sheets = (
    <>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Empty it, so taking the same picture twice still counts.
          e.target.value = '';
          if (file) onPicture(file);
        }}
      />
      {panel && (panel.kind === 'about' || panel.kind === 'camera' || panel.kind === 'photo' || open) && (
        <Sheet label={panel.kind === 'about' ? 'About Nine Tenths' : panel.kind === 'camera' || panel.kind === 'photo' ? 'Prices from a picture' : (open?.name ?? '')} onClose={() => setPanel(null)}>
          {panel.kind === 'about' && <AboutSheet relays={relays} onShare={() => void share()} />}
          {panel.kind === 'camera' && <CameraSheet onOpen={() => openCamera(panel.id)} />}
          {panel.kind === 'photo' && (
            <PhotoSheet
              key={panel.count}
              file={panel.file}
              known={open}
              fix={photoFix}
              stations={stations.list}
              stationsLoading={!!photoFix && !(stations.around && miles(photoFix, stations.around) < 1)}
              middle={middle}
              averages={averages}
              onPlace={(p: Place) => {
                setPlaceName(p.label);
                goTo(p, 12);
              }}
              onAgain={() => openCamera(panel.id)}
              onPost={(station, given) => void post(station, given)}
            />
          )}
          {panel.kind === 'station' && open && (
            <StationSheet
              station={open}
              distance={miles(from, open)}
              shown={shownAt(open.id)}
              averages={averagesAt(open)}
              mine={board.myReport(open.id)}
              now={now}
              onAdd={(f) => setPanel({ kind: 'post', id: open.id, fuel: f ?? fuel })}
              onCamera={() => openCamera(open.id)}
              onStillRight={(current) => void post(open, current)}
              onTakeBack={() => {
                void board.takeBack(open);
                setNotice({ text: 'Taken back.' });
              }}
            />
          )}
          {panel.kind === 'post' && open && (
            <PostSheet
              key={open.id}
              station={open}
              start={panel.fuel}
              averages={averagesAt(open)}
              farAway={me !== null && miles(me, open) > FAR_FROM_STATION}
              onPost={(given) => void post(open, given)}
            />
          )}
          {notice && <Toast notice={notice} onDone={() => setNotice(null)} />}
        </Sheet>
      )}
      {notice && !panel && <Toast notice={notice} onDone={() => setNotice(null)} />}
    </>
  );

  if (!target) {
    return (
      <main className="welcome">
        <Mark />
        <h1>Find cheap gas nearby. Share what you see.</h1>
        <p>Prices come from people like you. No sign-in, no ads, no tracking.</p>
        <button type="button" className="big wide" onClick={() => locate(true)} disabled={locating}>
          <LocateIcon /> {locating ? 'Finding you…' : 'Use my location'}
        </button>
        <button type="button" className="big wide amber" onClick={() => openCamera(null)}>
          <CameraIcon /> Snap a gas sign
        </button>
        <p className="or">or</p>
        {search}
        <p className="small">Your exact location and your pictures stay on this phone.</p>
        <button type="button" className="link" onClick={() => setPanel({ kind: 'about' })}>
          How it works
        </button>
        {sheets}
      </main>
    );
  }

  return (
    <div className="app">
      <div className={slidUp ? 'bar bar-solid' : 'bar'}>
        {search}
        <button type="button" className="round" onClick={() => locate(true)} aria-label="Go to my location" disabled={locating}>
          <LocateIcon />
        </button>
        <button type="button" className="round" onClick={() => setPanel({ kind: 'about' })} aria-label="About Nine Tenths">
          <InfoIcon />
        </button>
      </div>

      {mapWorks && (
        <Suspense fallback={<div className="map" />}>
          <MapView target={target} me={me} rows={rows} selected={open?.id ?? null} onMove={onMove} onPick={pickStation} onFail={mapFailed} />
        </Suspense>
      )}

      <main className={mapWorks ? 'panel' : 'panel panel-alone'}>
        <div ref={panelTop} />
        <h1 className="hidden">Gas prices near {placeName || 'you'}</h1>
        <FuelTabs fuel={fuel} onPick={pickFuel} />
        {average && (
          <p className="average">
            {average.area} average on {dayText(average.week)}: <strong>{plainPrice(average.tenths)}</strong>
            {average.change !== null && average.change !== 0 && (
              <span className={average.change < 0 ? 'under' : 'over'}>
                , {average.change < 0 ? 'down' : 'up'} {Math.abs(average.change)}¢ in a week
              </span>
            )}
          </p>
        )}
        {cutOff && <p className="hint">Can’t reach the shared prices right now. Stations and averages still work.</p>}
        {!cutOff && !anyPrice && rows.length > 0 && relays.caughtUp > 0 && (
          <p className="hint hint-late">Nobody has shared a price here this week. Be the first: snap a gas sign, or tap Add to type one.</p>
        )}
        {stations.failed ? (
          <p className="hint">
            The list of stations didn’t load.{' '}
            <button type="button" className="link" onClick={() => setRetry(retry + 1)}>
              Try again
            </button>
          </p>
        ) : stations.loading ? (
          <p className="hint">Looking for stations…</p>
        ) : rows.length === 0 ? (
          <p className="hint">No gas stations on the map within {COUNTRY_REACH} miles. Nine Tenths covers the United States for now.</p>
        ) : (
          <StationList
            key={`${target.lat},${target.lng},${fuel}`}
            rows={rows}
            now={now}
            onPick={(row: Row) => pickStation(row.station.id)}
            onAdd={(row: Row) => setPanel({ kind: 'post', id: row.station.id, fuel })}
          />
        )}
      </main>
      <button type="button" className="big amber snap" onClick={() => openCamera(null)}>
        <CameraIcon /> Snap a gas sign
      </button>
      {sheets}
    </div>
  );
}

function Toast({ notice, onDone }: { notice: Notice; onDone: () => void }) {
  return (
    <div className="toast" role="status">
      <span>{notice.text}</span>
      {notice.undo && (
        <button
          type="button"
          onClick={() => {
            onDone();
            notice.undo?.();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}
