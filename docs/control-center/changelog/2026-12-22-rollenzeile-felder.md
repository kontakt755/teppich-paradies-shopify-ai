## 2026-12-22 · Teppich aus einer Restrolle bleibt lesbar, auch bei vielen Produktfeldern

- **Geändert:** Der Bestellabruf liest je Produkt höchstens 20 `custom`-Felder. Hat eine Rolle oder ihr Teppich mehr,
  konnte eines der vier Pflichtfelder (Rollenbreite, Bezug zur Rolle, Richtung, Restlänge) fehlen, und die Position
  stand als unlesbar im Einkauf. Die vier Felder werden jetzt einzeln nachgelesen (Befund aus dem Review zu #3185, w-672).
- **Technik:** Nur in der kleinen Zusatzabfrage `FESTPREIS_QUELLEN_QUERY`, die ausschließlich bei Festpreis-Zeilen läuft.
  `ORDERS_QUERY` bleibt unverändert, weil dort schon ein kleiner Zusatz die Seitengröße halbiert hat (06.11.).
- **Getestet:** neuer Test mit 20 fremden Feldern samt Gegenprobe, `npm run -s pruefen`.
- **Risiken/Annahmen:** Der Verkauf aus Restrollen als Bundle ist weiter nicht eingeschaltet; an einer echten Bestellung ist die Änderung deshalb nicht geprüft.
- **Nächste Stufe:** Einschalten nur nach eigener Freigabe.
