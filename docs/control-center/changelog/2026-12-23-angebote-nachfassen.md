## 2026-12-23 · Angebote nachfassen je Kunde, Stand der Service-Anfragen aus Lexware und verkauf@

- **Geaendert:**
  - Kunden › Angebote heißt oben „Angebote nachfassen“: je Kunde eine Zeile mit dem höchsten offenen Lexware-Angebot
    (Beispiel aus dem Bestand: 116 Angebote bei 87 Kunden), Alter, Betrag brutto wie im Angebot, Knöpfe
    „Anrufen“, „E-Mail vorbereiten“ (fertiger Text im eigenen Mailprogramm, nichts wird automatisch gesendet) und
    die Vermerke „Angerufen“, „Kunde meldet sich“, „Kein Interesse“. Fällig ab 7 und 14 Tagen (vorher 5/12);
    Angebote über 60 Tage stehen gesammelt unter „entscheiden: anrufen oder abschreiben“. In Lexware ändert sich nichts.
  - Service-Anfragen bekommen „Angebot“ und „Gewonnen“ automatisch aus Lexware (Treffer nur über E-Mail oder Telefon,
    nur vorwärts, bei Mehrdeutigkeit „Bitte prüfen“), und „Kontaktiert“ jetzt auch für Antworten aus verkauf@.
    Beides läuft alle 30 Minuten im Dienst, nicht mehr nur bei offener Laden-Ansicht.
  - Lexware-Routine: legt zusätzlich Kontakt-ID, angenommene Angebote (nur Kennungen) und je Kontakt E-Mail/Telefon ab.
  - Wer sie sieht: Inhaber und Mitarbeiter, beide mit Betrag und Vermerk-Knöpfen (Entscheidung Inhaber 23.12.2026,
    „Mitarbeiter, mit Beträgen“). Rolle „lesen“ sieht die Liste nicht (403). Die Abschlussquote über der Liste
    und alles andere zu Lexware (Zahl auf „Heute“, Angebotsnummern an Service-Anfragen) bleibt beim Inhaber.
  - Neu: `nachfassFaelligZahl()` für eine spätere Zahl „Nachfassen fällig“ auf Heute/Laden (noch nicht eingehängt).
- **Getestet:**
  - Neue Tests `operations/tests/service-lexware.test.mjs` (gewonnener Fall wird „Gewonnen“, Telefon-Treffer, nur
    vorwärts, mehrdeutig), `service-kontaktiert.test.mjs` (verkauf@ am selben Tag, ohne Gmail und ohne Laden-Ansicht),
    `lexware-angebote.test.mjs`, `docs/ai-dashboard/tests/angebote-nachfassen.test.mjs` (je Kunde zusammengefasst,
    Vermerk bleibt nach Neuladen, Mitarbeiter sieht Liste und genauen Betrag und darf vermerken, ohne Abschlussquote,
    „lesen“ 403), `lexware-rollen.test.mjs`, `rollen-freigabe.test.mjs`.
  - `npm run dashboard:test`, `npm test`, `dashboard:pruefen` mit erfundenen Daten bei 1440/390/360 px ohne Überlauf;
    Klickstrecke gegen die Prüf-Instanz: „Kunde meldet sich“ → „Heute anrufen“ 8 → 7, Vermerk nach Neuladen sichtbar.
- **Risiken/Annahmen:**
  - Ohne geänderte Routine fehlen Kontakt-IDs und Kontaktdaten: dann bleibt der Service-Abgleich mit Lexware leer
    und die Liste zeigt „In Lexware öffnen“ statt Telefon/E-Mail. Jeder Lauf holt höchstens 40 neue Kontakte.
  - Der Wortlaut der vorbereiteten Mail ist ein Vorschlag und muss vom Inhaber freigegeben werden.
- **Naechste Stufe:**
  - Zahl „Nachfassen fällig“ auf Heute bzw. in der Laden-Ansicht einhängen, sobald die laufende Arbeit dort fertig ist.
