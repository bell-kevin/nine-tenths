import { createRoot } from 'react-dom/client';
import '@fontsource-variable/overpass/wght.css';
import './index.css';
import { App } from './App.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';
import { watchLetters } from './lib/letters.ts';
import { keepRoom } from './lib/room.ts';
import { keepDataFresh } from './net/data.ts';

watchLetters();
keepRoom();
keepDataFresh();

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
