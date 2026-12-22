## 2026-12-22 · Übliche Lieferzeit gilt nur für Ware, überall gleich

- **Geändert:** `warteAmpel` kennt die Art (`art: 'muster'`): Muster ignorieren die hinterlegte Lieferzeit und bleiben bei gelb 7 / rot 14 Tagen (Inhaber 22.12.2026). Dieselbe Regel nutzen Bestellliste („Je Auftrag“), „Heute“ (Lage und „Nachhaken“-Karten) und die Lieferantenkarten; „Heute“ bekommt dafür die Lieferanten-Stammdaten als Quelle.
- **Getestet:** neuer Test `lieferzeit-nur-ware.test.mjs` (Ware im Plan, Muster gelb, Bestellliste = Heute = Lieferantenkarte; ohne die Änderung rot), `npm run -s pruefen`.
- **Risiken/Annahmen:** Der Telegram-Nachlauf (`operations/lib/bestell-nachlauf.mjs`) kennt die Stammdaten nicht und rechnet weiter mit 7/14.
- **Nächste Stufe:** Werte je Lieferant in die Stammdaten eintragen (Werkbank w-569, w-751).
