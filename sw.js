/* Service worker — Cortes Transparentes PWA
   Estrategia:
   - Shell local (index.html, manifest, íconos): precache en install → offline garantizado.
   - Recursos CDN (Tabler webfont, JSZip) y demás GET: stale-while-revalidate → tras el
     primer uso online quedan disponibles offline.
   - Las llamadas a la API de Anthropic son POST y nunca se cachean.
   - Los pesos de los modelos (Hugging Face) NO pasan por aquí: transformers.js los guarda en su
     propia caché estable ("transformers-cache"), que no se borra al cambiar de versión.
*/
const CACHE = "cortes-v16";
const SHELL = [
  "./",
  "./index.html",
  "./ia-local.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return; // no tocar POST (API)
  const host = new URL(req.url).hostname;
  if (host === "huggingface.co" || host.endsWith(".huggingface.co") || host.endsWith(".hf.co")) return;
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
