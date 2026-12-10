## 2026-12-05 · Lieferzeit laut Auftragsbestätigung an der Bestellung, Abgleich mit dem Shop

- **Geändert:** Was die Auftragsbestätigung (AB) des Lieferanten zur Lieferung sagt, steht jetzt an der Bestellung –
  für die Auskunft am Telefon. Kunden › Bestellungen zeigt unter dem Stand z. B. „Laut AB: Versand ab Werk ca. Ende
  KW 51 (bis 18.12.) · UPS Standard“, der Verlauf nennt es am Schritt „Ware beim Lieferanten bestellt“, der Einkauf
  im Text der Position. Dahinter steht klein der Abgleich mit der Lieferzeit auf der Produktseite („Shop: 4–6 Wochen –
  passt“); braucht die AB länger, steht es gelb da und es gibt ein To-do „Lieferzeit im Shop prüfen“ (Website, nur in
  den ersten 14 Tagen nach Eingang der AB). Neuer Knopf „Liefertermin an Kunden…“ an der aufgeklappten Bestellung:
  fertiger Text aus der AB zum Kopieren oder fürs Mailprogramm (mehrere Artikel mit demselben Termin in einem Satz),
  „Als mitgeteilt vermerken“ schreibt eine Notiz in den Verlauf; der Haken am Knopf gilt nur für den mitgeteilten
  Termin. Gesendet wird nichts automatisch. Ein Termin ohne geprüfte AB (Wareneingang) heißt „Termin bestätigt“.
- **Erkennung:** `lib/ab-termin.mjs` liest aus AB-Mail und AB-PDF den Termin (Datum, Kalenderwoche auch mit
  Tabellenabstand, „KW 51.2026“, „Anfang/Mitte/Ende“), ob er den Versand ab Werk, die Anlieferung oder die Abholung
  meint, die Versandart aus der beschrifteten Zeile und Zustellhinweise (keine Ankündigung, Annahme nötig, keine
  Ablage). Wunschtermine, zwei widersprüchliche Termine, ein knapp verpasster Termin ohne Jahr und das Datum hinter
  „laut Bestellung vom …“ ergeben nichts. Gespeichert wird nur diese feste Form
  (`lieferangaben` am Beleg, `belegvermerke.ab.angaben` an der Position), nie der PDF-Text. Unsere Bestellnummer wird
  im PDF jetzt auch aus „Komm.: 1234 Name“ gelesen.
- **Nachlesen:** Das PDF einer AB wird 30 Tage lang nachgelesen (vorher 7), jede Mail höchstens dreimal gesucht.
  `npm run -s belege -- pdf-angaben --tage 60 --max 80` holt ältere ABs von Hand nach. Eine AB darf vor dem Klick
  „Bestellt“ liegen, wenn sie nach der Kundenbestellung kam und die Position nie zurückgesetzt wurde – bestellt wird
  oft per Mail und erst Tage später eingetragen. Rechnung und Versandmeldung bleiben streng.
- **Auswertung:** `npm run -s belege -- lieferzeiten` zeigt je Produkt alle ABs mit Termin gegen die heutige
  Lieferzeit im Shop (auch schon gelieferte Ware), „PRÜFEN“ zuerst. Nur Produkte und Bestellnummern.
- **Getestet:** `docs/ai-dashboard/tests/ab-termin.test.mjs`, `lieferzeit-abgleich.test.mjs`, ergänzt in
  `belegvermerke.test.mjs` (beide Ordner), `todos.test.mjs`, `operations/tests/auftragsverlauf.test.mjs`. Abgleich
  alt gegen neu an echten AB-Texten von 19 Lieferanten (keine Verschlechterung). Probelauf auf einer Kopie der
  Betriebsdaten: 150 ABs nachgelesen, 124 mit Termin; der Anlassfall trägt Termin, Versandart und Shop-Abgleich.
  Review mit 17 Prüfern: 13 bestätigte Befunde behoben, je mit Test. `npm run -s pruefen`, `npm test`.
- **Risiken/Annahmen:** Der Termin der AB bleibt ein Vorschlag – bestätigt wird er weiter nur unter „AB prüfen“; der
  Dienst setzt keinen Schritt und schickt bei einer AB keine Mail. Die Ankunft beim Kunden ist geschätzt (ab Werk
  plus 3 Tage Paket bzw. 6 Tage Spedition; kommt die Ware erst zu uns, 3 Tage dazu), verglichen wird mit dem
  heutigen Shop-Text – was beim Kauf dort stand, ist nicht gespeichert. „Länger“ gilt erst ab 4 Tagen über der Spanne.
- **Nächste Stufe:** Wortlaut der Kundennachricht nach Rückmeldung des Inhabers; ob sie per Klick aus dem Dashboard
  gesendet werden soll, entscheidet der Inhaber.
