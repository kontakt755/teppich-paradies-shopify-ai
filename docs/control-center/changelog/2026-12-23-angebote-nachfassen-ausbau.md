## 2026-12-23 · Angebote nachfassen: Kunde wartet auf uns oben, Erledigtes ausgeblendet, Reihenfolge nach Nutzen

- **Geaendert:**
  - Ganz oben „Heute anrufen – die N wichtigsten“ (höchstens fünf Karten): zuerst Kunden, die geschrieben haben und
    seitdem nichts von uns bekamen („Kunde hat am … geschrieben – seitdem kam nichts von uns“, rote Kante), dann die
    fälligen nach Nutzen (Chance × Betrag). Der Rest liegt eingeklappt darunter.
  - Erledigtes wird automatisch ausgeblendet, je Angebot mit Grund und aufklappbar: Variante desselben Kunden
    angenommen, Termin im Kalender (Inhaber: Termin heißt angenommen), Rechnung gestellt (sobald der Abruf sie
    mitliefert), Ergebnis „Beauftragt“/„Abgesagt“. In Lexware ändert sich nichts.
  - Chance hoch/mittel/gering als feste, nachvollziehbare Regel (kein KI-Urteil); Sortierung standardmäßig nach Nutzen.
  - Ergebnis des Kontakts: „Nicht erreicht“, „Gesprochen“, „Kunde meldet sich“, „Beauftragt“, „Abgesagt, weil …“
    (feste Gründe, ein Griff); dazu Notiz, Wiedervorlage und zuständig je Vorgang, jeweils mit wer und wann.
  - Neuer stündlicher Abgleich (verkauf@, kontakt@, Kalender; nur Kopfzeilen, gespeichert nur Zeitpunkte). Im Dienst
    erst mit Schalter in `lexware-angebote/einstellungen.json` (Standard aus), ebenso der halbstündliche Service-Abgleich.
    Mitarbeiter und Notzugang sehen keine eingehenden kontakt@-Mails; aus kontakt@ nur unsere Antworten an Adressen,
    an die der Laden selbst schrieb (Schranke der Ladenpost). Abschlussquote nur für den Inhaber.
  - Nach der Prüfung: neue Kundenmail schlägt Abschluss und Ausblenden; ein Abschluss gilt nicht für ein späteres
    Angebot; Nummer im Betreff zählt nur mit passendem Absender/Empfänger (keine interne Weiterleitung, keine
    Lieferanten); Rückruf/Anruf/Ausmessen/Absage/Storno im Kalender sind kein Auftrag; das Formular sendet nur
    geänderte Felder; „Stand von …“ bei Postfachausfall.
- **Getestet:**
  - Neue Tests `docs/ai-dashboard/tests/angebote-bau.test.mjs` (30, alle mit erfundenen Daten, je Prüfbefund einer, vorher rot): Ausblenden mit Grund,
    Rahmenkunde, Mail-/Kalenderstand, wartet auf uns, Chance/Nutzen, fünf Karten, Wiedervorlage, Vermerk-Felder,
    Abgleich speichert keinen Betreff/keine Adresse, Rollen (Mitarbeiter ohne kontakt@-Quelle und ohne Quote, „lesen“ 403),
    verkauf@ nur EXAMINE/BODY.PEEK, Sicherung. Gegenprobe: Regel „wartet“ aus → 5 rot, Quelle für alle → 1 rot,
    Ausblenden aus → 1 rot, Quote für alle → 1 rot.
  - `npm run dashboard:test`, `npm run -s pruefen`; Bildschirmfotos 1440/390 px mit erfundenen Daten.
- **Risiken/Annahmen:**
  - „Kunde wartet“ kennt Telefonate und WhatsApp nicht: wer antwortet, ohne es zu vermerken, lässt den Kunden oben stehen.
  - Lexware verschickt Angebote selbst; solche Mails stehen in keinem Gesendet-Ordner – als unser Kontakt zählt dann das
    Angebotsdatum.
  - Rechnungen liefert die Lexware-Listensuche nicht; ohne Änderung der Routine greift „Rechnung gestellt“ nicht.
- **Naechste Stufe:**
  - Inhaber entscheidet, ob die Lexware-Routine zusätzlich die Rechnungen je offenem Angebot holt und ob Vorgänge ab
    10.000 € automatisch „zuständig: Inhaber“ bekommen.
