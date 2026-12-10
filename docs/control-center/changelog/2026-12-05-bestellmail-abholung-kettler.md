## 2026-12-05 · Bestellmail: Kettler-Weg mit Abholung beim Lieferanten statt Lieferung an den Kettler

- **Geändert:** Für gekettelte Maßteppiche bat die Bestellmail den Lieferanten bisher immer, an unseren Kettelservice
  zu liefern. Hat ein Lieferant jetzt einen Abholort in den Stammdaten (`ware.kettlerAbholort`, z. B. seine
  Niederlassung in unserer Nähe), bestellt die Mail zur Abholung: „zur Abholung – bitte nicht liefern“, der Abholort
  statt der Anschrift des Kettlers, die Bitte um Bescheid, sobald die Ware bereitliegt, und im Betreff „Abholung
  <Ort>“. Wir holen ab und bringen die Ware selbst zum Kettler – das spart Fracht und Mindermenge. Zuschnittmaß,
  „nicht ketteln“ und Kommission bleiben wie bisher. Lieferanten ohne Abholort und alle anderen Lieferziele sind
  unverändert.
- **Geändert:** Nach dem Bestellen steht an der Position „Bestellt · Abholung <Ort>, dann zum Kettler“ statt
  „unterwegs zum Kettler“; der nächste Schritt im Verlauf heißt „Lieferant stellt die Ware zur Abholung bereit (<Ort>)
  – abholen und zum Kettler bringen“, das Band im Einkauf zählt „Ware beim Lieferanten abholen (für Kettler)“, und der
  Bestellmail-Dialog nennt die Abholung in Kopf und Hinweis. Vor der Änderung bestellte Positionen bleiben, wie sie
  bestellt wurden.
- **Technik:** Der Server schreibt den Abholort beim Schritt „bestellt“ aus den Stammdaten des Lieferanten an den
  Eintrag (`abholort`, nie aus dem Browser); gelesen wird er nur über `kettlerAbholort()` in `lib/lieferweg.mjs` und
  gilt nur mit dem Vermerk `kettler`. Lieferziel und Vermerk bleiben `kettler` – kein neuer Weg, kein neuer Schritt.
  Die Kostenrechnung wertet den Abholort wie den bisherigen Schalter `kosten.abholungZumKettler`; der Schalter ohne
  Abholort steht als Hinweis bei den Stammdaten-Fehlern, weil die Mail dann noch liefern ließe. Der Hinweis „Zwei
  Lieferungen“ zählt eine Abholung nicht mehr als Lieferung.
- **Review:** Vier Blickwinkel mit Gegenprüfung (Mail und Stammdaten, Vermerk und Server, Oberfläche, Kosten/Tests/Doku).
  Ein Befund bestätigt und mit Test behoben: Hatte ein Lieferant einen Abholort, aber keine Kostensätze, meldete die
  Kostenrechnung „Lieferkosten nicht hinterlegt“, obwohl nichts geliefert wird. Vier weitere Meldungen widerlegt
  (bestehendes Verhalten des Kettler-Wegs bzw. reine Wortfragen).
- **Getestet:** `operations/tests/lieferanten.test.mjs` (Wortlaut Sie/Du, Betreff, keine Kettler-Anschrift, andere
  Ziele unverändert, Stammdatenprüfung), `auftragsstatus.test.mjs` (Abholort gehört zum Weg), `auftragsverlauf.test.mjs`
  (nächster Schritt), `bestellwarnung.test.mjs` (Kosten, „Zwei Lieferungen“), `docs/ai-dashboard/tests/kettler-abholung.test.mjs`
  (Standtext, Dialog, Rechnungshinweis), `zeitleiste-api.test.mjs` (Server schreibt den Abholort aus den Stammdaten).
  `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Der Abholort ist freier Text aus den privaten Stammdaten; die Anschrift der Niederlassung kennt
  der Lieferant selbst. Wann die Ware bereitliegt, sagt der Lieferant (Auftragsbestätigung bzw. Bescheid) – eine
  eigene Erinnerung „jetzt abholen“ gibt es noch nicht. Die Fahrt zur Abholung ist in der Kostenrechnung nicht
  eingerechnet. Die Ablauf-Ansicht führt bestellte Abhol-Positionen wie jede Kettler-Ware weiter unter „Unterwegs“,
  und der Knopf im Verlauf heißt weiter „Ware ist angekommen“ (gemeint: beim Kettler abgeholt).
- **Nächste Stufe:** Erste Abhol-Bestellungen abwarten; danach entscheiden, ob „abholbereit“ ein eigener Stand mit
  Erinnerung werden soll.
