import { useEffect, useRef } from 'react';
import * as maplibre from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibre, Marker, StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { miles } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { plainPrice, signText } from '../engine/prices.ts';
import type { Row } from '../hooks/useRows.ts';

export interface View extends Spot {
  /** Miles from the middle to a corner. */
  reach: number;
}

interface Props {
  /** Changes only when the app wants the map somewhere else. */
  target: Spot & { zoom: number };
  me: Spot | null;
  rows: Row[];
  selected: string | null;
  onMove: (view: View) => void;
  onPick: (station: string) => void;
  onFail: () => void;
}

maplibre.setWorkerUrl(workerUrl);

const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
const MOST_PILLS = 60;
const TAP_REACH = 14;

export default function MapView({ target, me, rows, selected, onMove, onPick, onFail }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const pills = useRef(new Map<string, Marker>());
  const meMarker = useRef<Marker | null>(null);
  const latest = useRef({ rows, onMove, onPick, onFail });
  const drawDots = useRef(() => {});
  useEffect(() => {
    latest.current = { rows, onMove, onPick, onFail };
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
        minZoom: 6,
        maxZoom: 18,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      // No WebGL here: the list does the whole job.
      latest.current.onFail();
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();

    const dots = () => ({
      type: 'FeatureCollection' as const,
      features: latest.current.rows
        .filter((r) => !r.shown)
        .map((r) => ({ type: 'Feature' as const, id: undefined, properties: { id: r.station.id }, geometry: { type: 'Point' as const, coordinates: [r.station.lng, r.station.lat] } })),
    });
    const addDots = () => {
      if (m.getSource('stations')) return;
      m.addSource('stations', { type: 'geojson', data: dots() });
      m.addLayer({
        id: 'stations',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 13, 6, 16, 9],
          'circle-color': dark.matches ? '#c9c5ba' : '#4a505c',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': dark.matches ? '#15181c' : '#ffffff',
        },
      });
    };
    drawDots.current = () => (m.getSource('stations') as GeoJSONSource | undefined)?.setData(dots());
    let drawn = false;
    m.on('style.load', () => {
      drawn = true;
      addDots();
    });
    // A missing tile now and then is fine. No map at all means the list should have the room.
    m.on('error', () => {
      if (!drawn) latest.current.onFail();
    });
    const restyle = () => m.setStyle(STYLES[dark.matches ? 'dark' : 'light'] as string | StyleSpecification);
    dark.addEventListener('change', restyle);

    const report = () => {
      const middle = m.getCenter();
      const corner = m.getBounds().getNorthEast();
      latest.current.onMove({ lat: middle.lat, lng: middle.lng, reach: miles(middle, corner) });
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
    const kept = pills.current;
    return () => {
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
    drawDots.current();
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
          latest.current.onPick(id);
        });
        marker = new maplibre.Marker({ element: button, anchor: 'bottom' }).setLngLat([row.station.lng, row.station.lat]).addTo(m);
        pills.current.set(id, marker);
      }
      const button = marker.getElement();
      const [main, last] = signText(tenths);
      button.textContent = main;
      const nine = document.createElement('span');
      nine.className = 'sign-nine';
      nine.textContent = last;
      button.append(nine);
      button.setAttribute('aria-label', `${row.station.name}, ${plainPrice(tenths)}`);
      const tone = i === 0 && row.standing === 'today' ? 'best' : row.standing;
      button.classList.remove('pill-best', 'pill-today', 'pill-older', 'pill-unsure', 'pill-picked');
      button.classList.add('pill', `pill-${tone}`);
      if (row.station.id === selected) button.classList.add('pill-picked');
      button.style.zIndex = String(row.station.id === selected ? 100 : 60 - i);
    });
  }, [rows, selected]);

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
