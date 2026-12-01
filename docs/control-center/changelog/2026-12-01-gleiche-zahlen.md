## 2026-12-01 · Gleiche Sache, gleiche Zahl: Packstation, Kontrollfälle, nächster Schritt, Alter, Testanfragen

- **Geändert:** „Heute“ zählt Umschläge wie die Reiter der Packstation – reiner Direktversand steht nicht mehr unter
  „zu klären“. „Waren“, „Muster“, „Waren und Muster“ und „Heute“ zählen Kontrollfälle nach einer Regel
  („Waren und Muster“ ist beides zusammen). Liegt Ware bei uns, nennen die Warenbestellungen denselben Schritt wie
  „Von uns abschicken“ und „Laden“ (zuschneiden, packen, verschicken). „Heute“ und „Laden“ zählen das Alter gleich:
  vor dem Zuschnitt „Kunde wartet …“, danach „Liegt seit … hier“ ab Zuschnitt bzw. Eingang. Die Warenbestellungen
  auf „Heute“ sagen „bestellt vor … Tagen“. Eigene Probeanfragen („TEST …“, „Anzeige (test)“) stehen nicht mehr in
  To-dos, Zählern und Auswertung, sondern unter Service-Anfragen im Filter „Test“.
- **Getestet:** `npm run -s dashboard:test` (neu: `anzeige-widersprueche.test.mjs`), `npm run -s dashboard:pruefen`
  (Heute, Laden, Bestellungen, Packstation, Service bei 390 und 1440 px) und Gegenprobe der Zähler an der Datenkopie.
- **Risiken/Annahmen:** Reine Anzeige, keine gespeicherten Daten geändert. In „Laden“ wird gepackte Ware jetzt ab
  Zuschnitt bzw. Eingang gezählt (vorher ab dem Packen) und ist dadurch früher rot. Testanfragen werden nur an
  großgeschriebenem „TEST“ am Namensanfang oder an der Herkunft „Anzeige (test)“ erkannt.
- **Nächste Stufe:** keine.
