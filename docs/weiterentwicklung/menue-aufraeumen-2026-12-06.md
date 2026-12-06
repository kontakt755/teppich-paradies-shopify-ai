# Menü aufräumen (Audit 2026-12-06) – Plan, noch nicht ausgeführt

Quelle: Audit global 2026-12-06 (Punkte 6, 7, 8, 9). Das Theme ist angepasst
(gleich hohe Karten, Pfeil neben dem Titel, keine Silbentrennung). Die
**Inhalte** des Menübaums bleiben unverändert, bis der Inhaber den Plan
freigibt. Umbau nur mit `scripts/menue-umbau.mjs` (Plan mit `"entfernen"`,
danach `--pruefen`), Ablauf wie in `hauptmenue-umbau-2026-10.md`. Dieser PR
führt das Skript nicht aus.

## Zu entfernen oder zu ändern

1. **Vinylboden**: Chip-Gruppen „Holz / Stein / Fischgrät“ stehen dreimal und
   danach nochmals unter „Nach Optik“. Nur eine Gruppe „Nach Optik“ behalten,
   die drei Wiederholungen unter `entfernen` eintragen. Kartenkurztexte
   kürzen („Extra flach. Dauerhaft verklebt.“ -> „Extra flach, verklebt“).
2. **Zubehör & Leisten**: „Kleber & Fixierung“ steht als Unterpunkt von
   „Bodenleisten“ und als eigene Karte. Den Unterpunkt entfernen. Unterlisten
   unter „Profile“ (Übergangsprofile, Abschlussprofile) in eigene Karten
   oder ganz entfernen, damit alle Karten ohne Unterliste gleich hoch sind.
3. **Verlegung & Service**: Karten „Für Firmenkunden“ und „Firmen- &
   Mengenangebot“ zeigen dasselbe Foto -> eines der beiden zusammenlegen oder
   eigenes Bild setzen. „Kontakt“ nutzt ein Telefon-Symbol statt Foto (Absicht,
   bleibt). Zwölf Karten sind viel: „Kettelservice“ und „Firmen- &
   Mengenangebot“ bekommen einen Kurztext (Kachelblock `_tp-menu-kachel`).
4. **Teppichboden**: Spalte „Marken“ hat nur zwei Einträge (Vorwerk, JAB
   Anstoetz) – entweder ergänzen oder die Spalte in „Preisklasse“ einhängen.
5. **Duplikate prüfen** (Abgleich mit `menu:guard`): doppelte Chips und
   doppelte Fotos je Hauptpunkt in einer Liste sammeln, bevor entfernt wird;
   jede Entfernung mit `_titel` im Plan belegen.

## Ablauf bei Freigabe

1. Plan `domains/shopify/menue-aufraeumen-2026-12.json` aus dem aktuellen
   `main-menu` ableiten (nur `entfernen`, keine neuen IDs).
2. `node scripts/menue-umbau.mjs --pruefen` (Trockenlauf), Ergebnis prüfen.
3. Erst nach Freigabe mit Schreiben ausführen, danach `npm run menu:guard`.
