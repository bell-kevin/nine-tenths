import { createRoot } from 'react-dom/client';
import '@fontsource-variable/overpass/wght.css';
import './index.css';
import { App } from './App.tsx';
import { ErrorScreen } from './components/ErrorScreen.tsx';

createRoot(document.getElementById('root') as HTMLElement).render(
  <ErrorScreen>
    <App />
  </ErrorScreen>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {}));
}
