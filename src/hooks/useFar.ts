import { useEffect, useMemo, useState } from 'react';
import { withChanges } from '../engine/changes.ts';
import { cellBox, inBox, tileBox, tilesIn, touch } from '../engine/geo.ts';
import type { Box } from '../engine/geo.ts';
import type { OpenPrices } from '../engine/open.ts';
import type { Station } from '../engine/stations.ts';
import type { Board } from '../net/board.ts';
import { loadOpenStations, loadStations, recheckOpenStations } from '../net/data.ts';

/** Enough for a few hundred towns with prices, without loading the whole country's stations. */
const MOST_FILES = 80;

/**
 * For a map that shows more than one town: every station on it that has a
 * price, and no others. A report says which square of the map its station is
 * in, so only the station files for those squares are loaded.
 */
export function useFar(box: Box | null, board: Board, version: number, open: OpenPrices, fresh: number): { list: Station[]; loading: boolean } {
  const [openFiles, setOpenFiles] = useState<Record<string, string>>({});
  const [found, setFound] = useState<{ key: string; list: Station[] }>({ key: '', list: [] });
  const far = box !== null;
  useEffect(() => {
    if (far) loadOpenStations().then(setOpenFiles, () => {});
  }, [far, fresh]);
  // A price for a station that isn't in the list comes from a camera that was added since.
  useEffect(() => {
    if (!far) return;
    loadOpenStations().then(
      (files) => {
        if ([...open.keys()].some((id) => !(id in files))) void recheckOpenStations();
      },
      () => {},
    );
  }, [far, open]);

  const { ids, key } = useMemo(() => {
    void version;
    const priced = new Set<string>();
    const files = new Set<string>();
    if (box) {
      const middle = { lat: (box.south + box.north) / 2, lng: (box.west + box.east) / 2 };
      const want = (id: string, names: string[]) => {
        priced.add(id);
        for (const name of names) if (touch(tileBox(name), box)) files.add(name);
      };
      for (const { station, cell } of board.reported()) want(station, tilesIn(cellBox(cell)));
      for (const id of open.keys()) if (id in openFiles) want(id, [openFiles[id]]);
      if (files.size > MOST_FILES) {
        const away = (name: string) => Math.hypot(tileBox(name).south - middle.lat, tileBox(name).west - middle.lng);
        const near = [...files].sort((a, b) => away(a) - away(b)).slice(0, MOST_FILES);
        files.clear();
        near.forEach((name) => files.add(name));
      }
    }
    return { ids: priced, key: [...files].sort().join() };
  }, [box, board, version, open, openFiles]);

  useEffect(() => {
    if (!key) return;
    let stale = false;
    loadStations(key.split(',')).then(
      (list) => {
        if (!stale) setFound({ key, list });
      },
      () => {
        if (!stale) setFound({ key, list: [] });
      },
    );
    return () => {
      stale = true;
    };
  }, [key, fresh]);

  const words = board.words();
  const list = useMemo(() => (box ? withChanges(found.list, words).filter((s) => ids.has(s.id) && inBox(s, box)) : []), [box, found, words, ids]);
  return { list, loading: far && key !== '' && found.key !== key };
}
