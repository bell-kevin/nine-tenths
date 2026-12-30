import { createRoot } from 'react-dom/client';
import '@fontsource-variable/overpass/wght.css';
import './index.css';
import { App } from './App.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';

/**
 * Browsers built on Android's web view, such as DuckDuckGo, can push the page
 * down to make room for their address bar without telling it, so the lowest
 * part of the page is off the screen. There, the last things on every panel
 * get some extra room under them (--low in index.css).
 */
const { userAgentData } = navigator as { userAgentData?: { brands: { brand: string }[] } };
if (/DuckDuckGo|; wv\)/.test(navigator.userAgent) || userAgentData?.brands.some((b) => /DuckDuckGo|WebView/.test(b.brand))) document.documentElement.classList.add('web-view');

// The page decides where it stands after Back closes something, not the browser.
history.scrollRestoration = 'manual';

createRoot(document.getElementById('root') as HTMLElement).render(
  <ErrorScreen>
    <App />
  </ErrorScreen>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {}));
}
