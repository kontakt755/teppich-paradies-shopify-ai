## 2026-12-17 · Antwort-Entwürfe zweimal am Tag statt stündlich

- **Geändert:** Der Lauf `postfach-entwuerfe` startet Mo–Sa in zwei Blöcken vor dem 8- und dem 14-Uhr-Bericht
  (7:05, 7:30, 7:55 und 13:05, 13:30, 13:55 Uhr), vorher stündlich. Drei Starts je Block, weil ein Lauf höchstens
  15 Verläufe schafft und an starken Tagen über 80 Mails kommen; ohne neue Mail startet Claude nicht.
- **Überwachung:** `stummNachMin` 300 → 480, sonst wäre die normale Pause ein Alarm. Gilt auch für die
  Standzeile der Freigabe-Liste.
- **Grund:** 14 Tage Messung: 130 KI-Läufe für 13 Entwürfe, keiner unverändert gesendet (Entscheidung Benutzer 17.12.2026, w-577).
- **Getestet:** neuer Test zu Takt und Überwachung, `npm run -s pruefen`.
- **Risiken/Annahmen:** Kundenmails vom Nachmittag haben erst am nächsten Morgen einen Entwurf.
- **Nächste Stufe:** keine.
