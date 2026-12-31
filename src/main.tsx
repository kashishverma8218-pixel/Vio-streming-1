import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { getLowLoadMode, pruneExpiredLocalCaches } from './services/deviceStorageManager';

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined') {
  const schedulePrune = () => {
    pruneExpiredLocalCaches(getLowLoadMode());
  };
  if ('requestIdleCallback' in window) {
    (window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(schedulePrune);
  } else {
    setTimeout(schedulePrune, 1500);
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const registerSw = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  };
  if (document.readyState === 'complete') {
    registerSw();
  } else {
    window.addEventListener('load', registerSw, { once: true });
  }
}
