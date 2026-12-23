## 2026-12-23 · Ladenpost: „Antwort vorschlagen“ mit belegten Fakten (Baustein, ausgeschaltet)

- **Geaendert:**
  - Neuer Baustein „Antwort vorschlagen“ (löst den Entwurfs-PR #3484 ab). Er ist **aus**, bis im Privatordner
    `ladenpost-ki.json` mit `{"aktiv": true}` liegt. Ohne Schalter bleibt die Ladenpost genau wie bisher.
  - Mit Schalter: Claude bekommt eine Faktenlage je Vorgang (Öffnungs- und Sondertage, Versandgrenze und Betriebspause aus
    den Theme-Einstellungen, passende Auskünfte aus dem Shop, freigegebenes Lexikon, Anschrift/Telefon aus dem Wissen des
    Ladens, Bestell- und Lieferstand aus der Kundenakte, Notizen am Vorgang). Danach prüft ein festes Programm (kein zweiter
    KI-Aufruf) jeden Betrag, jedes Datum, jede Zeit- und Lieferangabe, jede Zusage, jeden Produktnamen, jede Bestell-,
    Artikel- und Telefonnummer, jeden Code und jeden fremden Link gegen Stichworte und Fakten. Nicht Belegtes wird
    „[… prüfen: Stelle]“; fehlende Angaben schreibt Claude als Lücke „[…]“. Beides sperrt das Senden.
  - Schreibfenster: Knopf „Antwort vorschlagen“, Kennzeichnung „Vorschlag von Claude“, Liste „Bitte prüfen“, „Vorschlag
    verwerfen“. Eigener Text wird nie ersetzt (Rückfrage, Vorschlag darunter). Anwalt/Widerruf: kein Vorschlag; Spam: kein
    Vorschlag; Reklamation: Hinweis „keine Zusagen“; Anweisungen an eine KI in der Mail: Hinweis und Sperrvermerk.
  - Sendeweg: die einzige Änderung ist, dass auch „[…]“ das Senden sperrt (`offenerPlatzhalter`).
- **Getestet:**
  - `operations/tests/ladenpost-ki.test.mjs` (61 Tests, davon 46 Fälle aus `operations/tests/fixtures/ladenpost-ki-faelle.mjs`
    mit Attrappe) und `docs/ai-dashboard/tests/ladenpost-ki.test.mjs` (9 Tests: Schalter aus unverändert, Schalter an,
    kein Aufruf ohne Klick, Server und Ansicht sperren „[…]“, eigener Text bleibt).
  - `node operations/scripts/ladenpost-ki-bewertung.mjs --echt --nur …`: Stichprobe mit der echten KI, nur erfundene Mails.
- **Risiken/Annahmen:**
  - Der Abgleich ist wortgleich, nicht sinngemäß; lieber zu viel markiert. Nicht deutsche Vorschläge werden als Ganzes
    gesperrt, weil die Wortlisten dort nicht greifen.
  - Einschalten entscheidet der Inhaber (offene Frage q-chat-12: Kundenmails über das vorhandene Abo).
- **Nächste Stufe:**
  - Probetag mit Schalter an, Rückmeldung, welche Markierungen stören.
