// =========================================================
//  panel-testow.js – NARZĘDZIE DO SPRAWDZANIA. NIE EDYTUJ.
//  Uruchamia testy Twojej aplikacji: symuluje brak sieci,
//  wolne łącze i awarię serwera, a potem sprawdza, co się stało.
// =========================================================

(function panelTestow() {
  if (window.top !== window) return; // w ukrytej ramce testowej panel nie działa

  // ---------- Przygotowanie: „stara wersja” cache do posprzątania ----------
  try {
    if (!localStorage.getItem('panel-zasiano-v0') && 'caches' in window) {
      caches.open('ptasi-statyczny-v0')
        .then((c) => c.put(new URL('stara-wersja.txt', location.href).href,
          new Response('Plik z poprzedniej wersji aplikacji')))
        .then(() => localStorage.setItem('panel-zasiano-v0', '1'));
    }
  } catch { /* brak localStorage – pomijamy */ }

  // ---------- Definicje testów ----------
  const POZIOMY = [
    {
      nazwa: 'Poziom 1 · Powłoka aplikacji', testy: [
        ['shell-sw', 'Service Worker kontroluje stronę', 'Rejestracja w app.js; po instalacji odśwież stronę.'],
        ['shell-precache', 'App shell jest w cache (precache w install)', 'Lista plików w cache.addAll() – zobacz wykaz brakujących.'],
        ['shell-start', 'Strona startowa (./?source=pwa) otwiera się offline', 'Nawigacja: szukaj w cache z { ignoreSearch: true }.'],
        ['shell-fallback', 'Nieznana strona offline pokazuje offline.html', 'Brak w cache i brak sieci → caches.match("./offline.html").'],
      ],
    },
    {
      nazwa: 'Poziom 2 · Zarządzanie cache', testy: [
        ['cache-wersje', 'Każda nazwa cache kończy się wersją, np. -v1', 'Stałe z wersją: `ptasi-statyczny-${WERSJA}`.'],
        ['cache-sprzatanie', 'Stara wersja „ptasi-statyczny-v0” została usunięta', 'activate + caches.keys() + caches.delete(); zmień WERSJA, żeby activate się wykonał.'],
        ['cache-limit', 'Obrazki w osobnym cache („obrazy” w nazwie), maks. 10 wpisów', 'Po cache.put() usuń najstarsze wpisy: cache.keys() + cache.delete().'],
        ['cache-zastepczy', 'Brakujący obrazek offline → img/zastepczy.svg', 'catch przy fetch() obrazka → caches.match("./img/zastepczy.svg").'],
      ],
    },
    {
      nazwa: 'Poziom 3 · Dane z API', testy: [
        ['dane-offline', 'Lista obserwacji działa offline (kopia w cache)', 'Network first: odpowiedź z sieci zapisz w cache, przy błędzie oddaj kopię.'],
        ['dane-swieze', 'Online lista jest zawsze świeża', 'Cache first dla API pokazuje stare dane – użyj network first.'],
        ['dane-wolno', 'Wolna sieć: lista pojawia się w mniej niż 4 s', 'Promise.race() sieci z limitem czasu (np. 3 s), potem kopia z cache.'],
      ],
    },
    {
      nazwa: 'Poziom 4 · Zapis offline', testy: [
        ['zapis-kolejka', 'Zapis podczas awarii trafia do kolejki i jest widoczny jako „oczekuje”', 'catch przy wysyłaniu → kolejkaDB.dodaj(); element listy z data-status="oczekuje".'],
        ['zapis-sync', 'Po powrocie sieci (zdarzenie online) kolejka zostaje wysłana', 'window.addEventListener("online", …) → wyślij i kolejkaDB.usun().'],
        ['zapis-duplikaty', 'Ponowne wysyłanie nie tworzy duplikatów', 'Stałe id (crypto.randomUUID()) nadane przy zapisie, nie przy wysyłce.'],
      ],
    },
    {
      nazwa: 'Poziom 5 · zaawansowane', bonus: true, testy: [
        ['b-sync', 'Background Sync zaplanowany przy zapisie offline', 'reg.sync.register("wyslij-kolejke") + zdarzenie sync w SW (Chrome, Edge).'],
        ['b-licznik', 'Licznik oczekujących w #licznik-kolejki', 'Pokaż liczbę obserwacji w kolejce.'],
        ['b-pamiec', 'Zajętość pamięci w #pamiec (MB)', 'navigator.storage.estimate().'],
      ],
    },
  ];
  const WYMAGANE = POZIOMY.filter((p) => !p.bonus).flatMap((p) => p.testy.map((t) => t[0]));
  const APP_SHELL = ['./', './index.html', './offline.html', './css/style.css', './js/app.js',
    './js/db.js', './js/panel-testow.js', './data/gatunki.json', './img/zastepczy.svg'];

  let wyniki = {};
  const ustaw = (id, status, opis = '') => { wyniki[id] = { status, opis }; rysuj(); };
  const blokuj = (ids, powod) => ids.forEach((id) => { if (!wyniki[id]) wyniki[id] = { status: 'blad', opis: powod }; });

  // ---------- Narzędzia ----------
  const czekaj = (ms) => new Promise((r) => setTimeout(r, ms));
  const abs = (p) => new URL(p, location.href).href;

  async function symulacja(offline, opoznienieMs = 0) {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) return false;
    const kanal = new MessageChannel();
    const odp = new Promise((r) => { kanal.port1.onmessage = () => r(true); setTimeout(() => r(false), 2000); });
    sw.postMessage({ typ: 'symulacja', offline, opoznienieMs }, [kanal.port2]);
    return odp;
  }

  async function api(sciezka, cialo) {
    return fetch(sciezka, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cialo),
    });
  }

  // Stan serwera: unikalny adres omija cache studenta (serwer ignoruje parametr)
  async function pobierzListe() {
    const r = await fetch(`api/obserwacje?kontrola=${Date.now()}`, { cache: 'no-store' });
    return r.json();
  }

  async function usunWpisyKontrolne() {
    for (const nazwa of await caches.keys()) {
      const cache = await caches.open(nazwa);
      for (const zadanie of await cache.keys()) {
        if (zadanie.url.includes('kontrola=')) await cache.delete(zadanie);
      }
    }
  }

  function tytulRamki(url) {
    return new Promise((ok) => {
      const ramka = document.createElement('iframe');
      ramka.hidden = true;
      const koniec = (wynik) => { clearTimeout(t); ramka.remove(); ok(wynik); };
      const t = setTimeout(() => koniec(null), 8000);
      ramka.onload = () => {
        let tytul = null;
        try { tytul = ramka.contentDocument?.title ?? null; } catch { tytul = null; }
        koniec(tytul);
      };
      ramka.src = url;
      document.body.append(ramka);
    });
  }

  function wczytajObrazek(url) {
    return new Promise((ok) => {
      const img = new Image();
      const t = setTimeout(() => ok(false), 6000);
      img.onload = () => { clearTimeout(t); ok(img.naturalWidth > 0); };
      img.onerror = () => { clearTimeout(t); ok(false); };
      img.src = url;
    });
  }

  async function kolejkaZBazy() {
    if (indexedDB.databases) {
      const bazy = await indexedDB.databases();
      if (!bazy.some((b) => b.name === 'ptasi-dziennik')) return null;
    }
    return new Promise((ok) => {
      const z = indexedDB.open('ptasi-dziennik');
      z.onsuccess = () => {
        const baza = z.result;
        if (!baza.objectStoreNames.contains('kolejka')) { baza.close(); return ok(null); }
        const zadanie = baza.transaction('kolejka').objectStore('kolejka').getAll();
        zadanie.onsuccess = () => { baza.close(); ok(zadanie.result); };
        zadanie.onerror = () => { baza.close(); ok(null); };
      };
      z.onerror = () => ok(null);
    });
  }

  async function wyczyscTestoweZKolejki() {
    const wpisy = await kolejkaZBazy();
    if (!wpisy) return;
    const testowe = wpisy.filter((w) => String(w.miejsce).startsWith('TEST-PANELU'));
    if (!testowe.length) return;
    await new Promise((ok) => {
      const z = indexedDB.open('ptasi-dziennik');
      z.onsuccess = () => {
        const tx = z.result.transaction('kolejka', 'readwrite');
        testowe.forEach((w) => tx.objectStore('kolejka').delete(w.id));
        tx.oncomplete = () => { z.result.close(); ok(); };
        tx.onerror = () => { z.result.close(); ok(); };
      };
      z.onerror = () => ok();
    });
  }

  // ---------- Testy ----------
  async function uruchom() {
    wyniki = {};
    przycisk.disabled = true;
    przycisk.textContent = 'Testuję…';
    rysuj();
    try {
      await api('api/_awaria', { wlacz: false }).catch(() => {});
      const reg = await navigator.serviceWorker?.getRegistration();
      const kontroler = navigator.serviceWorker?.controller;

      // ===== Poziom 1 =====
      const zSW = ['shell-precache', 'shell-start', 'shell-fallback', 'cache-wersje', 'cache-sprzatanie',
        'cache-limit', 'cache-zastepczy', 'dane-offline', 'dane-swieze', 'dane-wolno'];
      if (!kontroler || !reg?.active) {
        ustaw('shell-sw', 'blad', reg ? 'Service Worker nie kontroluje strony – odśwież ją.' : 'Brak rejestracji Service Workera.');
        blokuj(zSW, 'Najpierw Service Worker musi kontrolować stronę.');
      } else {
        ustaw('shell-sw', 'ok', new URL(reg.scope).pathname);
        const symOk = await symulacja(false);
        if (!symOk) {
          blokuj(zSW, 'Service Worker nie odpowiada panelowi – przywróć bloki „NIE USUWAJ” w sw.js.');
        } else {
          await testyZSW();
        }
      }

      // ===== Poziom 4 =====
      await testyZapisu(reg);

      // ===== Pamięć =====
      const pamiec = document.getElementById('pamiec')?.textContent || '';
      ustaw('b-pamiec', /MB/.test(pamiec) ? 'ok' : 'blad', /MB/.test(pamiec) ? pamiec : '');
    } catch (err) {
      console.error('[panel]', err);
    } finally {
      await symulacja(false).catch(() => {});
      await api('api/_awaria', { wlacz: false }).catch(() => {});
      await api('api/_sprzataj', {}).catch(() => {});
      await wyczyscTestoweZKolejki().catch(() => {});
      await usunWpisyKontrolne().catch(() => {});
      // Po sprzątaniu poproś aplikację o odświeżenie listy (jeśli nasłuchuje zdarzenia online)
      window.dispatchEvent(new Event('online'));
      const kom = document.getElementById('komunikat');
      if (kom) kom.textContent = '';
      for (const p of POZIOMY) for (const [id] of p.testy) if (!wyniki[id]) wyniki[id] = { status: 'blad', opis: 'Test nie został wykonany.' };
      przycisk.disabled = false;
      przycisk.textContent = 'Uruchom testy ponownie';
      rysuj();
    }
  }

  async function testyZSW() {
    // --- precache ---
    ustaw('shell-precache', 'trwa');
    const brakujace = [];
    for (const p of APP_SHELL) if (!(await caches.match(abs(p)))) brakujace.push(p);
    ustaw('shell-precache', brakujace.length ? 'blad' : 'ok',
      brakujace.length ? `Brak w cache: ${brakujace.join(', ')}.` : `${APP_SHELL.length} plików`);

    // --- nawigacja offline ---
    ustaw('shell-start', 'trwa');
    await symulacja(true);
    const tytulStart = await tytulRamki('./?source=pwa');
    await symulacja(false);
    ustaw('shell-start', tytulStart === 'Ptasi Dziennik' ? 'ok' : 'blad',
      tytulStart === 'Ptasi Dziennik' ? '' : 'Bez sieci strona startowa się nie otworzyła.');

    ustaw('shell-fallback', 'trwa');
    await symulacja(true);
    const tytulBrak = await tytulRamki(`./nie-ma-takiej-strony-${Date.now()}.html`);
    await symulacja(false);
    const okBrak = tytulBrak === 'Brak połączenia – Ptasi Dziennik';
    ustaw('shell-fallback', okBrak ? 'ok' : 'blad',
      okBrak ? '' : `Zamiast offline.html: ${tytulBrak ? `„${tytulBrak}”` : 'błąd przeglądarki'}.`);

    // --- nazwy i sprzątanie cache ---
    const nazwy = await caches.keys();
    const nazwyAplikacji = nazwy.filter((n) => n !== 'ptasi-statyczny-v0');
    const bezWersji = nazwyAplikacji.filter((n) => !/-v\d+$/.test(n));
    ustaw('cache-wersje', nazwyAplikacji.length && !bezWersji.length ? 'ok' : 'blad',
      !nazwyAplikacji.length ? 'Aplikacja nie utworzyła jeszcze żadnego cache.'
        : bezWersji.length ? `Bez wersji: ${bezWersji.join(', ')}.` : nazwyAplikacji.join(', '));
    ustaw('cache-sprzatanie', nazwy.includes('ptasi-statyczny-v0') ? 'blad' : 'ok',
      nazwy.includes('ptasi-statyczny-v0') ? 'Cache ptasi-statyczny-v0 nadal istnieje.' : '');

    // --- limit obrazków ---
    ustaw('cache-limit', 'trwa');
    let gatunki = [];
    try { gatunki = await (await fetch('data/gatunki.json')).json(); } catch { /* sprawdzone niżej */ }
    for (const g of gatunki) await wczytajObrazek(g.obrazek);
    await czekaj(1500);
    const cacheObrazow = (await caches.keys()).filter((n) => n.includes('obraz'));
    if (!cacheObrazow.length) {
      ustaw('cache-limit', 'blad', 'Nie ma cache z „obrazy” w nazwie.');
    } else {
      let liczba = 0;
      for (const n of cacheObrazow) liczba += (await (await caches.open(n)).keys()).length;
      ustaw('cache-limit', liczba >= 1 && liczba <= 10 ? 'ok' : 'blad',
        `${cacheObrazow.join(', ')}: ${liczba} wpisów${liczba > 10 ? ' – za dużo' : ''}${liczba === 0 ? ' – pusto' : ''}.`);
    }

    // --- obrazek zastępczy ---
    ustaw('cache-zastepczy', 'trwa');
    await symulacja(true);
    const zastepczy = await wczytajObrazek(`img/ptaki/nieznany-ptak-${Date.now()}.svg`);
    await symulacja(false);
    ustaw('cache-zastepczy', zastepczy ? 'ok' : 'blad', zastepczy ? '' : 'Offline nie pojawił się żaden obrazek.');

    // --- dane offline ---
    ustaw('dane-offline', 'trwa');
    await fetch('api/obserwacje').catch(() => {});
    await czekaj(300);
    await symulacja(true);
    let offlineOk = false;
    let offlineOpis = '';
    try {
      const r = await fetch('api/obserwacje');
      const dane = await r.json();
      offlineOk = r.ok && Array.isArray(dane) && dane.length > 0;
      offlineOpis = offlineOk ? `${dane.length} obserwacji z cache` : 'Odpowiedź pusta lub z błędem.';
    } catch (err) {
      offlineOpis = `Bez sieci: ${err.message}.`;
    }
    await symulacja(false);
    ustaw('dane-offline', offlineOk ? 'ok' : 'blad', offlineOpis);

    // --- dane świeże ---
    ustaw('dane-swieze', 'trwa');
    const id = `panel-${Date.now()}`;
    await fetch('api/obserwacje').catch(() => {}); // najpierw do cache, żeby sprawdzić, czy nie zostanie „zamrożona”
    const zapis = await api('api/obserwacje', {
      id, gatunek: 'kos', liczba: 1, miejsce: 'TEST-PANELU-swieze', data: new Date().toISOString(),
    }).catch(() => null);
    let swieze = false;
    try { swieze = (await (await fetch('api/obserwacje')).json()).some((o) => o.id === id); } catch { /* blad niżej */ }
    await czekaj(300);
    const kopia = await caches.match(abs('api/obserwacje'));
    let kopiaSwieza = false;
    try { kopiaSwieza = Boolean(kopia) && (await kopia.json()).some((o) => o.id === id); } catch { /* blad niżej */ }
    ustaw('dane-swieze', zapis?.ok && swieze && kopiaSwieza ? 'ok' : 'blad',
      !zapis?.ok ? 'Panel nie mógł dodać obserwacji testowej.'
        : !swieze ? 'Po dodaniu obserwacji lista jej nie zawiera – dane z cache?'
          : !kopia ? 'Lista jest świeża, ale nie trafia do cache – offline nie będzie czego pokazać.'
            : !kopiaSwieza ? 'Kopia w cache nie jest aktualizowana po pobraniu z sieci.' : '');

    // --- wolna sieć ---
    ustaw('dane-wolno', 'trwa');
    await symulacja(false, 6000);
    const t0 = performance.now();
    let wolnoOk = false;
    try { wolnoOk = (await fetch('api/obserwacje')).ok; } catch { /* blad niżej */ }
    const sekundy = (performance.now() - t0) / 1000;
    await symulacja(false);
    ustaw('dane-wolno', wolnoOk && sekundy < 4.5 ? 'ok' : 'blad',
      `Odpowiedź po ${sekundy.toFixed(1)} s (sieć opóźniona o 6 s).`);
  }

  async function testyZapisu(reg) {
    const form = document.getElementById('formularz');
    const pola = ['gatunek', 'liczba', 'miejsce'].map((id) => document.getElementById(id));
    if (!form || pola.some((p) => !p) || !pola[0].options.length) {
      blokuj(['zapis-kolejka', 'zapis-sync', 'zapis-duplikaty', 'b-sync', 'b-licznik'],
        'Formularz nie jest gotowy (brak listy gatunków?).');
      return;
    }
    const znacznik = `TEST-PANELU-${Date.now()}`;
    const naLiscie = () => [...document.querySelectorAll('#lista-obserwacji li')]
      .find((li) => li.textContent.includes(znacznik));

    // --- zapis przy awarii ---
    ustaw('zapis-kolejka', 'trwa');
    await api('api/_awaria', { wlacz: true });
    pola[0].selectedIndex = 0;
    pola[1].value = '2';
    pola[2].value = znacznik;
    form.requestSubmit();
    for (let i = 0; i < 50 && !naLiscie(); i++) await czekaj(100);
    await czekaj(500);
    const wpisy = await kolejkaZBazy();
    const wKolejce = wpisy?.some((w) => w.miejsce === znacznik);
    const idWKolejce = wpisy?.find((w) => w.miejsce === znacznik)?.id;
    const li = naLiscie();
    const oczekuje = li?.dataset.status === 'oczekuje';
    ustaw('zapis-kolejka', wKolejce && oczekuje ? 'ok' : 'blad',
      wpisy === null ? 'Brak bazy „ptasi-dziennik” z magazynem „kolejka”.'
        : !wKolejce ? 'Obserwacja nie trafiła do kolejki w IndexedDB.'
          : !li ? 'Obserwacji nie widać na liście.'
            : !oczekuje ? 'Element listy nie ma data-status="oczekuje".' : '');

    // Sprawdzane, gdy coś czeka w kolejce
    let tagi = [];
    let powodSync = '';
    if (!reg || !('sync' in reg)) {
      powodSync = 'Ta przeglądarka nie obsługuje Background Sync (działa w Chrome i Edge).';
    } else {
      try { tagi = await reg.sync.getTags(); } catch (err) { powodSync = `Przeglądarka: ${err.message}`; }
    }
    ustaw('b-sync', tagi.length ? 'ok' : 'blad', tagi.length ? `tagi: ${tagi.join(', ')}` : powodSync);
    const licznik = document.getElementById('licznik-kolejki')?.textContent || '';
    ustaw('b-licznik', /\d/.test(licznik) ? 'ok' : 'blad', licznik);

    // --- synchronizacja ---
    ustaw('zapis-sync', 'trwa');
    await api('api/_awaria', { wlacz: false });
    window.dispatchEvent(new Event('online'));
    let naSerwerze = 0;
    for (let i = 0; i < 30; i++) {
      await czekaj(200);
      try { naSerwerze = (await pobierzListe()).filter((o) => o.miejsce === znacznik).length; } catch { naSerwerze = 0; }
      if (naSerwerze) break;
    }
    await czekaj(500);
    const poWyslaniu = await kolejkaZBazy();
    const zostalo = poWyslaniu?.some((w) => w.miejsce === znacznik);
    ustaw('zapis-sync', naSerwerze && !zostalo ? 'ok' : 'blad',
      !naSerwerze ? 'Obserwacja nie dotarła na serwer po zdarzeniu online.'
        : zostalo ? 'Wysłano, ale obserwacja nadal jest w kolejce.' : '');

    // --- duplikaty ---
    ustaw('zapis-duplikaty', 'trwa');
    window.dispatchEvent(new Event('online'));
    await czekaj(1500);
    let kopie = [];
    try { kopie = (await pobierzListe()).filter((o) => o.miejsce === znacznik); } catch { kopie = []; }
    const toSamoId = kopie.length === 1 && idWKolejce && kopie[0].id === idWKolejce;
    ustaw('zapis-duplikaty', toSamoId ? 'ok' : 'blad',
      kopie.length !== 1 ? `Na serwerze ${kopie.length} kopii obserwacji testowej.`
        : !toSamoId ? 'Serwer nadał obserwacji inne id niż w kolejce – wyślij jej własne id.' : '');
  }

  // ---------- Wyświetlanie ----------
  const panel = document.getElementById('panel');
  panel.innerHTML = `
    <div class="panel-glowa">
      <h2>Panel testów</h2>
      <button id="btn-testy" type="button">Uruchom testy</button>
    </div>
    <div class="postep" role="progressbar" aria-valuemin="0" aria-valuemax="${WYMAGANE.length}" aria-valuenow="0">
      <div class="postep-pasek"></div>
    </div>
    <p class="postep-tekst">Kliknij „Uruchom testy”. Panel na chwilę „wyłączy sieć”, spowolni ją i zasymuluje awarię serwera.</p>
    <div class="sukces" hidden></div>
    <div class="poziomy"></div>`;
  const przycisk = panel.querySelector('#btn-testy');
  przycisk.addEventListener('click', uruchom);

  const ETYKIETY = { ok: 'OK', blad: 'BŁĄD', trwa: 'TEST…' };
  function rysuj() {
    const kontener = panel.querySelector('.poziomy');
    kontener.innerHTML = '';
    for (const poziom of POZIOMY) {
      const sekcja = document.createElement('section');
      sekcja.className = 'poziom' + (poziom.bonus ? ' bonus' : '');
      sekcja.innerHTML = '<h3></h3><ul></ul>';
      sekcja.querySelector('h3').textContent = poziom.nazwa;
      for (const [id, tytul, podpowiedz] of poziom.testy) {
        const w = wyniki[id];
        const li = document.createElement('li');
        li.className = `test ${w ? w.status : ''}`;
        li.innerHTML = '<span class="znacznik"></span><div><p class="tytul"></p><p class="opis"></p></div>';
        li.querySelector('.znacznik').textContent = w ? ETYKIETY[w.status] : '—';
        li.querySelector('.tytul').textContent = tytul;
        const opis = w?.status === 'blad' ? [w.opis, `Podpowiedź: ${podpowiedz}`].filter(Boolean).join(' ') : (w?.opis || '');
        if (opis) li.querySelector('.opis').textContent = opis; else li.querySelector('.opis').remove();
        sekcja.querySelector('ul').append(li);
      }
      kontener.append(sekcja);
    }
    const zaliczone = WYMAGANE.filter((id) => wyniki[id]?.status === 'ok').length;
    panel.querySelector('.postep-pasek').style.width = `${Math.round((zaliczone / WYMAGANE.length) * 100)}%`;
    panel.querySelector('.postep').setAttribute('aria-valuenow', String(zaliczone));
    if (Object.keys(wyniki).length) {
      panel.querySelector('.postep-tekst').textContent = `Zaliczone testy: ${zaliczone} z ${WYMAGANE.length}`;
    }
    const sukces = panel.querySelector('.sukces');
    const koniec = !przycisk.disabled && zaliczone === WYMAGANE.length;
    sukces.hidden = !koniec;
    if (koniec) {
      const bonusy = POZIOMY.find((p) => p.bonus).testy.filter(([id]) => wyniki[id]?.status === 'ok').length;
      sukces.innerHTML = '<p class="sukces-tytul">Aplikacja jest offline-first!</p><p></p>';
      sukces.querySelectorAll('p')[1].textContent =
        `Wszystkie testy zaliczone, bonusy: ${bonusy}/3. Zrób zrzut ekranu – ${new Date().toLocaleString('pl-PL')}.`;
    }
  }
  rysuj();
})();
