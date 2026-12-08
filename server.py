#!/usr/bin/env python3
"""
Serwer „Ptasi Dziennik” – NIE EDYTUJ.

Serwuje pliki aplikacji i proste API:
  GET  /api/obserwacje          lista obserwacji
  POST /api/obserwacje          dodaje obserwację (JSON); ten sam "id" drugi raz = brak duplikatu
  POST /api/_awaria             {"wlacz": true|false} – symulacja awarii serwera (503) dla panelu testów
  POST /api/_sprzataj           usuwa obserwacje testowe panelu

Uruchomienie:  python server.py        (port 8080)
               python server.py 9000   (inny port)
"""
import json
import sys
import threading
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

KATALOG = Path(__file__).resolve().parent
PLIK_DANYCH = KATALOG / "dane-serwera.json"
blokada = threading.Lock()
stan = {"awaria": False}

POCZATKOWE = [
    {"id": "start-1", "gatunek": "bogatka", "liczba": 2, "miejsce": "Park Śląski",
     "data": "2026-11-20T08:15:00Z"},
    {"id": "start-2", "gatunek": "rudzik", "liczba": 1, "miejsce": "Ogród za akademikiem",
     "data": "2026-11-21T14:40:00Z"},
    {"id": "start-3", "gatunek": "kos", "liczba": 3, "miejsce": "Las Kabacki",
     "data": "2026-11-22T07:05:00Z"},
]


def wczytaj():
    if not PLIK_DANYCH.exists():
        zapisz(POCZATKOWE)
    return json.loads(PLIK_DANYCH.read_text(encoding="utf-8"))


def zapisz(lista):
    PLIK_DANYCH.write_text(json.dumps(lista, ensure_ascii=False, indent=2), encoding="utf-8")


class Obsluga(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
        ".js": "text/javascript",
        ".json": "application/json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(KATALOG), **kwargs)

    # Pliki statyczne: przeglądarka zawsze pyta serwer o nowszą wersję
    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if self.path.startswith("/api/"):
            sys.stderr.write("[api] " + (fmt % args) + "\n")

    def _json(self, kod, dane):
        tresc = json.dumps(dane, ensure_ascii=False).encode("utf-8")
        self.send_response(kod)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(tresc)))
        self.end_headers()
        self.wfile.write(tresc)

    def _cialo(self):
        dlugosc = int(self.headers.get("Content-Length") or 0)
        if not dlugosc:
            return {}
        return json.loads(self.rfile.read(dlugosc).decode("utf-8"))

    def do_GET(self):
        if self.path.split("?")[0] == "/api/obserwacje":
            with blokada:
                lista = wczytaj()
            lista.sort(key=lambda o: o.get("data", ""), reverse=True)
            return self._json(200, lista)
        if self.path.startswith("/api/"):
            return self._json(404, {"blad": "Nie ma takiego adresu API"})
        return super().do_GET()

    def do_POST(self):
        sciezka = self.path.split("?")[0]
        try:
            cialo = self._cialo()
        except (ValueError, UnicodeDecodeError):
            return self._json(400, {"blad": "Niepoprawny JSON"})

        if sciezka == "/api/_awaria":
            stan["awaria"] = bool(cialo.get("wlacz"))
            return self._json(200, {"awaria": stan["awaria"]})

        if sciezka == "/api/_sprzataj":
            with blokada:
                lista = [o for o in wczytaj() if not str(o.get("miejsce", "")).startswith("TEST-PANELU")]
                zapisz(lista)
            return self._json(200, {"ok": True})

        if sciezka == "/api/obserwacje":
            if stan["awaria"]:
                return self._json(503, {"blad": "Serwer chwilowo niedostępny (symulacja awarii)"})
            brakuje = [k for k in ("gatunek", "liczba", "miejsce") if k not in cialo]
            if brakuje:
                return self._json(400, {"blad": f"Brakuje pól: {', '.join(brakuje)}"})
            with blokada:
                lista = wczytaj()
                ident = cialo.get("id")
                if ident and any(o.get("id") == ident for o in lista):
                    # Idempotencja: ta sama obserwacja wysłana drugi raz nie tworzy duplikatu
                    return self._json(200, next(o for o in lista if o.get("id") == ident))
                nowa = {
                    "id": ident or f"srv-{datetime.now(timezone.utc).timestamp():.6f}",
                    "gatunek": cialo["gatunek"],
                    "liczba": cialo["liczba"],
                    "miejsce": cialo["miejsce"],
                    "data": cialo.get("data") or datetime.now(timezone.utc).isoformat(),
                }
                lista.append(nowa)
                zapisz(lista)
            return self._json(201, nowa)

        return self._json(404, {"blad": "Nie ma takiego adresu API"})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    print(f"Ptasi Dziennik: http://localhost:{port}  (Ctrl+C – zatrzymanie)")
    ThreadingHTTPServer(("", port), Obsluga).serve_forever()
