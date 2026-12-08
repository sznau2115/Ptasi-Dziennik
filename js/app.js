// =========================================================
//  app.js – Ptasi Dziennik
//  Offline-first: kolejka w IndexedDB, wysyłka po powrocie sieci,
//  stałe id (brak duplikatów), Background Sync, licznik, pamięć.
// =========================================================

const $ = (sel) => document.querySelector(sel);
let gatunkiPoId = {};

// ---------- 1. Service Worker ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((err) => console.error('[app] Błąd rejestracji SW:', err));
}

// ---------- 2. Status sieci ----------
function pokazStatus() {
  const el = $('#status-sieci');
  el.textContent = navigator.onLine ? 'online' : 'offline';
  el.className = `znaczek ${navigator.onLine ? 'online' : 'offline'}`;
}
window.addEventListener('online', pokazStatus);
window.addEventListener('offline', pokazStatus);
pokazStatus();

function komunikat(tekst, typ = '') {
  const el = $('#komunikat');
  el.textContent = tekst;
  el.className = `komunikat ${typ}`;
}

// ---------- 3. Gatunki (atlas + lista wyboru) ----------
async function wczytajGatunki() {
  const res = await fetch('data/gatunki.json');
  const gatunki = await res.json();
  gatunkiPoId = Object.fromEntries(gatunki.map((g) => [g.id, g]));

  $('#gatunek').innerHTML = gatunki
    .map((g) => `<option value="${g.id}">${g.nazwa}</option>`).join('');

  const atlas = $('#gatunki');
  atlas.innerHTML = '';
  for (const g of gatunki) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<img src="${g.obrazek}" alt="" loading="lazy"><figcaption></figcaption>`;
    fig.querySelector('figcaption').innerHTML = `${g.nazwa}<i>${g.lacina}</i>`;
    atlas.append(fig);
  }
}

// ---------- 4. Obserwacje ----------
async function wczytajObserwacje() {
  let zSerwera = [];
  try {
    const res = await fetch('api/obserwacje');
    zSerwera = await res.json();
    $('#ostatnia-aktualizacja').textContent = res.headers.get('X-Z-Cache')
      ? 'Brak połączenia – pokazuję ostatnio zapisane dane.'
      : `Zaktualizowano: ${new Date().toLocaleTimeString('pl-PL')}`;
  } catch {
    $('#ostatnia-aktualizacja').textContent = 'Nie udało się pobrać obserwacji.';
  }

  // TODO 8: obserwacje oczekujące z kolejki
  let oczekujace = [];
  try {
    oczekujace = await kolejkaDB.wszystkie();
  } catch (err) {
    console.error('[app] Nie można odczytać kolejki:', err);
  }

  rysujObserwacje(zSerwera, oczekujace);
  pokazPamiec();
}

// Rysuje listę: najpierw oczekujące (data-status="oczekuje"), potem te z serwera
function rysujObserwacje(zSerwera, oczekujace) {
  const lista = $('#lista-obserwacji');
  lista.innerHTML = '';
  const idSerwera = new Set(zSerwera.map((o) => o.id));
  const wszystkie = [
    ...oczekujace.filter((o) => !idSerwera.has(o.id)).map((o) => ({ ...o, oczekuje: true })),
    ...zSerwera,
  ];
  for (const o of wszystkie) {
    const g = gatunkiPoId[o.gatunek];
    const li = document.createElement('li');
    li.dataset.status = o.oczekuje ? 'oczekuje' : 'wyslana';
    li.innerHTML = `<img src="${g ? g.obrazek : 'img/zastepczy.svg'}" alt="">
      <div><strong></strong><div class="szczegoly"></div></div>
      ${o.oczekuje ? '<span class="stan">oczekuje na wysłanie</span>' : ''}`;
    li.querySelector('strong').textContent = `${g ? g.nazwa : o.gatunek} × ${o.liczba}`;
    li.querySelector('.szczegoly').textContent =
      `${o.miejsce} · ${new Date(o.data).toLocaleString('pl-PL')}`;
    lista.append(li);
  }

  // BONUS: licznik oczekujących
  const ileOczekuje = wszystkie.filter((o) => o.oczekuje).length;
  $('#licznik-kolejki').textContent =
    ileOczekuje ? `${ileOczekuje} oczekuje na wysłanie` : '';
}

// ---------- 5. Zapis obserwacji ----------
$('#formularz').addEventListener('submit', async (e) => {
  e.preventDefault();
  const obserwacja = {
    id: crypto.randomUUID(), // TODO 10: stałe id nadane przy zapisie
    gatunek: $('#gatunek').value,
    liczba: Number($('#liczba').value),
    miejsce: $('#miejsce').value.trim(),
    data: new Date().toISOString(),
  };
  const przycisk = e.submitter || $('#formularz button');
  przycisk.disabled = true;
  try {
    await wyslij(obserwacja);
    komunikat('Zapisano obserwację.', 'ok');
  } catch {
    // TODO 7: do kolejki zamiast porzucenia
    try {
      await kolejkaDB.dodaj(obserwacja);
      komunikat('Brak połączenia – obserwacja zostanie wysłana później.', 'ok');
      zaplanujSync();
    } catch (err) {
      console.error('[app] Nie udało się dodać do kolejki:', err);
      komunikat('Nie udało się zapisać obserwacji.', 'blad');
    }
  } finally {
    przycisk.disabled = false;
  }
  $('#miejsce').value = '';
  await wczytajObserwacje();
});

async function wyslij(obserwacja) {
  const res = await fetch('api/obserwacje', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(obserwacja),
  });
  if (!res.ok) throw new Error(`Serwer odpowiedział ${res.status}`);
  return res.json();
}

// TODO 9: wysyłanie kolejki
let wysylkaTrwa = false;

async function wyslijKolejke() {
  if (wysylkaTrwa) return; // nie wysyłaj dwa razy naraz
  wysylkaTrwa = true;
  try {
    const lista = await kolejkaDB.wszystkie();
    for (const o of lista) {
      await wyslij(o); // błąd przerywa pętlę
      await kolejkaDB.usun(o.id);
    }
  } catch (err) {
    console.warn('[app] Wysyłka kolejki przerwana:', err);
  } finally {
    wysylkaTrwa = false;
  }
  await wczytajObserwacje();
}

window.addEventListener('online', wyslijKolejke);

// BONUS: Background Sync
async function zaplanujSync() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('sync' in reg) await reg.sync.register('wyslij-kolejke');
  } catch (err) {
    console.warn('[app] Background Sync niedostępny:', err);
  }
}

// BONUS: zajętość pamięci
async function pokazPamiec() {
  if (!navigator.storage?.estimate) return;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    const mb = (n) => (n / 1024 / 1024).toFixed(1);
    $('#pamiec').textContent = `Zajęte: ${mb(usage)} MB z ${mb(quota)} MB`;
  } catch (err) {
    console.warn('[app] Nie udało się odczytać pamięci:', err);
  }
}

// ---------- Start ----------
(async () => {
  try {
    await wczytajGatunki();
  } catch {
    komunikat('Nie udało się wczytać listy gatunków.', 'blad');
  }
  await wczytajObserwacje();
  if (navigator.onLine) wyslijKolejke();
})();
