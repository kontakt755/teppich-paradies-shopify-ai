## 2026-11-30 · Zwei KI-Routinen laufen als Skript im Datenstand-Dienst

- **Geaendert:** Der Dienst `net.teppich-paradies.datenstand` meldet neue, entfernte und im Status gewechselte Produkte, baut `bestelluebersicht.html` neu und schreibt montags ab 8 Uhr die Musterkunden-Liste (`npm run musterkunden:liste`, nur lesend, Ausgabe nur im Privatordner). Er ersetzt damit die App-Aufgaben `shop-zahlen-export` und `musterkunden-liste-montag` (w-415, w-417 Teil 1). Im Nachziehen-Abschnitt der Liste stehen jetzt auch 4–13 Tage alte Versände älterer Bestellungen.
- **Getestet:** `operations/tests/musterkunden.test.mjs`, `datenstand-nacharbeit.test.mjs`, `npm run -s pruefen`; Probelauf gegen Shopify (lesend), Vergleich mit der Liste der App-Aufgabe vom selben Tag.
- **Risiken/Annahmen:** Die Liste kommt als Mac-Mitteilung, nicht mehr als Datei in einem Chat. Gleicher voller Name zählt als dieselbe Person und wird unter „Hinweise“ ausgewiesen.
- **Naechste Stufe:** w-417 Teil 2 (Lexware-Angebote) braucht einen eigenen API-Schlüssel.
