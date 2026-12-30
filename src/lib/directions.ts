import type { Station } from '../engine/stations.ts';

/** Opens the maps app this device already has; on a computer, OpenStreetMap's directions. */
export function directionsTo(s: Station, agent = navigator.userAgent): string {
  const spot = `${s.lat},${s.lng}`;
  if (/android/i.test(agent)) return `geo:${spot}?q=${spot}(${encodeURIComponent(s.name)})`;
  if (/iphone|ipad|ipod/i.test(agent)) return `https://maps.apple.com/?daddr=${spot}&q=${encodeURIComponent(s.name)}`;
  return `https://www.openstreetmap.org/directions?to=${encodeURIComponent(spot)}`;
}

const OSM_KINDS: Record<string, string> = { n: 'node', w: 'way', r: 'relation' };

/** The station's own page on OpenStreetMap, where anyone can correct it. For one that isn't there yet, the spot where it belongs. */
export const osmPage = (s: Station) =>
  /^n[89]\d{13}$/.test(s.id) ? `https://www.openstreetmap.org/#map=19/${s.lat}/${s.lng}` : `https://www.openstreetmap.org/${OSM_KINDS[s.id[0]]}/${s.id.slice(1)}`;
