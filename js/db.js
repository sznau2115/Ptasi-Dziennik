// =========================================================
//  db.js – kolejka obserwacji czekających na wysłanie (IndexedDB)
//  Gotowe do użycia: na stronie (window.kolejkaDB)
//  i w Service Workerze (importScripts('./js/db.js') → self.kolejkaDB).
// =========================================================

var kolejkaDB = (() => {
  const NAZWA_BAZY = 'ptasi-dziennik';
  const WERSJA_BAZY = 1;
  const MAGAZYN = 'kolejka';

  // Otwiera bazę; przy pierwszym uruchomieniu tworzy magazyn „kolejka” (klucz: id)
  function otworz() {
    return new Promise((ok, blad) => {
      const zadanie = indexedDB.open(NAZWA_BAZY, WERSJA_BAZY);
      zadanie.onupgradeneeded = () => {
        zadanie.result.createObjectStore(MAGAZYN, { keyPath: 'id' });
      };
      zadanie.onsuccess = () => ok(zadanie.result);
      zadanie.onerror = () => blad(zadanie.error);
    });
  }

  // Wykonuje jedną operację na magazynie i zwraca jej wynik
  async function operacja(tryb, wykonaj) {
    const baza = await otworz();
    return new Promise((ok, blad) => {
      const tx = baza.transaction(MAGAZYN, tryb);
      const zadanie = wykonaj(tx.objectStore(MAGAZYN));
      tx.oncomplete = () => { baza.close(); ok(zadanie.result); };
      tx.onerror = () => { baza.close(); blad(tx.error); };
    });
  }

  return {
    /** Dodaje (lub nadpisuje) obserwację w kolejce. Obiekt musi mieć pole id. */
    dodaj: (obserwacja) => operacja('readwrite', (m) => m.put(obserwacja)),
    /** Zwraca tablicę wszystkich obserwacji w kolejce. */
    wszystkie: () => operacja('readonly', (m) => m.getAll()),
    /** Usuwa obserwację o podanym id z kolejki. */
    usun: (id) => operacja('readwrite', (m) => m.delete(id)),
  };
})();
