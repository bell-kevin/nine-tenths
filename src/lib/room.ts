/**
 * Browsers built on Android's web view, such as DuckDuckGo, can push the page
 * down to make room for their address bar without telling it, so the lowest
 * part of the page is off the screen. There, the last things on every panel
 * get some extra room under them (--low in index.css).
 *
 * The address bar also slides away, and then that room is only a gap. The page
 * never hears about it either, but a touch says where the page begins on the
 * screen, and so whether its end still fits.
 */

/** Phones draw their own buttons under the page, so a page that fits never comes this close to going over. */
const SLACK = 8;
/** No address bar is taller than this. Anything else isn't a page's top. */
const TALLEST_TOP = 240;
/** A finger that moved this far down was dragging, and the address bar comes back behind it. */
const DRAG = 12;
/** With less of the screen than this left for the page, there's a keyboard over the rest. */
const KEYBOARD = 0.65;

type Point = Pick<Touch, 'screenY' | 'clientY'>;

/** Follows one touch after another, and says after each whether the page runs off the bottom of the screen. */
export class PageEnd {
  private readonly screenHeight: number;
  /** The lowest this page has begun, which is with the whole address bar over it. */
  private lowest = 0;
  private from = 0;
  /** The last drag went down, so the bar is there or on its way. It's there when a page opens. */
  private barIsBack = true;

  constructor(screenHeight: number) {
    this.screenHeight = screenHeight;
  }

  start(point: Point): void {
    this.from = point.screenY;
    this.topOf(point);
  }

  /** Null when this browser gives no sensible answer. */
  isCutOff(point: Point, pageHeight: number): boolean | null {
    const top = this.topOf(point);
    if (top === null) return null;
    // The bar only finishes coming back once the finger is gone, so a drag down counts as if it had.
    const moved = point.screenY - this.from;
    if (Math.abs(moved) > DRAG) this.barIsBack = moved > 0;
    return this.goesOver(moved > DRAG ? this.lowest : top, pageHeight);
  }

  /**
   * The browser changed the page's height, which it does some time after the bar has moved. False when the page fits
   * even with the whole bar over it, and null when it's tall and the bar is away.
   */
  isCutOffNow(pageHeight: number): boolean | null {
    if (this.lowest === 0) return null;
    if (!this.goesOver(this.lowest, pageHeight)) return false;
    return this.barIsBack ? true : null;
  }

  private goesOver = (top: number, pageHeight: number) => top + pageHeight > this.screenHeight + SLACK;

  private topOf({ screenY, clientY }: Point): number | null {
    const top = screenY - clientY;
    if (!(top > 0 && top < TALLEST_TOP)) return null;
    this.lowest = Math.max(this.lowest, top);
    return top;
  }
}

function inWebView(): boolean {
  const { userAgentData } = navigator as { userAgentData?: { brands: { brand: string }[] } };
  return /DuckDuckGo|; wv\)/.test(navigator.userAgent) || (userAgentData?.brands.some((b) => /DuckDuckGo|WebView/.test(b.brand)) ?? false);
}

/** Keeps the extra room there for as long as it's needed. */
export function keepRoom(): void {
  if (!inWebView()) return;
  const page = document.documentElement;
  const end = new PageEnd(screen.height);
  page.classList.add('web-view');
  let soon: ReturnType<typeof setTimeout> | undefined;
  addEventListener('touchstart', (e: TouchEvent) => e.touches.length === 1 && end.start(e.touches[0]), { passive: true, capture: true });
  addEventListener(
    'touchend',
    (e: TouchEvent) => {
      if (e.touches.length > 0 || (visualViewport?.scale ?? 1) !== 1) return;
      const cut = end.isCutOff(e.changedTouches[0], innerHeight);
      if (cut === null) return;
      // A sheet or the full map doesn't shrink while someone is looking at it, unless it's sure to fit. It does make room.
      if (!cut && end.isCutOffNow(innerHeight) !== false && document.querySelector('dialog[open], .app-map')) return;
      clearTimeout(soon);
      // After the tap, so that nothing moves away from under the finger.
      soon = setTimeout(() => page.classList.toggle('web-view', cut), 60);
    },
    { passive: true, capture: true },
  );
  // When the browser makes the page shorter at last, the room goes in the same moment, so everything stays where it
  // is. A page that shrinks a lot has a keyboard over it, and that says nothing.
  addEventListener('resize', () => {
    const cut = innerHeight > screen.height * KEYBOARD ? end.isCutOffNow(innerHeight) : null;
    if (cut === null) return;
    clearTimeout(soon);
    page.classList.toggle('web-view', cut);
  });
}
