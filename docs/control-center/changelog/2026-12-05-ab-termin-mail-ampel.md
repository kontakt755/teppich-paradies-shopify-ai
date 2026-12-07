## 2026-12-05 · Liefertermin per Klick an den Kunden senden, Ampel ruhig bis zum AB-Termin

- **Geändert:** Im Dialog „Liefertermin an den Kunden“ gibt es jetzt „Jetzt per E-Mail senden“: der Text lässt sich
  vorher anpassen, nach einer Rückfrage geht genau diese Mail vom Firmenpostfach an die Adresse der Bestellung, und
  im Verlauf steht, wer wann welchen Termin mitgeteilt hat. Von selbst geht weiterhin nichts raus. Kopieren und
  „Im Mailprogramm öffnen“ bleiben.
- **Geändert:** Nennt die Auftragsbestätigung einen Termin, bleibt die Bestellung ruhig – kein „Nachhaken“, kein
  „Überfällig“ –, bis die Ware danach da sein sollte (bei Versand ab Werk plus Laufzeit: Paket 3, Spedition 6 Tage).
  Ist der Tag vorbei und die Ware fehlt, zählt wieder die übliche Wartezeit; der Tooltip nennt den Tag. Der nächste
  Schritt im Verlauf sagt „Im Plan – laut Auftragsbestätigung bis … erwartet“.
- **Schutz beim Senden:** Empfänger nur aus den Bestelldaten (nie aus dem Browser), nur mit Termin, kein Platzhalter,
  Rolle „lesen“ darf nicht. In der ersten Woche geht eine Blindkopie ans Büro, wie beim Muster-Nachfassen.
  Nichts doppelt: gesperrt ist, was der Kunde zuletzt bekommen hat (eigenes Protokoll
  `nachfassen/liefertermin-versand.json`, „sendet“ vor dem Senden, in der täglichen Sicherung; auch ein von Hand
  gesetzter Vermerk sperrt). Verglichen wird je Termin – nach einer Teillieferung geht der unveränderte Rest nicht
  noch einmal raus. Ein abgelaufener Termin wird per Klick nicht mehr gesendet. Antwortet der Mailserver nach der
  Übergabe nicht, bleibt der Termin gesperrt („unklar, ob die Mail rausging“) statt ein zweites Mal zu senden.
- **Review:** 9 Befunde behoben, je mit Test – u. a. doppelte Mail nach Teillieferung, zurückkehrender
  Termin, abgelaufener Termin, unklarer Ausgang beim Mailserver, zwei Sendungen zur selben Zeit, Protokoll in der
  Sicherung, „Im Mailprogramm öffnen“ nahm den alten Text, rotes Alter in „Wartet auf andere“ trotz Termin,
  „Termin vorbei“ zu früh bei Versand ab Werk.
- **Technik:** `POST /api/kunden/liefertermin-senden` (`kundenLieferterminSenden`), Text und Vermerk rechnen Browser
  und Server mit derselben Funktion (`terminNachricht`). `warteAmpel` kennt `abTermin`, `abBis`, `abVorbei`;
  `abErwartetBis` und `LAUFZEIT_TAGE` liegen in `lib/ab-termin.mjs`.
- **Getestet:** `docs/ai-dashboard/tests/liefertermin-mail-api.test.mjs` (Versand über eine SMTP-Attrappe: Text,
  Empfänger, Vermerk, kein zweites Mal, Postfach lehnt ab, Route in der write-Liste), ergänzt in `ampel.test.mjs`,
  `ab-termin.test.mjs`, `todos.test.mjs`, `bestellungen-arbeitsfilter.test.mjs`, `text-dialog.test.mjs`,
  `operations/tests/auftragsverlauf.test.mjs`, `operations/tests/smtp.test.mjs`, `operations/tests/sicherung.test.mjs`.
  `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Die Laufzeit ab Werk ist eine Schätzung. Rot „Termin vorbei“ gibt es weiter nur für den
  unter „AB prüfen“ bestätigten Termin; ein gelesener Termin fällt nach Ablauf auf die übliche Wartezeit zurück.
  Die Terminnachricht ist eine Auskunft zur Bestellung und achtet deshalb nicht auf die Abmeldeliste des
  Muster-Nachfassens. Der Vergleich „schon mitgeteilt“ läuft über den Wortlaut der Termine, nicht je Position:
  Rückt eine Position auf genau den Termin, den der Kunde für eine andere schon kennt, gilt er als mitgeteilt.
- **Nächste Stufe:** Erfahrung aus den ersten echten Terminmails abwarten (Kopie ans Büro in der ersten Woche); danach
  entscheiden, ob Wortlaut oder Laufzeit-Annahmen angepasst werden.
