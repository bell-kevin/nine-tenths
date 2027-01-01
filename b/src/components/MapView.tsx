import { useEffect, useRef } from 'react';
import * as maplibre from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibre, Marker, StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { miles } from '../engine/geo.ts';
import type { Box, Me, Spot } from '../engine/geo.ts';
import { paddingFor, pileUp, wholeView } from '../engine/piles.ts';
import type { Box as Part } from '../engine/piles.ts';
import { isBest } from '../hooks/useRows.ts';
import { plainPrice, signText } from '../engine/prices.ts';
import type { Row } from '../hooks/useRows.ts';
import { lettersScale } from '../lib/letters.ts';
import { dress } from './mapLook.ts';

export interface View extends Spot {
  /** Miles from the middle to a corner. */
  reach: number;
  box: Box;
}

interface Props {
  /** The map has the whole screen, with the panel on a card over it. */
  full?: boolean;
  /** Changes only when the app wants the map somewhere else. */
  target: Spot & { zoom: number };
  me: Me | null;
  rows: Row[];
  /** More than one town in view: prices in a pile show how many there are, and a tap goes closer. */
  far: boolean;
  selected: string | null;
  onMove: (view: View) => void;
  onPick: (station: string) => void;
  onFail: () => void;
}

maplibre.setWorkerUrl(workerUrl);

const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
const MOST_PILLS = 100;
/** The list's rounded top lies over this much of the map, in pixels. */
const LIP = 20;
const TAP_REACH = 14;
/** How long the map's credits stay open before they fold into their button. */
const CREDITS_MS = 6000;
/** How far a price is above its station, and how much higher a count on top of it goes, in pixels. */
const PILL_UP = -6;
const COUNT_RISE = 12;
/** A price keeps this far from the sides of the screen, in pixels. */
const EDGE = 4;
/** What floats over the map. */
const FLOATING = '.bar .search-box, .bar .round, .bar-snap, .app-map > .panel';
/** With a location rougher than this, in miles, a dot would say more than the phone knows. */
const SHARP = 0.1;
/** Half the dot where the person is, in pixels. */
const DOT = 9;
/** The 48 states, and the room their bubbles want above them. */
const STATES: [west: number, south: number, east: number, north: number] = [-124.8, 24.5, -66.9, 49.4];
const BUBBLE_ROOM = { top: 56, bottom: 8, left: 8, right: 8 };

/** A circle on the ground, as a shape the map can draw. */
function circle({ lat, lng, accuracy }: Me) {
  const ring = Array.from({ length: 65 }, (_, i) => {
    const turn = (i / 64) * 2 * Math.PI;
    return [lng + (Math.sin(turn) * accuracy) / (69.17 * Math.cos((lat * Math.PI) / 180)), lat + (Math.cos(turn) * accuracy) / 69.06];
  });
  return { type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [ring] } };
}

export default function MapView({ full = false, target, me, rows, far, selected, onMove, onPick, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const pills = useRef(new Map<string, Marker>());
  const meMarker = useRef<Marker | null>(null);
  const latest = useRef({ me, rows, far, selected, onMove, onPick, onFail });
  /** Stations whose price is a dot for now, because a better one is in the way. */
  const tucked = useRef(new Set<string>());
  const makeRoom = useRef(() => {});
  /** The stations tucked under each price on the map. */
  const piles = useRef(new Map<string, string[]>());
  const drawDots = useRef(() => {});
  const drawMe = useRef(() => {});
  /** Looks again at what covers the map. */
  const look = useRef(() => {});
  useEffect(() => {
    latest.current = { me, rows, far, selected, onMove, onPick, onFail };
  });

  useEffect(() => {
    if (!holder.current) return;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    let m: MapLibre;
    try {
      m = new maplibre.Map({
        container: holder.current,
        style: STYLES[dark.matches ? 'dark' : 'light'],
        center: [target.lng, target.lat],
        zoom: target.zoom,
        minZoom: 1.5,
        maxZoom: 18,
        attributionControl: { compact: true },
        locale: { 'AttributionControl.ToggleAttribution': 'Map credits' },
        dragRotate: false,
        pitchWithRotate: false,
        trackResize: false,
      });
    } catch {
      // No WebGL here: the list does the whole job.
      latest.current.onFail();
      return;
    }
    map.current = m;
    /** The buttons and cards that lie on the map, and where the list's top edge covers it. */
    let blocks: Part[] = [];
    let edge = 0;
    const measure = () => {
      const map = m.getContainer().getBoundingClientRect();
      edge = map.height;
      // A map on a sheet lies over all of that.
      if (m.getContainer().closest('dialog')) return;
      blocks = [...document.querySelectorAll(FLOATING)]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.right > map.left && r.left < map.right)
        .map((r) => ({ left: r.left - map.left, right: r.right - map.left, top: r.top - Math.max(0, map.top), bottom: r.bottom - Math.max(0, map.top) }));
      const list = document.querySelector('.app:not(.app-map) > .panel')?.getBoundingClientRect();
      if (list && list.left < map.right && list.right > map.left) edge -= LIP;
    };
    // What people look at is the middle of what they can see, not of what lies under the buttons.
    const clear = () => {
      measure();
      const { clientWidth: wide, clientHeight: high } = m.getContainer();
      m.setPadding(paddingFor(blocks, wide, high, edge));
    };
    clear();
    look.current = () => {
      clear();
      makeRoom.current();
    };
    m.on('resize', clear);
    // A note on the card makes it taller.
    const cards = new ResizeObserver(() => {
      measure();
      makeRoom.current();
    });
    for (const card of document.querySelectorAll('.bar, .app > .panel')) cards.observe(card);
    // DuckDuckGo makes the page taller or shorter just as a finger lands on it, and a map that changes its size lets go
    // of the finger. So it waits until the finger is gone and the map has come to rest.
    const box = holder.current;
    let fingers = 0;
    let stale = false;
    const fit = () => {
      stale = fingers > 0 || m.isMoving();
      if (!stale) m.resize();
    };
    const later = () => stale && fit();
    const count = (e: TouchEvent) => {
      fingers = e.touches.length;
      // The map hears about it first, and may still glide a little.
      if (fingers === 0) setTimeout(() => (later(), settle()));
    };
    const touches = ['touchstart', 'touchend', 'touchcancel'] as const;
    for (const kind of touches) addEventListener(kind, count, { passive: true, capture: true });
    m.on('moveend', () => setTimeout(later));
    const sizes = new ResizeObserver(fit);
    sizes.observe(box);
    m.touchZoomRotate.disableRotation();

    const dots = () => ({
      type: 'FeatureCollection' as const,
      features: latest.current.rows
        .filter((r) => !r.shown || tucked.current.has(r.station.id))
        .map((r) => ({ type: 'Feature' as const, id: undefined, properties: { id: r.station.id, priced: r.shown !== null || r.other !== undefined || r.nitro !== undefined }, geometry: { type: 'Point' as const, coordinates: [r.station.lng, r.station.lat] } })),
    });
    /** Where the prices are, so that the map's own names keep clear of them. */
    const spots = () => ({
      type: 'FeatureCollection' as const,
      features: [...pills.current]
        .filter(([id]) => !tucked.current.has(id))
        .map(([, marker]) => ({ type: 'Feature' as const, properties: { kind: marker.getElement().classList.contains('pill-best') ? 'big' : 'pill' }, geometry: { type: 'Point' as const, coordinates: marker.getLngLat().toArray() } }))
        .concat(
          [...tucked.current].flatMap((id) => {
            const marker = pills.current.get(id);
            return marker ? [{ type: 'Feature' as const, properties: { kind: 'dot' }, geometry: { type: 'Point' as const, coordinates: marker.getLngLat().toArray() } }] : [];
          }),
        ),
    });
    const addSpots = () => {
      if (m.getSource('spots')) return;
      m.addSource('spots', { type: 'geojson', data: spots() });
      const pill = [...pills.current.values()][0]?.getElement();
      const [width, height] = [Math.round(pill?.offsetWidth || 64), Math.round((pill?.offsetHeight || 28) + 8)];
      m.addImage('room', { width, height, data: new Uint8Array(width * height * 4) });
      m.addImage('room-dot', { width: 8, height: 8, data: new Uint8Array(8 * 8 * 4) });
      m.addLayer({
        id: 'spots',
        type: 'symbol',
        source: 'spots',
        layout: {
          'icon-image': ['match', ['get', 'kind'], 'dot', 'room-dot', 'room'],
          'icon-anchor': ['match', ['get', 'kind'], 'dot', 'center', 'bottom'],
          'icon-size': ['match', ['get', 'kind'], 'big', 1.2, 1],
          'icon-allow-overlap': true,
        },
      });
    };
    const addDots = () => {
      if (m.getSource('stations')) return;
      m.addSource('stations', { type: 'geojson', data: dots() });
      m.addLayer({
        id: 'stations',
        type: 'circle',
        source: 'stations',
        layout: { 'circle-sort-key': ['case', ['get', 'priced'], 1, 0] },
        paint: {
          // Seen from far off, stations with no price fade, so they don't bury the map under them.
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['case', ['get', 'priced'], 2.5, 1], 10, ['case', ['get', 'priced'], 4, 1.4], 13, 6, 16, 9],
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9.5, ['case', ['get', 'priced'], 1, 0.35], 12.5, 1],
          'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 10, ['case', ['get', 'priced'], 1, 0], 12.5, 1],
          'circle-color': ['case', ['get', 'priced'], '#ffc53d', dark.matches ? '#c9c5ba' : '#4a505c'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': dark.matches ? '#15181c' : ['case', ['get', 'priced'], '#15181d', '#ffffff'],
        },
      });
    };
    // Where the person is: a dot, or a soft circle as big as the phone says it can be off.
    const ground = () => ({ type: 'FeatureCollection' as const, features: latest.current.me ? [circle(latest.current.me)] : [] });
    const addGround = () => {
      if (m.getSource('me')) return;
      m.addSource('me', { type: 'geojson', data: ground() });
      m.addLayer({ id: 'me-around', type: 'fill', source: 'me', paint: { 'fill-color': '#1f6feb', 'fill-opacity': 0.18 } });
      m.addLayer({ id: 'me-edge', type: 'line', source: 'me', paint: { 'line-color': dark.matches ? '#6ea8ff' : '#1f6feb', 'line-width': 1.5, 'line-opacity': 0.8 } });
    };
    const reachOfMe = (me: Me) => Math.abs(m.project([me.lng, me.lat + me.accuracy / 69]).y - m.project([me.lng, me.lat]).y);
    const isDot = (me: Me) => me.accuracy <= SHARP || reachOfMe(me) < DOT;
    drawMe.current = () => {
      (m.getSource('me') as GeoJSONSource | undefined)?.setData(ground());
      makeRoom.current();
    };
    drawDots.current = () => {
      (m.getSource('stations') as GeoJSONSource | undefined)?.setData(dots());
      if (pills.current.size > 0 && m.getSource('stations')) addSpots();
      (m.getSource('spots') as GeoJSONSource | undefined)?.setData(spots());
    };
    let drawn = false;
    m.on('style.load', () => {
      drawn = true;
      dress(m, dark.matches);
      addGround();
      addDots();
      drawDots.current();
    });
    // A missing tile now and then is fine. No map at all means the list should have the room.
    m.on('error', () => {
      if (!drawn) latest.current.onFail();
    });
    const restyle = () => m.setStyle(STYLES[dark.matches ? 'dark' : 'light'] as string | StyleSpecification);
    dark.addEventListener('change', restyle);

    // Prices that would lie on top of each other or under the search box: the best one shows, the others wait as dots until there's room.
    /** Without the map's own copies of the world, which begin again every 360 degrees. */
    const place = ({ lat, lng }: Spot) => m.project([lng + 360 * Math.round((m.getCenter().lng - lng) / 360), lat]);
    makeRoom.current = () => {
      const { clientWidth } = m.getContainer();
      const { me } = latest.current;
      let dot: Part | null = null;
      if (me && meMarker.current) {
        const sharp = isDot(me);
        meMarker.current.getElement().style.display = sharp ? '' : 'none';
        const { x, y } = place(me);
        if (sharp) dot = { left: x - DOT, right: x + DOT, top: y - DOT, bottom: y + DOT };
      }
      const order = [...pills.current].sort(([a], [b]) => Number(b === latest.current.selected) - Number(a === latest.current.selected) || rank(a) - rank(b));
      const bubbles = order.map(([id, marker]) => {
        const pill = marker.getElement();
        const { x, y } = place(marker.getLngLat());
        return { id, x, y, half: pill.offsetWidth / 2, high: pill.offsetHeight };
      });
      const free = { left: EDGE, right: clientWidth - EDGE, top: 0, bottom: edge, blocks, me: dot };
      const { hidden, piles: under, slides } = pileUp(bubbles, free, latest.current.far ? COUNT_RISE * lettersScale() : 0);
      for (const [id, marker] of order) {
        const pill = marker.getElement();
        pill.style.visibility = hidden.has(id) ? 'hidden' : '';
        const slide = Math.round(slides.get(id) ?? 0);
        if (slide === marker.getOffset().x) continue;
        marker.setOffset([slide, PILL_UP]);
        // The tip goes the other way, as far as the round corner.
        const most = pill.offsetWidth / 2 - 13;
        pill.style.setProperty('--tip', `${Math.max(-most, Math.min(most, -slide))}px`);
      }
      for (const [id, marker] of pills.current) {
        const more = latest.current.far ? (under.get(id) ?? []) : [];
        piles.current.set(id, more);
        const pill = marker.getElement();
        const label = pill.dataset.label ?? '';
        const text = more.length > 0 ? `+${more.length}` : '';
        if ((pill.dataset.more ?? '') === text && pill.getAttribute('aria-label')?.startsWith(label)) continue;
        if (text) pill.dataset.more = text;
        else delete pill.dataset.more;
        pill.setAttribute('aria-label', text ? `${label}, and ${more.length} more ${more.length === 1 ? 'price' : 'prices'} here. Zoom in.` : label);
      }
      const changed = hidden.size !== tucked.current.size || [...hidden].some((id) => !tucked.current.has(id));
      tucked.current = hidden;
      if (changed) drawDots.current();
    };
    const rank = (id: string) => latest.current.rows.findIndex((r) => r.station.id === id);
    m.on('move', () => makeRoom.current());
    m.on('resize', () => makeRoom.current());

    const report = () => {
      const middle = m.getCenter();
      const bounds = m.getBounds();
      const box = { south: bounds.getSouth(), north: bounds.getNorth(), west: bounds.getWest(), east: bounds.getEast() };
      latest.current.onMove({ lat: middle.lat, lng: middle.lng, reach: miles(middle, bounds.getNorthEast()), box });
    };
    m.on('moveend', report);
    // Zooming out to the whole country around one corner of it leaves half the screen to its neighbors. So the map glides
    // over to the middle of the country, with both coasts on the screen, and from there it goes wherever a finger takes it.
    let byHand = false;
    let zoomWas = m.getZoom();
    /** The zoom before the fingers changed it. Null when they didn't. */
    let from: number | null = null;
    m.on('zoomstart', (e) => (byHand = e.originalEvent !== undefined));
    m.on('zoomend', () => {
      // Without animations the zoom has changed before it says that it starts.
      if (byHand) from ??= zoomWas;
      zoomWas = m.getZoom();
    });
    const settle = () => {
      if (from === null || fingers > 0 || map.current !== m || m.isMoving()) return;
      const cameFrom = from;
      from = null;
      const whole = m.cameraForBounds(STATES, { padding: BUBBLE_ROOM });
      if (!whole?.center || whole.zoom === undefined) return;
      const middle = maplibre.LngLat.convert(whole.center);
      const { lat, lng } = m.getCenter();
      const view = wholeView({ lat, lng, zoom: m.getZoom() }, { lat: middle.lat, lng: middle.lng, zoom: whole.zoom }, cameFrom);
      if (!view) return;
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      m.easeTo({ center: [view.lng, view.lat], zoom: view.zoom, duration: still ? 0 : 500 });
    };
    m.on('moveend', () => setTimeout(settle));
    m.once('load', report);
    m.on('click', (e) => {
      if (!m.getLayer('stations')) return;
      const { x, y } = e.point;
      const hits = m.queryRenderedFeatures([[x - TAP_REACH, y - TAP_REACH], [x + TAP_REACH, y + TAP_REACH]], { layers: ['stations'] });
      let best: string | null = null;
      let bestAway = Infinity;
      for (const hit of hits) {
        const row = latest.current.rows.find((r) => r.station.id === hit.properties.id);
        if (!row) continue;
        const away = miles(row.station, e.lngLat);
        if (away < bestAway) {
          best = row.station.id;
          bestAway = away;
        }
      }
      if (best) latest.current.onPick(best);
    });
    const fold = setTimeout(() => {
      const credits = holder.current?.querySelector('.maplibregl-ctrl-attrib');
      credits?.classList.remove('maplibregl-compact-show');
      credits?.removeAttribute('open');
    }, CREDITS_MS);
    const kept = pills.current;
    return () => {
      clearTimeout(fold);
      stale = false;
      sizes.disconnect();
      cards.disconnect();
      for (const kind of touches) removeEventListener(kind, count, { capture: true });
      dark.removeEventListener('change', restyle);
      kept.clear();
      meMarker.current = null;
      map.current = null;
      m.remove();
    };
    // The map is made once; later changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => look.current(), [full]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.current?.easeTo({ center: [target.lng, target.lat], zoom: target.zoom, duration: still ? 0 : 600 });
  }, [target]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const priced = rows.filter((r) => r.shown).slice(0, MOST_PILLS);
    const wanted = new Set(priced.map((r) => r.station.id));
    for (const [id, marker] of pills.current) {
      if (!wanted.has(id)) {
        marker.remove();
        pills.current.delete(id);
      }
    }
    priced.forEach((row, i) => {
      const tenths = row.shown?.tenths ?? 0;
      let marker = pills.current.get(row.station.id);
      if (!marker) {
        const button = document.createElement('button');
        button.type = 'button';
        const id = row.station.id;
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          const pile = piles.current.get(id) ?? [];
          if (pile.length === 0) {
            latest.current.onPick(id);
            return;
          }
          const spots = [id, ...pile].flatMap((s) => pills.current.get(s)?.getLngLat() ?? []);
          const bounds = spots.reduce((b, s) => b.extend(s), new maplibre.LngLatBounds(spots[0], spots[0]));
          const camera = m.cameraForBounds(bounds, { padding: 50 });
          const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
          m.easeTo({ center: bounds.getCenter(), zoom: Math.min(12, Math.max(m.getZoom() + 1.5, camera?.zoom ?? 0)), duration: still ? 0 : 500 });
        });
        marker = new maplibre.Marker({ element: button, anchor: 'bottom', offset: [0, PILL_UP] }).setLngLat([row.station.lng, row.station.lat]).addTo(m);
        pills.current.set(id, marker);
      }
      const button = marker.getElement();
      const [main, last] = signText(tenths);
      button.textContent = main;
      if (last) {
        const nine = document.createElement('span');
        nine.className = 'sign-nine';
        nine.textContent = last;
        button.append(nine);
      }
      button.dataset.label = `${row.station.name}, ${plainPrice(tenths)}`;
      button.setAttribute('aria-label', button.dataset.label);
      delete button.dataset.more;
      const tone = isBest(row, rows) ? 'best' : row.standing;
      button.classList.remove('pill-best', 'pill-today', 'pill-older', 'pill-unsure', 'pill-picked');
      button.classList.add('pill', `pill-${tone}`);
      if (row.station.id === selected) button.classList.add('pill-picked');
      button.style.zIndex = String(row.station.id === selected ? 100 : 60 - i);
    });
    makeRoom.current();
    drawDots.current();
  }, [rows, far, selected]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!me) {
      meMarker.current?.remove();
      meMarker.current = null;
      drawMe.current();
      return;
    }
    if (!meMarker.current) {
      const dot = document.createElement('div');
      dot.className = 'me';
      meMarker.current = new maplibre.Marker({ element: dot }).setLngLat([me.lng, me.lat]).addTo(m);
    } else meMarker.current.setLngLat([me.lng, me.lat]);
    drawMe.current();
  }, [me]);

  return <div ref={holder} className="map" role="region" aria-label="Map of gas stations" />;
}
