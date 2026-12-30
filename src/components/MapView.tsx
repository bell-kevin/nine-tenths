import { useEffect, useRef } from 'react';
import * as maplibre from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibre, Marker, StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { miles } from '../engine/geo.ts';
import type { Box, Spot } from '../engine/geo.ts';
import { isBest } from '../hooks/useRows.ts';
import { plainPrice, signText } from '../engine/prices.ts';
import type { Row } from '../hooks/useRows.ts';
import { dress } from './mapLook.ts';

export interface View extends Spot {
  /** Miles from the middle to a corner. */
  reach: number;
  box: Box;
}

interface Props {
  /** Changes only when the app wants the map somewhere else. */
  target: Spot & { zoom: number };
  me: Spot | null;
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
/** Room to leave between two prices, in pixels. */
const GAP = 3;
/** How long the map's credits stay open before they fold into their button. */
const CREDITS_MS = 6000;

export default function MapView({ target, me, rows, far, selected, onMove, onPick, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const pills = useRef(new Map<string, Marker>());
  const meMarker = useRef<Marker | null>(null);
  const latest = useRef({ rows, far, selected, onMove, onPick, onFail });
  /** Stations whose price is a dot for now, because a better one is in the way. */
  const tucked = useRef(new Set<string>());
  const makeRoom = useRef(() => {});
  /** The stations tucked under each price on the map. */
  const piles = useRef(new Map<string, string[]>());
  const drawDots = useRef(() => {});
  useEffect(() => {
    latest.current = { rows, far, selected, onMove, onPick, onFail };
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
    // The search box covers the top of the map, so the middle is a little lower.
    let covered = 0;
    const clear = () => {
      const bar = document.querySelector('.bar')?.getBoundingClientRect();
      const box = holder.current?.getBoundingClientRect();
      covered = bar && box && bar.left < box.right && bar.right > box.left ? Math.max(0, bar.bottom - Math.max(0, box.top)) : 0;
      m.setPadding({ top: Math.min(covered, (box?.height ?? 0) / 3), bottom: covered > 0 ? LIP : 0, left: 0, right: 0 });
    };
    clear();
    m.on('resize', clear);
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
      if (fingers === 0) setTimeout(later);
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
        .map((r) => ({ type: 'Feature' as const, id: undefined, properties: { id: r.station.id, priced: r.shown !== null || r.other !== undefined }, geometry: { type: 'Point' as const, coordinates: [r.station.lng, r.station.lat] } })),
    });
    /** Where the prices are, so that the map's own names keep clear of them. */
    const spots = () => ({
      type: 'FeatureCollection' as const,
      features: [...pills.current]
        .filter(([id]) => !tucked.current.has(id))
        .map(([, marker]) => ({ type: 'Feature' as const, properties: { big: marker.getElement().classList.contains('pill-best') }, geometry: { type: 'Point' as const, coordinates: marker.getLngLat().toArray() } })),
    });
    const addSpots = () => {
      if (m.getSource('spots')) return;
      m.addSource('spots', { type: 'geojson', data: spots() });
      const pill = [...pills.current.values()][0]?.getElement();
      const [width, height] = [Math.round(pill?.offsetWidth || 64), Math.round((pill?.offsetHeight || 28) + 8)];
      m.addImage('room', { width, height, data: new Uint8Array(width * height * 4) });
      m.addLayer({
        id: 'spots',
        type: 'symbol',
        source: 'spots',
        layout: { 'icon-image': 'room', 'icon-anchor': 'bottom', 'icon-size': ['case', ['get', 'big'], 1.2, 1], 'icon-allow-overlap': true },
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
    drawDots.current = () => {
      (m.getSource('stations') as GeoJSONSource | undefined)?.setData(dots());
      if (pills.current.size > 0 && m.getSource('stations')) addSpots();
      (m.getSource('spots') as GeoJSONSource | undefined)?.setData(spots());
    };
    let drawn = false;
    m.on('style.load', () => {
      drawn = true;
      dress(m, dark.matches);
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
    makeRoom.current = () => {
      const edge = m.getContainer().clientHeight - (covered > 0 ? LIP : 0);
      const taken: { id: string; left: number; right: number; top: number; bottom: number }[] = [
        { id: '', left: -Infinity, right: Infinity, top: -Infinity, bottom: covered },
        { id: '', left: -Infinity, right: Infinity, top: edge, bottom: Infinity },
      ];
      const under = new Map<string, string[]>();
      const hidden = new Set<string>();
      const order = [...pills.current].sort(([a], [b]) => Number(b === latest.current.selected) - Number(a === latest.current.selected) || rank(a) - rank(b));
      for (const [id, marker] of order) {
        const pill = marker.getElement();
        const at = m.project(marker.getLngLat());
        const half = pill.offsetWidth / 2 + GAP;
        const box = { left: at.x - half, right: at.x + half, top: at.y - pill.offsetHeight - GAP * 3, bottom: at.y + GAP };
        const inTheWay = taken.find((t) => t.left < box.right && t.right > box.left && t.top < box.bottom && t.bottom > box.top);
        if (inTheWay) {
          hidden.add(id);
          under.set(inTheWay.id, [...(under.get(inTheWay.id) ?? []), id]);
        } else taken.push({ id, ...box });
        pill.style.visibility = hidden.has(id) ? 'hidden' : '';
      }
      for (const [id, marker] of pills.current) {
        const more = latest.current.far && !hidden.has(id) ? (under.get(id) ?? []) : [];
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
        marker = new maplibre.Marker({ element: button, anchor: 'bottom', offset: [0, -6] }).setLngLat([row.station.lng, row.station.lat]).addTo(m);
        pills.current.set(id, marker);
      }
      const button = marker.getElement();
      const [main, last] = signText(tenths);
      button.textContent = main;
      const nine = document.createElement('span');
      nine.className = 'sign-nine';
      nine.textContent = last;
      button.append(nine);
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
      return;
    }
    if (!meMarker.current) {
      const dot = document.createElement('div');
      dot.className = 'me';
      meMarker.current = new maplibre.Marker({ element: dot }).setLngLat([me.lng, me.lat]).addTo(m);
    } else meMarker.current.setLngLat([me.lng, me.lat]);
  }, [me]);

  return <div ref={holder} className="map" role="region" aria-label="Map of gas stations" />;
}
