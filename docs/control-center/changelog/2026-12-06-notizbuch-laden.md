## 2026-12-06 · Freigabe-Liste: Notizen des Inhabers an den Laden

- **Geändert:** Neue Quelle in der Freigabe-Liste: „Notiz vom Inhaber an den Laden“. Der Inhaber schreibt oder
  spricht dem Sekretär-Bot „Laden: …“ oder „… gib das an den Laden“; die Karte zeigt den Text, ist abhakbar und für
  Mitarbeiter sichtbar. Keine Zeile im Quellenstand (die Quelle hat keinen Lauf, Stille ist normal). Alles andere
  aus dem neuen privaten Notizbuch (Notiz, Aufgabe, Erinnerung) bleibt nur auf dem Mac und erscheint nie hier.
- **Getestet:** `operations/tests/notizbuch.test.mjs` (Erkennen, Zeiten, Ablage 600/700, Takt, Abholer, Laden-Karte
  für Mitarbeiter), `freigabe-liste.test.mjs` angepasst, `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Der Text der Laden-Karte stammt vom Inhaber selbst und wird gekürzt (300 Zeichen), aber
  nicht bereinigt – er soll Namen enthalten dürfen, sonst weiß der Laden nicht, worum es geht.
- **Nächste Stufe:** Messung der Freigabe-Liste um den 17.12.2026 zeigt, ob der Laden die Karten abhakt.
