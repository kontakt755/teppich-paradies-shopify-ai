## 2026-12-16 · GPS-Fahrten: täglicher Abruf vorbereitet (#1451)

- **Geändert:** Neuer Mac-Dienst `fahrten` holt die Fahrten des Vortags nur lesend aus dem GPS-Portal und legt sie privat ab. Klappt der Abruf nicht, erscheint auf „Heute“ eine Störung statt falscher Zahlen. Noch keine Anzeige der Fahrten. Der Dienst ist noch nicht eingeschaltet.
- **Getestet:** `operations/tests/fahrten.test.mjs`, `npm run -s pruefen`; Gegenprobe mit dem Portal an zwei Tagen: Kilometer −0,80 % und −0,44 %, Fahrzeit −1,84 % und +0,14 %.
- **Risiken/Annahmen:** Die Schnittstelle des Portals ist nicht öffentlich dokumentiert. Spritkosten bleiben leer, bis Tankstellen-Schlüssel und Verbrauch vorliegen.
- **Nächste Stufe:** Fahrten den Aufträgen zuordnen.
