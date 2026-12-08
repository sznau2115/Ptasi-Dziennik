
// =========================================================
// Ptasi Dziennik – Service Worker
// =========================================================

// ▼▼▼ NIE USUWAJ – symulacja sieci dla panelu testów ▼▼▼
let symulacja = { offline: false, opoznienieMs: 0 };
const prawdziwyFetch = self.fetch.bind(self);

self.fetch = async (...argumenty) => {
  if (symulacja.offline) {
    throw new TypeError('Symulowany brak sieci (panel testów)');
  }
  if (symulacja.opoznienieMs) {
    await new Promise((r) => setTimeout(r, symulacja.opoznienieMs));
  }
  return prawdziwyFetch(...argumenty);
};

const prawdziweRespondWith = FetchEvent.prototype.respondWith;

FetchEvent.prototype.respondWith = function (odpowiedz) {
  this.__obsluzone = true;
  return prawdziweRespondWith.call(this, odpowiedz);
};

self.addEventListener('message', (event) => {
  if (event.data?.typ === 'symulacja') {
    symulacja = {
      offline: Boolean(event.data.offline),
      opoznienieMs: Number(event.data.opoznienieMs) || 0
    };
    event.ports[0]?.postMessage('ok');
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲


// Baza danych – potrzebna do Background Sync
importScripts('./js/db.js');


// ---------- 1. CACHE I WERSJE ----------

const WERSJA = 'v2';

const CACHE_STATYCZNY = `ptasi-statyczny-${WERSJA}`;
const CACHE_DANE = `ptasi-dane-${WERSJA}`;
const CACHE_OBRAZY = `ptasi-obrazy-${WERSJA}`;

// Ścieżka API liczona od zakresu SW – działa w korzeniu domeny i w podkatalogu
const SCIEZKA_API = new URL('./api/', self.registration.scope).pathname;

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/db.js',
  './js/panel-testow.js',
  './data/gatunki.json',
  './img/zastepczy.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];


// ---------- 2. INSTALACJA ----------

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATYCZNY)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});


// ---------- 3. AKTYWACJA I SPRZĄTANIE ----------

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((nazwy) => Promise.all(
        nazwy
          .filter((nazwa) => ![
            CACHE_STATYCZNY,
            CACHE_DANE,
            CACHE_OBRAZY
          ].includes(nazwa))
          .map((nazwa) => caches.delete(nazwa))
      ))
      .then(() => self.clients.claim())
  );
});


// ---------- 4. OGRANICZENIE CACHE ----------

async function przytnijCache(nazwa, max) {
  const cache = await caches.open(nazwa);
  const klucze = await cache.keys();

  if (klucze.length > max) {
    const doUsuniecia = klucze.slice(0, klucze.length - max);

    await Promise.all(
      doUsuniecia.map((klucz) => cache.delete(klucz))
    );
  }
}


// ---------- 5. NETWORK FIRST DLA API ----------

async function networkFirstZLimitem(request) {
  const cache = await caches.open(CACHE_DANE);

  let timer;

  try {
    const odpowiedz = await Promise.race([
      fetch(request),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Przekroczono limit czasu')),
          3000
        );
      })
    ]);

    clearTimeout(timer);

    // Błąd serwera (np. 503) traktujemy jak brak sieci → kopia z cache
    if (!odpowiedz.ok) {
      throw new Error(`Serwer odpowiedział ${odpowiedz.status}`);
    }

    await cache.put(request, odpowiedz.clone());
    return odpowiedz;

  } catch (error) {
    clearTimeout(timer);

    const kopia = await cache.match(request);

    if (kopia) {
      const naglowki = new Headers(kopia.headers);
      naglowki.set('X-Z-Cache', 'offline');

      return new Response(await kopia.arrayBuffer(), {
        status: kopia.status,
        statusText: kopia.statusText,
        headers: naglowki
      });
    }

    return new Response('[]', {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Z-Cache': 'offline'
      }
    });
  }
}


// ---------- 6. OBSŁUGA OBRAZKÓW ----------

async function obsluzObrazek(request) {
  const cache = await caches.open(CACHE_OBRAZY);

  const kopia = await cache.match(request);

  if (kopia) {
    return kopia;
  }

  try {
    const odpowiedz = await fetch(request);

    if (odpowiedz.ok) {
      await cache.put(request, odpowiedz.clone());
      await przytnijCache(CACHE_OBRAZY, 10);
    }

    return odpowiedz;

  } catch {
    const zastepczy = await caches.match('./img/zastepczy.svg');

    if (zastepczy) {
      return zastepczy;
    }

    return new Response('', { status: 404 });
  }
}


// ---------- 7. OBSŁUGA STRON ----------

async function obsluzNawigacje(request) {
  // Najpierw szukamy strony w cache.
  let kopia = await caches.match(request, {
    ignoreSearch: true
  });

  // Strona startowa może być zapisana jako "./".
  if (!kopia) {
    kopia = await caches.match('./', {
      ignoreSearch: true
    });
  }

  if (!kopia) {
    kopia = await caches.match('./index.html', {
      ignoreSearch: true
    });
  }

  if (kopia) {
    // Dla strony startowej zwracamy cache offline.
    // Dla pozostałych stron najpierw próbujemy sieci.
    const url = new URL(request.url);
    const startowa = url.pathname.endsWith('/') ||
      url.pathname.endsWith('/index.html');

    if (startowa) {
      return kopia;
    }
  }

  try {
    return await fetch(request);
  } catch {
    return await caches.match('./offline.html');
  }
}


// ---------- 8. ROUTER FETCH ----------

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // API
  if (url.pathname.startsWith(SCIEZKA_API)) {
    event.respondWith(networkFirstZLimitem(request));
    return;
  }

  // Obrazki
  if (request.destination === 'image') {
    event.respondWith(obsluzObrazek(request));
    return;
  }

  // Nawigacja
  if (request.mode === 'navigate') {
    event.respondWith(obsluzNawigacje(request));
    return;
  }

  // CSS, JS, JSON i pozostałe zasoby
  event.respondWith(
    caches.match(request).then(async (kopia) => {
      if (kopia) return kopia;

      try {
        const odpowiedz = await fetch(request);

        if (odpowiedz.ok) {
          const cache = await caches.open(CACHE_STATYCZNY);
          await cache.put(request, odpowiedz.clone());
        }

        return odpowiedz;
      } catch {
        return new Response('', { status: 503 });
      }
    })
  );
});


// ---------- 9. BACKGROUND SYNC (BONUS) ----------

self.addEventListener('sync', (event) => {
  if (event.tag === 'wyslij-kolejke') {
    event.waitUntil(wyslijKolejkeSW());
  }
});

async function wyslijKolejkeSW() {
  const oczekujace = await kolejkaDB.wszystkie();

  for (const obserwacja of oczekujace) {
    const odpowiedz = await fetch('./api/obserwacje', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(obserwacja)
    });

    if (!odpowiedz.ok) {
      throw new Error('Nie udało się wysłać obserwacji');
    }

    await kolejkaDB.usun(obserwacja.id);
  }
}


// =========================================================
// ▼▼▼ NIE USUWAJ – musi zostać NA KOŃCU pliku ▼▼▼
self.addEventListener('fetch', (event) => {
  if (
    symulacja.offline &&
    !event.__obsluzone &&
    new URL(event.request.url).origin === self.location.origin
  ) {
    event.respondWith(Response.error());
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲
