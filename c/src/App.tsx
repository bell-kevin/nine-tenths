import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { averageFor } from './engine/averages.ts';
import type { Averages, LocalAverage } from './engine/averages.ts';
import { alreadyAdded, askedNear, isAdded, isAgreed, nameKey, newStationId, settle, withChanges } from './engine/changes.ts';
import type { Said, Word } from './engine/changes.ts';
import { cellsNear, geohash, measureFrom, miles, milesText, nearest, tilesNear } from './engine/geo.ts';
import type { Me, Spot } from './engine/geo.ts';
import { FUELS, FUEL_NAMES, fuelWord } from './engine/prices.ts';
import type { Fuel, SignPrices } from './engine/prices.ts';
import type { Place } from './engine/search.ts';
import type { Station } from './engine/stations.ts';
import type { Shown } from './engine/trust.ts';
import { useBack } from './hooks/useBack.ts';
import { useFar } from './hooks/useFar.ts';
import { useOpenPrices } from './hooks/useOpenPrices.ts';
import { otherFuel, useRows } from './hooks/useRows.ts';
import type { Row } from './hooks/useRows.ts';
import { Fixes } from './lib/fixes.ts';
import { PRECISE_STEPS, findMe } from './lib/findme.ts';
import { keepSnap, keptSnaps } from './lib/keep.ts';
import { hasLens } from './lib/lens.ts';
import type { NoLens } from './lib/lens.ts';
import { read, write } from './lib/storage.ts';
import { Board } from './net/board.ts';
import type { Mine, SendResult } from './net/board.ts';
import { dataVersion, loadAverages, loadNames, loadStations, subscribeData } from './net/data.ts';
import { EVERYWHERE } from './net/relays.ts';
import { readText, warmUp } from './reader/client.ts';
import { takenOf } from './reader/exif.ts';
import { KEEP_MS, Trip } from './reader/trip.ts';
import type { Snap } from './reader/trip.ts';
import { AboutSheet } from './components/AboutSheet.tsx';
import { Asked } from './components/Asked.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';
import { FuelTabs } from './components/FuelTabs.tsx';
import { Handle } from './components/Handle.tsx';
import { CameraIcon, CheckIcon, LocateIcon } from './components/Icons.tsx';
import { CameraSheet } from './components/CameraSheet.tsx';
import { Finder } from './components/Finder.tsx';
import { MissingSheet } from './components/MissingSheet.tsx';
import { NameSheet } from './components/NameSheet.tsx';
import { PostSheet } from './components/PostSheet.tsx';
import { SearchBox } from './components/SearchBox.tsx';
import { Sheet } from './components/Sheet.tsx';
import { SignCheck } from './components/SignCheck.tsx';
import { SignList } from './components/SignList.tsx';
import { Forgotten } from './components/Forgotten.tsx';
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
/** People move on, so where they are is looked up again after this long, and forgotten when that keeps failing. */
const MOVED_ON_MS = 2 * 60_000;
const LOST_MS = 10 * 60_000;
/** A better location this close to the last one leaves the map where it is. */
const NUDGE = 0.05;
/** Phones that only share a rough location are off by a mile or so. Rougher than this, it's worth saying. */
const ROUGH_MILES = 0.3;
const TOUCHES = ['pointerdown', 'wheel', 'keydown'] as const;
/** People this close to a station that someone added might know whether it's there. */
const ASK_REACH = 5;
/** With the map still this close to where the person is, a missing station is most likely right there. */
const STAYED = 0.3;
const MOST_ASKS = 2;
const NO_WORD: Pick<Word, 'others' | 'mine'> = { others: [], mine: null };

type Panel =
  | { kind: 'station'; id: string }
  | { kind: 'post'; id: string; fuel: Fuel }
  /** Its sign says something else than the map does. */
  | { kind: 'name'; id: string }
  /** A station the map doesn't have. "sign" is the picture it's for, and "asked" the station someone else added there. */
  | { kind: 'missing'; start: Spot; sign: number | null }
  | { kind: 'about' }
  /** The first time only: what the camera button does. "id" is set when it came from a station's own page. */
  | { kind: 'camera'; id: string | null }
  /** The camera on this page. "again" is the sign it's for, when that sign is already here. */
  | { kind: 'finder'; id: string | null; again: number | null }
  /** The signs taken so far, or one of them. */
  | { kind: 'check'; sign: number | null }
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
/** Where the map is, for a picture with no location. */
let mapMiddle: Spot | null = null;
const trip = new Trip(
  {
    read: readText,
    where: (time) => fixes.at(time),
    middle: () => mapMiddle,
    stationsNear: async (spot, reach) => withChanges(await loadStations(tilesNear(spot, reach)), board.words()),
  },
  (snap, id) => void keepSnap(snap, id),
);
void keptSnaps().then((snaps) => snaps.length > 0 && trip.bringBack(snaps));
/** Set when the camera on this page didn't work, so the next press goes straight to the phone's own. */
let noLens = false;

/** A link such as #at=39.8,-89.6 opens the map there. */
function fromLink(): Target | null {
  const found = /^#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash);
  if (!found) return null;
  const [lat, lng] = [Number(found[1]), Number(found[2])];
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng, zoom: 11 } : null;
}

const seconds = () => Math.floor(Date.now() / 1000);

export function App() {
  const [target, setTarget] = useState<Target | null>(() => fromLink() ?? read<Target | null>('place', null));
  const [view, setView] = useState<View | null>(null);
  const [placeName, setPlaceName] = useState('');
  /** Where the person is. It never leaves this page. */
  const [me, setMe] = useState<Me | null>(null);
  const [locating, setLocating] = useState(false);
  const [fuel, setFuel] = useState<Fuel>(() => {
    const kept = read<Fuel>('fuel', 'regular');
    return FUELS.includes(kept) ? kept : 'regular';
  });
  const [averages, setAverages] = useState<Averages | null>(null);
  const [stations, setStations] = useState<{ list: Station[]; failed: boolean; loading: boolean; around: Spot | null }>({ list: [], failed: false, loading: true, around: null });
  const [asked, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [mapWorks, setMapWorks] = useState(true);
  /** The map has the whole screen. Every visit starts with the list showing. */
  const [wide, setWide] = useState(false);
  const [now, setNow] = useState(seconds);
  const [retry, setRetry] = useState(0);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const galleryFor = useRef<{ known?: Station | null; same?: number | null }>({});
  const cameraFor = useRef<{ known: Station | null; same: number | null }>({ known: null, same: null });
  const { openPrices, blocked } = useOpenPrices();
  const [names, setNames] = useState<string[]>([]);
  const version = useSyncExternalStore(board.subscribe, board.snapshot);
  useSyncExternalStore(trip.subscribe, trip.snapshot);
  const fresh = useSyncExternalStore(subscribeData, dataVersion);
  // With the last sign gone there's nothing left to check.
  const panel = asked?.kind === 'check' && trip.signs.length === 0 ? null : asked;

  const middle: Spot | null = view ?? target;
  const lat = middle?.lat ?? null;
  const lng = middle?.lng ?? null;
  const reach = Math.min(MOST_REACH, Math.max(LEAST_REACH, view?.reach ?? LEAST_REACH));
  /** The map shows more than the towns around its middle, so it's about every price in view, not every station. */
  const box = view && view.reach > MOST_REACH ? view.box : null;
  const far = box !== null;
  useEffect(() => {
    mapMiddle = lat !== null && lng !== null && !far ? { lat, lng } : null;
  }, [lat, lng, far]);

  useEffect(() => {
    loadAverages().then(
      (loaded) => {
        setAverages(loaded);
        trip.setAverages(loaded);
      },
      () => {},
    );
    loadNames().then(setNames, () => {});
    void board.sendWaiting();
    const timer = setInterval(() => setNow(seconds()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Stations and prices for wherever the map is looking.
  useEffect(() => {
    if (lat === null || lng === null || far) return;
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
  }, [lat, lng, far, retry, fresh]);

  /** What people say about the stations themselves goes over what the map says. */
  const words = board.words();
  const all = useMemo(() => withChanges(stations.list, words), [stations.list, words]);
  const nearby = useMemo(() => {
    if (lat === null || lng === null) return [];
    return nearest(all, { lat, lng }, reach, FEW);
  }, [all, lat, lng, reach]);

  // Listen for prices in every square on the map, and at each station in the list.
  useEffect(() => {
    if (lat === null || lng === null) return;
    if (far) {
      board.relays.watch(EVERYWHERE);
      return;
    }
    board.relays.watch([...new Set([...cellsNear({ lat, lng }, reach), ...nearby.map((s) => geohash(s))])].sort());
  }, [lat, lng, reach, nearby, far]);

  const distant = useFar(box, board, version, openPrices, fresh);

  const from = useMemo(() => measureFrom(me, { lat: lat ?? 0, lng: lng ?? 0 }, box), [me, lat, lng, box]);

  const { rows, prices, nitro } = useRows(far ? distant.list : nearby, from.spot, fuel, averages, board, version, openPrices, now);
  const state = far ? '' : (nearby[0]?.state ?? '');
  const average = middle && state ? averageFor(averages, fuel, middle, state, now) : null;

  const goTo = useCallback((spot: Spot, zoom: number) => {
    const next = { lat: Number(spot.lat.toFixed(3)), lng: Number(spot.lng.toFixed(3)), zoom };
    setTarget(next);
    setView(null);
    write('place', next);
    if (location.hash) history.replaceState(history.state, '', location.pathname);
  }, []);

  /** Stops listening for the phone's location. */
  const finding = useRef<(() => void) | null>(null);
  /** The phone has had its time, so a location that's still rough stays rough. */
  const [settled, setSettled] = useState(false);
  const [roughKnown, setRoughKnown] = useState(() => read('rough-known', false));
  /** "move" also takes the map there. */
  const locate = useCallback(
    (asked: boolean, move = true) => {
      if (!('geolocation' in navigator)) {
        if (asked) setNotice({ text: "This browser can't share a location. Type your town instead." });
        return;
      }
      finding.current?.();
      if (asked) setLocating(true);
      setSettled(false);
      let went: Spot | null = null;
      // A better answer never takes the map away from someone who is already using it.
      let busy = false;
      const touch = () => (busy = went !== null);
      for (const kind of TOUCHES) addEventListener(kind, touch, { passive: true, capture: true });
      finding.current = findMe({
        onFix: (spot) => {
          setLocating(false);
          setMe(spot);
          if (!move || busy || (went && miles(went, spot) < NUDGE)) return;
          if (!went) setPlaceName('');
          went = spot;
          goTo(spot, 12.5);
        },
        onEnd: (error) => {
          for (const kind of TOUCHES) removeEventListener(kind, touch, { capture: true });
          finding.current = null;
          setLocating(false);
          setSettled(true);
          if (!error || !asked) return;
          setNotice({
            text: error.code === error.PERMISSION_DENIED ? 'Location is turned off for this site. Type your town or ZIP code instead.' : "Your phone couldn't find its location. Try again, or type your town.",
          });
        },
      });
    },
    [goTo],
  );

  // Someone who said yes may be a few miles on by now.
  useEffect(() => {
    if (!me || finding.current || document.visibilityState !== 'visible' || now * 1000 - me.at < MOVED_ON_MS) return;
    finding.current = findMe({
      hold: true,
      onFix: setMe,
      onEnd: (error) => {
        finding.current = null;
        if (error && (error.code === error.PERMISSION_DENIED || Date.now() - me.at > LOST_MS)) setMe(null);
      },
    });
  }, [me, now]);
  useEffect(() => {
    const back = () => setNow(seconds());
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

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
    // Coming back to the middle of a whole state would show nothing.
    if (next.reach <= MOST_REACH) write('place', { lat: Number(next.lat.toFixed(3)), lng: Number(next.lng.toFixed(3)), zoom: 12 });
  }, []);
  const pickStation = useCallback((id: string) => setPanel({ kind: 'station', id }), []);
  const mapFailed = useCallback(() => setMapWorks(false), []);

  useEffect(() => {
    const again = () => {
      setMapWorks(true);
      trip.retry();
    };
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, []);

  const phoneCamera = (known: Station | null, same: number | null) => {
    cameraFor.current = { known, same };
    camera.current?.click();
  };
  const openCamera = (id: string | null, again: number | null = null) => {
    const own = hasLens() && !noLens && read<string>('lens', '') !== 'coarse';
    // The camera on this page has a way to the earlier pictures. The phone's own camera app doesn't, so offer both first.
    if ((!read('camera-known', false) || (!own && panel?.kind !== 'check')) && panel?.kind !== 'camera') {
      setPanel({ kind: 'camera', id });
      return;
    }
    write('camera-known', true);
    // Fetch the reader and listen for the location while the person lines up the sign.
    warmUp();
    void fixes.start(own);
    if (own) setPanel({ kind: 'finder', id, again });
    else phoneCamera(id === null ? null : find(id), again);
  };
  const lensFailed = (why: NoLens) => {
    noLens = true;
    if (why === 'coarse') write('lens', why);
    void fixes.start();
  };
  const closeFinder = (next: Panel) => {
    // The camera has just heard where the person is.
    setMe(fixes.latest() ?? me);
    fixes.stop();
    setPanel(next);
  };
  const onPicture = (file: File) => {
    const { known, same } = cameraFor.current;
    fixes.stop();
    trip.add([file], file.lastModified, { known, same });
    setPanel({ kind: 'check', sign: same });
  };

  /** The phone's saved pictures. "for" is the station they're of, or the sign they're meant to help with. */
  const pickEarlier = (about: { known?: Station | null; same?: number | null } = {}) => {
    galleryFor.current = about;
    gallery.current?.click();
  };
  const onEarlier = async (files: File[]) => {
    if (files.length === 0) return;
    fixes.stop();
    warmUp();
    const before = trip.signs.length;
    const added = trip.addEarlier(await Promise.all(files.map(async (file) => ({ file, taken: await takenOf(file) }))), galleryFor.current);
    setPanel({ kind: 'check', sign: galleryFor.current.known || galleryFor.current.same ? added : null });
    if (trip.signs.length === before) setNotice({ text: files.length === 1 ? 'That picture is already here.' : 'Those pictures are already here.' });
  };

  const find = (id: string) => all.find((s) => s.id === id) ?? distant.list.find((s) => s.id === id) ?? null;
  const open = panel && 'id' in panel && panel.id !== null ? find(panel.id) : null;
  const mine = open ? board.myReports(open.id) : [];
  const { signs } = trip;
  const inList = panel?.kind === 'check' ? (trip.find(panel.sign ?? -1) ?? (signs.length === 1 ? signs[0] : null)) : null;
  const again = panel?.kind === 'finder' && panel.again !== null ? trip.find(panel.again) : null;
  const sheetOpen = panel !== null && (panel.kind === 'about' || panel.kind === 'camera' || (panel.kind === 'check' && signs.length > 0) || panel.kind === 'missing' || ((panel.kind === 'station' || panel.kind === 'post' || panel.kind === 'name') && open !== null));
  const full = wide && mapWorks && target !== null;
  /** Closes what's on top. True when there's something under it. */
  const goBack = () => {
    if (panel?.kind === 'finder') {
      if (!again && signs.length > 0) setNotice({ text: `${signs.length === 1 ? '1 sign is' : `${signs.length} signs are`} saved on this phone. Check and share within ${KEEP_MS / 86_400_000} days.` });
      closeFinder(again ? { kind: 'check', sign: again.id } : null);
      return again !== null || full;
    }
    if (!sheetOpen) {
      setWide(false);
      return false;
    }
    if (panel?.kind === 'name' || (panel?.kind === 'missing' && panel.sign !== null)) {
      setPanel(panel.kind === 'name' ? { kind: 'station', id: panel.id } : { kind: 'check', sign: panel.sign });
      return true;
    }
    const toList = panel?.kind === 'check' && panel.sign !== null && signs.length > 1;
    // A picture with nothing in it isn't worth coming back to.
    if (panel?.kind === 'check' && inList && signs.length === 1 && trip.empty(inList)) trip.remove(inList.id);
    setPanel(toList ? { kind: 'check', sign: null } : null);
    return toList || full;
  };
  useBack(sheetOpen || panel?.kind === 'finder' || full, goBack);
  // Signs that wait to be checked have their button at the top of the list, so that's what a closed camera comes back to.
  const waiting = signs.length > 0 && panel === null;
  useEffect(() => {
    if (waiting) scrollTo(0, 0);
  }, [waiting]);
  const showFull = (next: boolean) => {
    scrollTo(0, 0);
    setWide(next);
  };

  const shownAt = (id: string) => Object.fromEntries(FUELS.map((f) => [f, prices[f].get(id) ?? null])) as Record<Fuel, Shown | null>;
  const averagesAt = (s: Station) => Object.fromEntries(FUELS.map((f) => [f, averageFor(averages, f, s, s.state, now)])) as Record<Fuel, LocalAverage | null>;

  const sent = (results: SendResult[], places: { station: Station; given?: SignPrices }[]) => {
    setNow(seconds());
    const undo = () => {
      for (const { station, given } of places) board.takeBack(station, given);
      setNotice({ text: 'Taken back.' });
    };
    const many = places.length > 1;
    if (results.every((r) => r === 'older')) {
      setNotice({ text: `This phone already shared newer prices ${many ? 'at those stations' : 'there'}, so ${many ? 'these' : 'this one'} stayed here.` });
      return;
    }
    if (results.includes('refused')) setNotice({ text: `The price relays didn't take ${many ? 'all of them' : 'it'}. Check that your phone's clock is right. This page keeps trying.`, undo });
    else if (results.includes('waiting')) setNotice({ text: `${navigator.onLine ? 'No answer from the price relays yet.' : 'No signal right now.'} ${many ? "They're saved and go out by themselves." : "It's saved and goes out by itself."}`, undo });
    else setNotice({ text: many ? `Shared ${places.length} stations. Thank you!` : 'Shared. Thank you!', undo });
  };
  const post = async (station: Station, given: SignPrices, at?: number) => {
    setPanel({ kind: 'station', id: station.id });
    setNow(seconds());
    setNotice({ text: 'Sharing…' });
    sent([await board.post(station, given, at)], [{ station, given }]);
  };
  /** Shares signs that were photographed, each with the time of its own picture. */
  const shareSigns = async (ready: Snap[]) => {
    const out = trip.finish(ready.map((s) => s.id));
    const last = out.at(-1);
    if (!last) return;
    setPlaceName('');
    goTo(last.station, 14);
    if (out.length === 1 && trip.signs.length === 0) return post(last.station, last.given, Math.floor(last.at / 1000));
    if (trip.signs.length === 0) setPanel(null);
    setNotice({ text: 'Sharing…' });
    sent(await Promise.all(out.map((o) => board.post(o.station, o.given, Math.floor(o.at / 1000)))), out);
  };

  /** Where a picture was taken can be far from what the map shows now, so its own stations count for a missing one. */
  const aroundSign = (panel?.kind === 'missing' && panel.sign !== null && trip.find(panel.sign)?.around) || null;
  const aroundPin = useMemo(() => (aroundSign ? withChanges(aroundSign, words) : all), [aroundSign, words, all]);

  /** The names to pick from: the ones around here first, and then the country's most common ones. */
  const known = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of stations.list) if (names.includes(s.name)) count.set(s.name, (count.get(s.name) ?? 0) + 1);
    return [...new Set([...[...count].sort((a, b) => b[1] - a[1]).map(([name]) => name), ...names])];
  }, [stations.list, names]);
  const isKnown = (name: string) => known.some((n) => nameKey(n) === nameKey(name));
  const wordOn = (id: string) => words.find((w) => w.station === id) ?? NO_WORD;

  /** Says something about a station itself, for this phone at once and for the others too when they agree. */
  const say = async (station: string, at: Spot, said: Said, onUndo = () => {}) => {
    const undo = () => {
      void board.unsay(station);
      onUndo();
      setNotice({ text: 'Taken back.' });
    };
    const agreed = isAgreed({ others: wordOn(station).others, mine: said });
    setNotice({ text: 'Saved.', undo });
    const result = await board.say(station, at, said);
    if (result === 'shared') setNotice({ text: agreed ? 'Thank you! Everyone sees it now.' : 'Saved. Everyone else sees it once a second person agrees.', undo });
    else setNotice({ text: "Saved on this phone. It goes out to the others by itself once the price relays answer.", undo });
  };
  const rename = (station: Station, name: string) => {
    const before = station.was ?? station.name;
    const same = nameKey(before) === nameKey(name);
    trip.renamed({ ...station, name });
    const { others } = wordOn(station.id);
    // Back to what the map says, with nobody else saying anything different: then there's nothing to say.
    if (same && others.length === 0) {
      void board.unsay(station.id);
      setNotice({ text: 'Its old name is back.' });
    } else void say(station.id, station, { name: same ? '' : name, spot: isAdded(station.id) ? { lat: station.lat, lng: station.lng } : null }, () => trip.renamed(station));
  };
  const addStation = (name: string, pin: Spot, sign: number | null) => {
    const twin = alreadyAdded(words, name, pin);
    const [id, spot] = twin ? [twin.station, twin.spot] : [newStationId(), pin];
    void say(id, spot, { name, spot });
    const added = withChanges(aroundSign ?? stations.list, board.words()).find((s) => s.id === id);
    if (sign !== null && added) {
      trip.pick(sign, added);
      setPanel({ kind: 'check', sign });
    } else {
      setPanel({ kind: 'station', id });
    }
  };
  const askFrom = me && middle && miles(me, middle) < ASK_REACH ? from : { spot: middle, is: 'map' as const, exact: false };
  const asks = askFrom.spot && !far ? askedNear(words, askFrom.spot, ASK_REACH).slice(0, MOST_ASKS) : [];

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
  const anyPrice = rows.some((r) => r.shown || r.nitro);
  const other = otherFuel(rows, prices, fuel);
  const { prices: stuck, stations: stuckStations } = board.stuck();
  const askOn = (s: Station) => {
    const { ask } = settle(wordOn(s.id));
    return ask && !ask.spot && nameKey(ask.name) !== nameKey(s.name) ? { name: ask.name, known: isKnown(ask.name) } : null;
  };
  const forgotten = board.forgotten().flatMap(({ station: id, mine: m }) => {
    const s = find(id);
    return s ? [{ station: s, mine: m }] : [];
  });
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
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void onEarlier(files);
        }}
      />
      {panel?.kind === 'finder' && (
        <Finder
          count={again ? 0 : signs.length}
          latest={again ? '' : signs.length > 0 ? signLine(signs.length, signs[signs.length - 1]) : ''}
          again={again ? (trip.stationOf(again)?.name ?? 'the same sign') : null}
          onTake={(files, at, same) => {
            // From a station's own page, the first sign is that station's; after that they've driven on.
            trip.add(files, at, { known: same ? null : open, same: again?.id ?? (same ? (signs.at(-1)?.id ?? null) : null) });
            if (again) closeFinder({ kind: 'check', sign: again.id });
            else if (panel.id !== null) setPanel({ ...panel, id: null });
          }}
          onDone={() => closeFinder({ kind: 'check', sign: null })}
          onClose={goBack}
          onReady={() => fixes.listen()}
          onFail={lensFailed}
          onPhoneCamera={() => phoneCamera(open, again?.id ?? null)}
          onEarlier={() => pickEarlier(panel.id === null ? {} : { known: open })}
        />
      )}
      {panel && sheetOpen && (
        <Sheet label={panel.kind === 'about' ? 'About Nine Tenths' : panel.kind === 'missing' ? 'Add a missing station' : panel.kind === 'camera' || panel.kind === 'check' ? 'Prices from a picture' : (open?.name ?? '')} onClose={goBack}>
          {panel.kind === 'about' && <AboutSheet relays={relays} onShare={() => void share()} />}
          {panel.kind === 'camera' && <CameraSheet onOpen={() => openCamera(panel.id)} onEarlier={() => pickEarlier({ known: open })} />}
          {panel.kind === 'check' && inList && (
            <SignCheck
              key={`${inList.id} ${trip.busy(inList)}`}
              trip={trip}
              sign={inList}
              more={signs.length > 1}
              onAgain={() => openCamera(null, inList.id)}
              onNext={() => openCamera(null)}
              onEarlier={() => pickEarlier(inList.known ? { same: inList.id } : {})}
              onMissing={(start) => setPanel({ kind: 'missing', start, sign: inList.id })}
              onRename={(station, brand) => rename(station, known.find((n) => nameKey(n).startsWith(nameKey(brand))) ?? brand)}
              onRemove={() => {
                trip.remove(inList.id);
                setPanel({ kind: 'check', sign: null });
              }}
              onDone={(station, typed) => {
                trip.pick(inList.id, station);
                trip.check(inList.id, typed);
                if (signs.length > 1) setPanel({ kind: 'check', sign: null });
                else void shareSigns([inList]);
              }}
            />
          )}
          {panel.kind === 'check' && !inList && (
            <SignList
              trip={trip}
              onOpen={(sign) => setPanel({ kind: 'check', sign: sign.id })}
              onNext={() => openCamera(null)}
              onEarlier={() => pickEarlier()}
              onShare={() => void shareSigns(signs.filter((s) => trip.needs(s) === 'nothing'))}
            />
          )}
          {panel.kind === 'station' && open && (
            <StationSheet
              station={open}
              distance={miles(from.spot, open)}
              from={from}
              shown={shownAt(open.id)}
              nitro={nitro.get(open.id) ?? {}}
              averages={averagesAt(open)}
              mine={mine.length > 0 ? { at: Math.max(...mine.map((m) => m.at)), sure: mine.every((m) => m.sure), isOut: mine.every(board.isOut) } : null}
              now={now}
              onAdd={(f) => setPanel({ kind: 'post', id: open.id, fuel: f ?? fuel })}
              onCamera={() => openCamera(open.id)}
              onSaved={() => pickEarlier({ known: open })}
              ask={askOn(open)}
              word={wordOn(open.id).mine && { agreed: isAgreed(wordOn(open.id)), isOut: board.isOut(board.myWord(open.id) as Mine) }}
              onRename={() => setPanel({ kind: 'name', id: open.id })}
              onAgree={(yes) => {
                const { ask } = settle(wordOn(open.id));
                void say(open.id, open, yes && ask ? { name: ask.name, spot: ask.spot } : { name: '', spot: null });
              }}
              onUnsay={() => {
                void board.unsay(open.id);
                setNotice({ text: 'Taken back.' });
              }}
              onStillRight={(current) => void post(open, current)}
              onTakeBack={() => {
                board.takeBack(open);
                setNotice({ text: 'Taken back.' });
              }}
            />
          )}
          {panel.kind === 'name' && open && (
            <NameSheet
              key={open.id}
              station={open}
              known={known}
              onSave={(name) => {
                setPanel({ kind: 'station', id: open.id });
                rename(open, name);
              }}
            />
          )}
          {panel.kind === 'missing' && (
            <MissingSheet
              start={panel.start}
              me={me}
              stations={aroundPin}
              known={known}
              onAdd={(name, spot) => addStation(name, spot, panel.sign)}
              onOpen={(s) => {
                if (panel.sign === null) setPanel({ kind: 'station', id: s.id });
                else {
                  trip.pick(panel.sign, s);
                  setPanel({ kind: 'check', sign: panel.sign });
                }
              }}
              onRename={(s) => setPanel({ kind: 'name', id: s.id })}
            />
          )}
          {panel.kind === 'post' && open && (
            <PostSheet
              key={open.id}
              station={open}
              start={panel.fuel}
              averages={averagesAt(open)}
              farAway={me !== null && miles(me, open) - me.accuracy > FAR_FROM_STATION}
              onSaved={() => pickEarlier({ known: open })}
              onCamera={() => openCamera(open.id)}
              onPost={(given) => void post(open, given)}
            />
          )}
          {notice && <Toast notice={notice} onDone={() => setNotice(null)} />}
        </Sheet>
      )}
      {notice && !sheetOpen && <Toast notice={notice} onDone={() => setNotice(null)} />}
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
          <CameraIcon /> Snap a sign
        </button>
        {signs.length > 0 && <Waiting count={signs.length} onOpen={() => setPanel({ kind: 'check', sign: null })} />}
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
    <div className={full ? 'app app-map' : 'app'}>
      <div className={slidUp && !full ? 'bar bar-solid' : 'bar'}>
        {search}
        <button type="button" className="round" onClick={() => locate(true)} aria-label="Go to my location" disabled={locating}>
          <LocateIcon />
        </button>
        <button type="button" className="bar-snap" onClick={() => openCamera(null)} aria-label="Snap a sign">
          <CameraIcon /> <span>Snap</span>
        </button>
      </div>

      {mapWorks && (
        <ErrorScreen fallback={<div className="map" />} onBreak={mapFailed}>
          <Suspense fallback={<div className="map" />}>
            <MapView full={full} target={target} me={me} rows={rows} far={far} selected={open?.id ?? null} onMove={onMove} onPick={pickStation} onFail={mapFailed} />
          </Suspense>
        </ErrorScreen>
      )}

      <main id="list" className={mapWorks ? 'panel' : 'panel panel-alone'}>
        <div ref={panelTop} />
        <h1 className="hidden">Gas prices near {placeName || 'you'}</h1>
        <Handle full={full} movable={mapWorks} onFull={showFull} onAbout={() => setPanel({ kind: 'about' })} />
        {signs.length > 0 && <Waiting count={signs.length} onOpen={() => setPanel({ kind: 'check', sign: null })} />}
        <FuelTabs fuel={fuel} free={rows.some((r) => r.free || r.station.ethanolfree)} onPick={pickFuel} />
        {other && (
          <p className="tabs-note">
            {other.count === 1 ? `There’s one ${FUEL_NAMES[other.fuel].toLowerCase()} price here` : `There are ${other.count} ${FUEL_NAMES[other.fuel].toLowerCase()} prices here`}, but none for {fuelWord(fuel)} yet.{' '}
            <button type="button" className="link" onClick={() => pickFuel(other.fuel)}>
              Show {FUEL_NAMES[other.fuel].toLowerCase()}
            </button>
          </p>
        )}
        {blocked && (
          <p className="tabs-note">
            {cutOff ? 'Prices can’t load right now. This network may be blocking them. Stations and averages still work.' : 'Prices from traffic cameras and toll roads can’t load right now. This network may be blocking them.'}
          </p>
        )}
        {me && settled && !roughKnown && me.accuracy > ROUGH_MILES && from.is === 'me' && (
          <p className="tabs-note">
            Your location here is rough, and can be off by {milesText(me.accuracy)}. {PRECISE_STEPS}{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                write('rough-known', true);
                setRoughKnown(true);
              }}
            >
              Got it
            </button>
          </p>
        )}
        <div className="panel-rest" hidden={full}>
          {cutOff && !blocked && <p className="hint hint-late">Can’t reach the shared prices right now. Stations and averages still work.</p>}
          {forgotten.length > 0 && (
            <Forgotten
              list={forgotten}
              now={now}
              onShare={(s) => {
                setNotice({ text: 'Sharing…' });
                void board.sendAfterAll(s.id).then((result) => sent([result], [{ station: s }]));
              }}
              onRemove={(s) => board.forget(s.id)}
            />
          )}
          {stuck > 0 && (
            <p className="hint">
              {stuck === 1 ? 'A price you shared isn’t out yet, so nobody else sees it.' : `Your prices at ${stuck} stations aren’t out yet, so nobody else sees them.`} Keep this page open and it keeps trying.
            </p>
          )}
          {stuckStations > 0 && <p className="hint">What you said about {stuckStations === 1 ? 'a station' : `${stuckStations} stations`} isn’t out yet, so nobody else sees it. Keep this page open and it keeps trying.</p>}
          {!cutOff && !far && !anyPrice && !other && rows.length > 0 && relays.caughtUp > 0 && (
            <p className="hint hint-late">Nobody has shared a price here this week. Be the first: snap a gas sign, or tap Add to type one.</p>
          )}
          {far && rows.length === 0 ? (
            <p className="hint hint-late">{cutOff ? 'Zoom in to see the stations.' : distant.loading || relays.caughtUp === 0 ? 'Looking for prices…' : `No ${blocked ? 'shared ' : ''}prices on this part of the map yet. Zoom in to see the stations.`}</p>
          ) : !far && stations.failed ? (
            <p className="hint">
              The list of stations didn’t load.{' '}
              <button type="button" className="link" onClick={() => setRetry(retry + 1)}>
                Try again
              </button>
            </p>
          ) : !far && stations.loading ? (
            <p className="hint">Looking for stations…</p>
          ) : rows.length === 0 ? (
            <p className="hint">
              No gas stations on the map within {COUNTRY_REACH} miles. For now, Nine Tenths covers the United States and a few islands that use its money.{' '}
              <button type="button" className="link" onClick={() => middle && setPanel({ kind: 'missing', start: middle, sign: null })}>
                Add a missing one
              </button>
            </p>
          ) : (
            <StationList
              key={`${target.lat},${target.lng},${fuel},${far}`}
              rows={rows}
              now={now}
              average={average}
              far={far}
              from={from}
              locating={locating}
              onMeasure={() => locate(true, false)}
              onPick={(row: Row) => pickStation(row.station.id)}
              onAdd={(row: Row) => setPanel({ kind: 'post', id: row.station.id, fuel })}
              onMissing={() => middle && setPanel({ kind: 'missing', start: me && me.accuracy < STAYED && miles(me, middle) < STAYED ? me : middle, sign: null })}
            >
              {asks.length > 0 && (
                <Asked
                  list={asks.map((a) => ({ ...a, name: isKnown(a.name) ? a.name : null }))}
                  from={askFrom}
                  onYes={(a) => a.name && void say(a.station, a.spot, { name: a.name, spot: a.spot })}
                  onNo={(a) => void say(a.station, a.spot, { name: '', spot: null })}
                  onLook={(a) => setPanel({ kind: 'missing', start: a.spot, sign: null })}
                />
              )}
            </StationList>
          )}
        </div>
      </main>
      {sheets}
    </div>
  );
}

/** How the latest sign is coming along, for a glance while the camera is open. */
function signLine(count: number, sign: Snap): string {
  if (trip.busy(sign)) return `Sign ${count}: got it, reading…`;
  const read = Object.values(trip.digits(sign)).filter((d) => d !== '').length;
  if (read === 0) return `Sign ${count}: no prices in that one`;
  const station = trip.stationOf(sign);
  return `Sign ${count}: ${read === 1 ? '1 price' : `${read} prices`}${station ? ` at ${station.name}` : ''}`;
}

/** Signs that were taken but not shared yet. */
function Waiting({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <button type="button" className="big second waiting" onClick={onOpen}>
      <CheckIcon /> {count === 1 ? 'Check 1 sign' : `Check ${count} signs`}
    </button>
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
