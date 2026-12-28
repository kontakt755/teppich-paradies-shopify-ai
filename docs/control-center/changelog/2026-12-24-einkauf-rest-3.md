## 2026-12-24 · „AB prüfen…“ rät nach einem Abruffehler nicht mehr, Menüzahl mit Stornos von Anfang an

- **Geaendert:** War der Einkaufsstand einmal nicht lesbar, lädt der Dialog zur Auftragsbestätigung (auch „Bestelldaten“ und
  „Lieferant angefragt“) ihn neu, statt mit einem geratenen Lieferweg zu öffnen; geht das nicht, kommt eine Meldung. Die Menüzahl
  „Bestellungen“ zählt offene Stornos auch dann sofort mit, wenn man bei „Noch zu schneiden“ einsteigt. AB-Abgleich (Schalter
  bleibt aus): Eine Bestellung mit abweichender Auftragsbestätigung steht auf „Heute“ ganz oben statt hinter den fünf sichtbaren.
- **Getestet:** `npm test`, jeder Punkt mit Rückbau-Nachweis; dazu Tests für gesperrte Service-Anfragen und fremde Sperrdateien.
  Browser mit erfundenen Daten bei 390 und 1440 px: ohne Schalter „Heute“ und „Bestellungen“ unverändert.
- **Risiken/Annahmen:** Seiten, die Bestellungen laden, holen einmal zusätzlich die Belege (nur mit Recht auf den Einkauf).
- **Nächste Stufe:** keine.
