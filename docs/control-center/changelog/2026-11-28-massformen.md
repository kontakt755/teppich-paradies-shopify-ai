## 2026-11-28 · Weitere Teppichformen: Anfragen kommen an, Packhilfe rechnet nichts Falsches

- **Geändert:** Formular-Mails des Maß-Konfigurators werden jetzt bei jeder Form als Service-Anfrage angelegt (auch Halbrund, Sechseck, Organische Form usw., wenn ein Produkt sie nur auf Anfrage anbietet), nicht nur bei „Schablone“ und „Skizze“. „Rechteck“ zählt nur mit der Kennung des Konfigurators. In der Packhilfe gibt es „Andere Form“: für Halbrund, Dreieck usw. werden keine Fläche, kein Gewicht und keine Packmaße berechnet, die Ansicht sagt das.
- **Getestet:** neue Tests zuerst rot, dann grün (`docs/ai-dashboard/tests/serviceanfragen.test.mjs`, `docs/ai-dashboard/tests/packhilfe.test.mjs`), `dashboard:test`, `pruefen`.
- **Risiken/Annahmen:** Die neuen Formen sind noch an keinem Produkt eingestellt; eine echte Mail mit neuer Form lag noch nicht im Postfach. Der Dienst übernimmt sie erst nach dem Merge.
- **Nächste Stufe:** keine.
