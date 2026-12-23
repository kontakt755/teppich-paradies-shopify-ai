## 2026-12-23 · Ladenpost: „Antwort vorschlagen“ mit belegten Fakten (Baustein, ausgeschaltet)

- **Geaendert:**
  - Neuer Baustein „Antwort vorschlagen“ (löst den Entwurfs-PR #3484 ab). Er ist **aus**, bis im Privatordner
    `ladenpost-ki.json` mit `{"aktiv": true}` liegt. Ohne Schalter bleibt die Ladenpost genau wie bisher.
  - Mit Schalter: Claude bekommt eine Faktenlage je Vorgang (Öffnungs- und Sondertage, Versandgrenze und Betriebspause aus
    den Theme-Einstellungen, passende Auskünfte aus dem Shop, freigegebenes Lexikon, Anschrift/Telefon aus dem Wissen des
    Ladens, Bestell- und Lieferstand aus der Kundenakte). Notizen und Vermerke am Vorgang gehen nie an die KI und belegen
    nichts; telefonische Absprachen trägt der Mitarbeiter als Stichwort ein. Danach prüft ein festes Programm (kein zweiter KI-Aufruf) den Vorschlag auf bekannte Muster:
    Zahlen und Zahlwörter, Daten, Feiertage und Zeitwörter, Liefer- und Kostenaussagen, Umtausch- und Kulanzzusagen,
    Produktnamen, Farben, Material und Eigenschaften, Filialen, Einsatzorte und Zahlarten, Bestell-, Artikel- und
    Telefonnummern, Codes, Links und Lieferantennamen (aus den Stammdaten zur Laufzeit). Was nicht wörtlich in Stichworten oder Fakten
    steht oder deren Richtung umkehrt (z. B. „geöffnet“ an einem geschlossenen Tag), wird „[… prüfen: Stelle]“; fehlende
    Angaben werden die Lücke „[… eintragen]“. Beides sperrt das Senden. Das fängt bekannte Muster ab, keine
    Vollständigkeit: der Mitarbeiter prüft jeden Vorschlag selbst.
  - Schreibfenster: Knopf „Antwort vorschlagen“, Kennzeichnung „Vorschlag von Claude“, Liste „Bitte prüfen“, „Vorschlag
    verwerfen“. Eigener Text wird nie ersetzt (Rückfrage, Vorschlag darunter). Anwalt/Widerruf: kein Vorschlag; Spam: kein
    Vorschlag; Reklamation: Hinweis „keine Zusagen“; Anweisungen an eine KI in der Mail: Hinweis und Sperrvermerk.
  - Senden bei Text aus einem Vorschlag: Pflicht-Haken „Zusagen, Termine, Preise und Produktangaben habe ich selbst
    geprüft“ über „Senden“ (Änderungen lassen ihn stehen, ein neuer Vorschlag setzt ihn zurück), und Lücken in jeder
    Schreibweise („am …“, „___“, „<Datum>“, „[…]“, „XX.XX.“) sperren. Ansicht und Server prüfen gleich
    (`docs/ai-dashboard/lib/ladenpost-ki-senden.mjs`). Ohne Vorschlag im Text und mit Schalter aus: Sendeweg wie bisher,
    ein von Hand getipptes „[…]“ oder „[...]“ sperrt nichts.
- **Getestet:**
  - `operations/tests/ladenpost-ki.test.mjs` (46 Fälle aus `operations/tests/fixtures/ladenpost-ki-faelle.mjs` mit
    Attrappe), `operations/tests/ladenpost-ki-gegenbeispiele.test.mjs` (die 56 Gegenbeispiele der unabhängigen Prüfung,
    alle markiert; Richtung, keine Notizen im Prompt, Lieferantennamen, Bestellnummer, Zitat, Kurzfassung),
    `operations/tests/ladenpost-ki-runde2.test.mjs` (zweite Prüfrunde: 28 Durchrutscher markiert, von 30 harmlosen Sätzen
    nur der gewollte Termin aus einer Notiz) und
    `docs/ai-dashboard/tests/ladenpost-ki.test.mjs` (Schalter aus unverändert, Schalter an, kein Aufruf ohne Klick,
    Lücke sperrt, von Hand getipptes „[...]“ nicht, eigener Text bleibt, zweimal vorschlagen, Pflicht-Haken und Lücken
    in Ansicht und Server).
  - `node operations/scripts/ladenpost-ki-bewertung.mjs --echt --nur …`: Stichprobe mit der echten KI, nur erfundene Mails.
- **Risiken/Annahmen:**
  - Der Abgleich ist wortgleich, nicht sinngemäß; lieber zu viel markiert. Umschreibungen ohne Zahl oder Stichwort
    (z. B. „das wird schon“) erkennt er nicht. Nicht deutsche Vorschläge werden als Ganzes
    gesperrt, weil die Wortlisten dort nicht greifen.
  - Einschalten entscheidet der Inhaber (offene Frage q-chat-12: Kundenmails über das vorhandene Abo).
- **Nächste Stufe:**
  - Probetag mit Schalter an, Rückmeldung, welche Markierungen stören.
