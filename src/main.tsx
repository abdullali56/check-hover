import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Service Worker management:
// - In development, immediately unregister any previously installed SW & clear stale caches so Vite modules never stall.
// - In production, register /sw.js for PWA installability and offline support.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker
      .getRegistrations()
      .then(async (registrations) => {
        if (registrations.length > 0) {
          await Promise.all(registrations.map((r) => r.unregister()));
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          if (hadController && !sessionStorage.getItem('dxb_dev_sw_cleaned')) {
            sessionStorage.setItem('dxb_dev_sw_cleaned', '1');
            window.location.reload();
          }
        }
      })
      .catch(() => {});
  } else {
    const registerSw = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
          console.log('[PWA] Service Worker active with scope:', registration.scope);
          registration.update().catch(() => {});
        })
        .catch((err) => {
          console.warn('[PWA] Service Worker registration note:', err);
        });
    };
    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw);
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

