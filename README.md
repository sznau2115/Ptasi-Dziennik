# Misja: Ptasi Dziennik offline-first

## Działająca aplikacja

**https://ptasi-dziennik-4umu.onrender.com/**

Wdrożenie: Render (Web Service, Python). Start: `python server.py $PORT` – konfiguracja w `render.yaml`.
Darmowy plan usypia usługę po kilkunastu minutach bez ruchu; pierwsze wejście może trwać do minuty.

**Ptasi Dziennik** to aplikacja do notowania obserwacji ptaków w terenie. Problem: w lesie
nie ma zasięgu, a aplikacja działa **tylko z internetem**. Bez sieci nie otwiera się, nie pokazuje
obserwacji, a nowa obserwacja zapisana przy awarii po prostu przepada.

Twoje zadanie: zrobić z niej aplikację **offline-first**. Postęp sprawdza **Panel testów** na dole strony:
symuluje brak sieci, wolne łącze i awarię serwera, a potem sprawdza, jak zachował się Twój kod.
Cel: **14 z 14** i komunikat „Aplikacja jest offline-first!”.

## Start

Aplikacja ma własny mały serwer z API (`server.py`, sam Python, bez instalowania czegokolwiek):

```bash
cd ptasi-dziennik
python server.py
```

Otwórz http://localhost:8080 w **Chrome** lub **Edge**.

Ustaw w DevTools (F12) → **Application** → **Service workers** opcję **Update on reload** –
wtedy każda zmiana w `sw.js` zadziała po zwykłym odświeżeniu strony.

## Zasady

- Pracujesz w dwóch plikach: **`sw.js`** i **`js/app.js`**. Znajdziesz w nich komentarze **TODO 1–10**.
- **Nie edytuj** `js/panel-testow.js`, `js/db.js`, `server.py` ani bloków **„NIE USUWAJ”** w `sw.js`
  (pozwalają panelowi symulować brak sieci).
- W `sw.js` używaj zwykłego `fetch()` – panel i tak „wyłączy” go podczas testów.
- Po każdej zmianie odśwież stronę i kliknij **Uruchom testy**.

## Poziomy

| Poziom | Testy | TODO | Czego się nauczysz |
|--------|-------|------|--------------------|
| 1 · Powłoka aplikacji | SW kontroluje stronę, app shell w cache, start offline, strona offline.html | 1, 2, 4 | precache, nawigacja offline |
| 2 · Zarządzanie cache | wersje w nazwach, sprzątanie starej wersji, limit obrazków, obrazek zastępczy | 1, 3, 4, 5 | wersjonowanie, activate, limity, fallbacki |
| 3 · Dane z API | dane offline, świeże dane online, odpowiedź przy wolnej sieci < 4 s | 4, 6 | network first z limitem czasu |
| 4 · Zapis offline | kolejka w IndexedDB, wysyłka po powrocie sieci, brak duplikatów | 7–10 | kolejka „outbox”, synchronizacja, idempotencja |
| Bonus | Background Sync, licznik oczekujących, zajętość pamięci | BONUS | API przeglądarki do pracy w tle i pamięci |

Panel przy każdym błędzie pisze, co poszło nie tak, i daje podpowiedź. Idź od poziomu 1 –
bez app shell w cache kolejne testy nie mają szans.

## Moduł kolejkaDB (gotowy, w `js/db.js`)

```js
await kolejkaDB.dodaj(obserwacja);   // obiekt MUSI mieć pole id
const lista = await kolejkaDB.wszystkie();
await kolejkaDB.usun(id);
```

W Service Workerze (bonus) wczytasz go przez `importScripts('./js/db.js')`.

## Sprawdź też ręcznie

Panel symuluje sieć, ale prawdziwy test też jest ważny:

1. DevTools → **Network** → **Offline** (albo zatrzymaj `server.py` przez Ctrl+C).
2. Odśwież stronę – aplikacja ma się otworzyć z listą obserwacji.
3. Dodaj obserwację – ma się pojawić jako „oczekuje na wysłanie”.
4. Włącz sieć (uruchom serwer) – obserwacja ma zostać wysłana sama.

## Gdy coś nie działa

- Konsola strony i konsola Service Workera (Application → Service workers → link przy `sw.js`).
- Application → **Cache storage** – co naprawdę jest w Twoich cache.
- Application → **IndexedDB** → `ptasi-dziennik` → `kolejka`.
- Pełny reset: Application → **Storage** → **Clear site data**.
- Dane serwera w pliku `dane-serwera.json` – usuń go, by wrócić do danych startowych.

## Do oddania

- [ ] Zrzut ekranu panelu z komunikatem „Aplikacja jest offline-first!”
- [ ] Pliki `sw.js` i `js/app.js`
- [ ] Odpowiedzi (2–3 zdania każda): dlaczego dla API wybrałeś network first, a dla obrazków cache first?
  Co by się stało bez stałego `id` obserwacji?
