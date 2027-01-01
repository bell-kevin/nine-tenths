import { useEffect, useState } from 'react';
import type { OpenPrices } from '../engine/open.ts';
import { loadOpenPrices } from '../net/open.ts';

/** How often to look for new prices, and how soon to try again while there are none. */
const EVERY_MS = 10 * 60 * 1000;
const AGAIN_MS = 60 * 1000;

/**
 * The prices from road cameras and from whoever runs the stations. "blocked" means
 * that they never came although the phone says it's online: some networks don't let
 * a page reach the place where they're kept, and an empty map wouldn't say so.
 */
export function useOpenPrices(): { openPrices: OpenPrices; blocked: boolean } {
  const [openPrices, setOpenPrices] = useState<OpenPrices>(() => new Map());
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let loaded = false;
    let busy = false;
    /** Its turn came while nobody was looking at the page. */
    let due = false;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (busy) return;
      due = document.visibilityState !== 'visible';
      if (due) return;
      busy = true;
      clearTimeout(timer);
      const prices = await loadOpenPrices();
      busy = false;
      if (over) return;
      if (prices) {
        loaded = true;
        setOpenPrices(prices);
      }
      setBlocked(!loaded && navigator.onLine);
      timer = setTimeout(() => void refresh(), loaded ? EVERY_MS : AGAIN_MS);
    };
    const soon = () => {
      if (due || !loaded) void refresh();
    };
    void refresh();
    document.addEventListener('visibilitychange', soon);
    window.addEventListener('online', soon);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', soon);
      window.removeEventListener('online', soon);
    };
  }, []);
  return { openPrices, blocked };
}
