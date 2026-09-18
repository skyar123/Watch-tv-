import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>,
);

/**
 * The service worker is what makes this installable and usable on a bad train
 * connection. Registered after load so it never competes with the first paint.
 *
 * AND THEN GOT OUT OF THE WAY WHEN IT IS SUPERSEDED, which it was not doing.
 *
 * The worker calls skipWaiting() and clients.claim(), so a new deploy takes
 * over the CACHES immediately. The page that is already open keeps running the
 * JavaScript it started with, for as long as it stays open. In Safari that
 * resolves itself the next time the tab is loaded. Added to the Home Screen on
 * iOS, which is how this is meant to be used, the app is almost never actually
 * closed: it suspends and resumes, so a phone can sit on a build from days ago
 * while every fix ships past it. Every bug already fixed is still present, and
 * there is nothing on screen to suggest the app is out of date.
 *
 * `controllerchange` fires exactly when a new worker takes control of this
 * page, which is the moment the code and the caches have stopped agreeing. One
 * reload, guarded so it can only ever happen once per page.
 */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Nothing to do on the very first install: there was no old code to leave.
    if (reloading || !navigator.serviceWorker.controller) return;
    reloading = true;
    location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(reg => {
        // Resuming a Home Screen app does not re-run registration, so ask.
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) reg.update().catch(() => {});
        });
      })
      .catch(() => { /* private mode */ });
  });
}
