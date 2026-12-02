/* global self, URL */
// Service worker minimo para la instalabilidad de la PWA.
// No cachea respuestas: solo activa el ciclo de vida y deja pasar la red.
// Se excluyen peticiones no-GET, la API y los eventos SSE para no tocar
// datos autenticados ni flujos en tiempo real.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Sin respondWith: el navegador hace la peticion normal a la red.
});
