## 2026-12-08 · Sekretär: Geburtstage am Tag selbst

- **Geaendert:** Geburtstage meldet der Bot am Tag selbst mit einer Zeile („Heute Geburtstag: Mama (wird 55).“), auch sonntags ab 9 Uhr; das Alter kommt aus dem Geburtsjahr in Klammern. Kein Vortag mehr bei Geburtstagen (Inhaber 08.12.: „ein Tag vorher bringt eigentlich nichts“). 5 Tage vorher mit Ideen nur noch bei Partnerin/Partner und Kindern. Hochzeitstag, Valentinstag und andere Anlässe unverändert (5 Tage und 1 Tag vorher, wegen Blumen-Vorbestellung).
- **Getestet:** `node --test operations/tests/sekretaer-privat-warten-montage.test.mjs` (12 von 12, neuer Test für Tag selbst, Sonntag, Alter, kein Vortag, Vorlauf nur Kinder/Partnerin), `npm run -s pruefen`.
- **Risiken/Annahmen:** Vorlauf hängt am Wort im Namen (Frau, Tochter, Sohn, Kind …); andere Geburtstage nur am Tag selbst.
- **Nächste Stufe:** Nach den ersten echten Geburtstagen prüfen, ob 9 Uhr passt.
