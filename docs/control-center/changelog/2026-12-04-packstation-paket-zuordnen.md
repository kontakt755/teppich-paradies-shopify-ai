## 2026-12-04 · Packstation: ganzes Lieferantenpaket auf einmal zuordnen

- **Geaendert:** Reiter „Muster kommt an“ hat ein Feld „Ganzes Paket auf einmal“ (Text oder Diktat, z. B. „Princessa 3S57, 3S58, Astro 764“). Neue Aktion `zuordnen` in `POST /api/kunden/muster-packen`: ordnet jede Farbnummer über Lieferantenname (`vorher.produktname`/`kollektion`) oder Shopname (`etikett.serie`) und Farbnummer ohne führende Nullen genau einem offenen Muster zu und hakt es ab. Mehrdeutiges wird nur gezeigt, Muster ohne offenen Umschlag bekommen den Vorschlag „ins Musterlager“. Je Umschlag: vollständig oder was fehlt; ein Klick druckt für alle vollständigen Umschläge Aufkleber, Adresse (Niimbot) und Begleitblatt. „Gepackt“ (verschickt mit Kundenmail) bleibt der eigene Klick.

- **Getestet:** `tests/packstation-zuordnen.test.mjs` (Zerlegen, Zuordnen, mehrdeutig, schon eingelegt, API mit Rolle „lesen“ 403, nichts gepackt). Klickstrecke gegen die Datenkopie: 4 Muster diktiert → 4 abgehakt, 1 Umschlag vollständig, Druckdialog und Begleitblatt-Tab offen; 390 px ohne Überlauf.

- **Risiken/Annahmen:** Dasselbe Muster in zwei Umschlägen gilt als mehrdeutig und wird nicht abgehakt. Ein Name ohne Nummer wird nicht zugeordnet.

- **Nächste Stufe:** Mehrdeutige Treffer direkt im Ergebnis per Knopf einem Umschlag zuweisen.
