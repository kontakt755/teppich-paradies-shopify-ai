## 2026-12-24 · Versand: kein zweiter Speditionsauftrag, wenn der Portalstand unklar ist

- **Geaendert:** Ist die Konfiguration oder das Journal des Speditionsportals nicht lesbar, legte der Dienst einen Auftrag als
  Mail-Entwurf an, obwohl die Sendung schon im Portal liegen konnte. Jetzt entsteht dann kein Entwurf, und die Karte unter
  Einkauf → Versand zeigt statt des Auftragstexts: „Unklar, ob die Sendung schon im GEL-Portal angelegt ist – bitte im Portal
  nachsehen. Solange wird kein Auftrag vorbereitet.“ Dasselbe gilt, wenn die Konfiguration verschwindet, nachdem schon
  Sendungen hochgeladen wurden.
- **Getestet:** `docs/ai-dashboard/tests/gel-doppelauftrag.test.mjs` (Fehler vorher nachgestellt, erfundene Daten) und
  `versand-vorbereiten-ansicht.test.mjs`.
- **Risiken/Annahmen:** Schalter aus oder Portal nie eingerichtet gilt als klar: Dort entsteht der Entwurf wie bisher.
- **Naechste Stufe:** Fehlt die Telefonnummer, entsteht der Entwurf auch bei gesunder Konfiguration, und nach dem Nachtragen
  legt der Dienst die Sendung zusätzlich im Portal an.
