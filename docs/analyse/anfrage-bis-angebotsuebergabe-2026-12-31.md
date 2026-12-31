# Von der Anfrage bis zur Angebotsübergabe: wo Kunden verloren gehen (31.12.2026)

**Stand:** Die Befunde 1, 2 und 3 sind behoben (Changelog 2026-12-31), 4 bis 9 sind offen. Tabelle und Vorschläge
beschreiben den Stand davor.

Lokale Analyse am Code von `main` (`9f5619dd4`), nur mit erfundenen Daten, ohne Netz und Mails.

Tests: `operations/tests/anfrage-bis-angebot-verlust.test.mjs`. Die offenen Befunde stehen dort als `todo`-Tests mit
dem Soll; sie schlagen heute fehl, ohne den Lauf rot zu machen. Wer einen Befund behebt, streicht das `todo`.

## Weg

Formular-Mail → stündlicher Postfach-Lauf → `serviceanfragen.json` (Musterberatung: `rueckrufe.json`) → Bearbeitung im
Control Center → „Kontaktiert“ aus Gesendet → Angebot in Lexware → Abruf nach `offen.json` → Status „Angebot“/„Gewonnen“
und Liste „Angebote nachfassen“ mit Vermerken in `nachfass.json`.

## Befunde

Reihenfolge der Behebung: 3, 1 und 2 (Kundendaten gehen verloren) sind erledigt, dann 5 und 6 (Kunde verschwindet aus der
Liste), dann 8, 7, 4 und 9.

| Nr. | Art | Was passiert | Stelle |
|---|---|---|---|
| 1 | Zuordnung | Zweite Anfrage desselben Kunden binnen 7 Tagen wird verworfen, auch bei anderer Leistung und wenn die erste schon „Verloren“ ist. Die Mail gilt danach als geprüft, der Text steht nirgends. | `operations/scripts/serviceanfragen.mjs:87` |
| 2 | parallel | Trifft eine Musterberatung ein, während jemand einen Rückruf abhakt, überschreibt der Klick den neuen Rückruf. Die Mail gilt als geprüft und kommt nie wieder. | `operations/lib/rueckrufe.mjs:123`, `:180` |
| 3 | parallel | „Bearbeiten“ schickt immer alle Felder. Speichert jemand einen älteren Dialog, fallen Status und Notiz des Kollegen auf den alten Stand zurück („Termin“ → „Neu“, Notiz leer). | `docs/ai-dashboard/ansichten/kunden/serviceanfragen.mjs:246` |
| 4 | ausbleibende Antwort | Jede Mail an den Kunden zählt als Antwort, auch eine Rechnung. Die Anfrage wird „Kontaktiert“ und verliert ihre Frist. | `operations/lib/service-kontaktiert.mjs:31` |
| 5 | Zuordnung | Das angenommene Angebot des vorigen Auftrags setzt eine neue Anfrage auf „Gewonnen“, wenn es höchstens drei Tage älter ist. Sie verschwindet unbeantwortet. | `operations/lib/service-lexware.mjs:56`, `:61` |
| 6 | Zuordnung | Ein neues Angebot, das erst nach der Annahme des vorigen entstand, wird 31 Tage lang als „Variante angenommen“ ausgeblendet und nie nachgefasst. | `docs/ai-dashboard/lib/angebote-nachfassen.mjs:136` |
| 7 | Zuordnung | Ersetzt ein neues Angebot das alte, sind Wiedervorlage, Zuständiger und Notiz weg: Sie hängen an der alten Angebots-ID. | `scripts/dashboard-api.mjs:6852` |
| 8 | Abbruch | Scheitert eine Folgeseite des Lexware-Abrufs, wird sie still übersprungen. Ihre offenen Angebote verschwinden aus der Liste, das Skript meldet Erfolg. | `operations/lib/lexware-angebote.mjs:49` |
| 9 | Abbruch | Ein Angebotsentwurf, der nie fertiggestellt wurde, fällt beim Ablegen weg. Niemand sieht, dass der Kunde noch kein Angebot hat. | `operations/lib/lexware-angebote.mjs:54` |

## Lösungsvorschläge

1. Nur überspringen, wenn die ähnliche Anfrage noch offen ist und dieselbe Leistung hat. Sonst neu anlegen. Auch beim
   Überspringen den neuen Text an die Notiz hängen, wie es die Rückrufe schon tun.
2. `setzeStatus()` und `rueckrufAusMailAnlegen()` unter `mitDateisperre()` stellen. „Gesperrt“ darf die Mail nicht als
   geprüft merken (Vorbild: `ServiceanfragenGesperrt`).
3. Nur geänderte Felder schicken, wie `geaenderteFelder()` bei den Angeboten. Sicherer zusätzlich: `aktualisiertAm`
   mitschicken, bei Abweichung im selben Feld 409.
4. Den Filter `BELEGVERSAND` aus dem Angebots-Abgleich mitbenutzen. Der Weg über kontakt@ (`gesendetAn`) liefert heute
   keinen Betreff und müsste ihn im Speicher prüfen.
5. Den Vorlauf von drei Tagen streichen, wenn derselbe Kunde vorher schon eine Anfrage hatte. Entsteht das Angebot des
   ersten Auftrags erst nach der zweiten Anfrage, reicht das nicht: dann „Bitte prüfen“ statt „Gewonnen“.
6. Nicht als Variante werten, wenn `angenommenAm` vor dem Angebotsdatum liegt. `angenommenAm` ist das Änderungsdatum
   aus Lexware; liegt es durch eine spätere Änderung danach, bleibt das Angebot wie heute ausgeblendet.
7. `kontaktId` im Vermerk mitspeichern und den Vermerk am neuen Angebot desselben Kontakts zeigen, solange das alte
   fehlt. Alte Vermerke ohne `kontaktId` bleiben unzugeordnet.
8. Eine Seite ohne `quotations` lehnt den ganzen Abruf ab, der alte Stand bleibt. Reicht die Routine nur die erste Seite
   weiter, merkt das Skript nichts: dafür die Gesamtzahl aus Lexware mitgeben und vergleichen.
9. Entwürfe getrennt ablegen (Kennung, Datum, Kontakt) und ab zwei Tagen als „Entwurf nicht verschickt“ zeigen. Offen
   ist, ob der Abruf Entwürfe heute überhaupt mitliefert.

**Gegenprobe:** In einer Wegwerfkopie mit einfachen Fassungen dieser Lösungen wurden alle neun Tests grün. Von 162
vorhandenen Tests rund um Anfragen, Rückrufe und Angebote liefen 161; einer braucht einen lokalen Port, den die
Sandbox sperrt.

## Was schon trägt

- Abbruch mitten im Stapel: Nach der Reparatur kommt jede Anfrage genau einmal an (neuer Test). Bis dahin hält eine
  beschädigte `rueckrufe.json` auch die Service-Anfragen dahinter auf.
- Zwei Schreiber und Sperre bei `serviceanfragen.json`, Statuswechsel während des Postfach-Abrufs, gestörte Postfächer
  und „Kunde wartet auf uns“ sind durch vorhandene Tests gedeckt.

## Bewusste Regeln mit Restrisiko (kein Test, Entscheidung des Inhabers)

- „Kontaktiert“, „Termin“ und „Angebot“ haben im Control Center keine Frist (#1631). Antwortet der Kunde vor dem Angebot
  oder meldet sich niemand mehr, fällt das dort nicht auf.
- „Gesprochen“ ab Tag 14 lässt ein Angebot bis Tag 61 ruhen, wenn keine Wiedervorlage gesetzt ist
  (`angebote-nachfassen.mjs:95`). Vorschlag: nach 14 Tagen Ruhe wieder fällig, wie bei „Kunde meldet sich“.
- Nachrichten von der Kontaktseite ohne Leistungswort („Bitte Angebot für 40 m²“) bleiben nur im Postfach.
- Befund 5 und der verkauf@-Weg von Befund 4 wirken nur mit eingeschaltetem `serviceAbgleich` (Standard aus). Der
  kontakt@-Weg läuft auch mit offener Laden-Ansicht. Vor dem Einschalten 4 und 5 beheben.
