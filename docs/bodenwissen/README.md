# Teppich Paradies Bodenwissen

Wissensbereich des Shops: Fragen rund um Teppiche und Bodenbelaege so
beantworten, dass Menschen weiterkommen — und dabei sichtbar machen, dass
hinter dem Shop ein Betrieb steht, der Boeden verkauft **und** verlegt.

Sichtbar unter `/pages/ratgeber`. Aufgabe #505, baut auf #422 auf.

## Wo anfangen

| Frage | Datei |
|---|---|
| Was gibt es schon, was fehlt? | `AUDIT.md` |
| Wie ist das Portal aufgebaut, und warum so? | `ARCHITECTURE.md` |
| Welche Felder hat ein Artikel, wo liegen sie? | `CONTENT_MODEL.md` |
| Welche Regeln gelten beim Schreiben? | `SEO_RULES.md` |
| Wie wird verlinkt? | `INTERNAL_LINKING.md` |
| Was steht als naechstes an? | `CONTENT_BACKLOG.md` |
| Was brauchen wir vom Betrieb? | `EXPERT_INPUT.md` |
| Welche Bilder fehlen? | `IMAGE_SHOTLIST.md` |
| Wie wird gemessen? | `ANALYTICS.md` |
| Was muss vor dem Livegang stimmen? | `QA_CHECKLIST.md` |

`docs/ratgeber/README.md` bleibt daneben bestehen: Es ist das Protokoll des
Livegangs vom 2026-09-21 und die Quelle der Metafeld-Konvention. Wo beide etwas
sagen, gilt die Architektur hier — und `docs/ratgeber/README.md` wird nur dort
angepasst, wo etwas tatsaechlich anders geworden ist.

## Die vier Regeln, die alles andere tragen

1. **Erweitern, nicht ersetzen.** Der Ratgeber laeuft seit dem 21.09. Templates,
   Metafelder, Sections und das Payload-Skript bleiben, wo sie sind.
2. **Ungeprueftes wird gestrichen, nicht vermutet.** Keine erfundenen
   Praxiserfahrungen, Herstellerangaben, Zahlen oder Suchvolumina. Was das
   Verlegeteam nicht bestaetigt hat, steht nicht im Artikel.
3. **Eine Nutzerfrage, ein Artikel.** Die harte Regel prueft das Gate
   (`begriff` + `intent` nur einmal im Portal). Im Zweifel den bestehenden
   Artikel ausbauen.
4. **Besserer Inhalt schlaegt mehr Inhalt.** Es gibt keine Mindestwortzahl und
   keine Keyword-Dichte.

## Taeglich gebraucht

```
npm run bodenwissen:guard                  # Modell, Kannibalisierung, Verweise
npm run bodenwissen:guard -- --json        # Maschinenform
npm run ratgeber:payload -- content/ratgeber/<bereich> --blog-id <gid> --kollektionen <datei>
npm run -s ratgeber:abgleich               # bestehende Artikel: Quelle gegen Shop, nur lesen
```

### Bestehende Artikel aktualisieren: `ratgeber:abgleich`

`ratgeber:payload` legt an, `ratgeber:abgleich` haelt bestehende Artikel aktuell.
Verglichen und geschrieben werden nur Artikeltext (Leerraum und Kommentare zaehlen
nicht), Tags, `ratgeber.cta` und Suchmaschinen-Titel/-Beschreibung. Es legt nichts
an, loescht nichts (leere Quelle + gefuellter Shop wird nur gemeldet) und fasst die
Sichtbarkeit nicht an. Artikel ohne Status `freigegeben`/`veroeffentlicht` oder mit
Sperrgrund (`entwurf`, `fachpruefung`, `weiterleiten`, `PRUEFEN`-Marke …) werden nie
geschrieben.

```
npm run -s ratgeber:abgleich                              # Exit 1 = es weicht etwas ab
npm run -s ratgeber:abgleich -- --schreiben --handle a,b  # genau diese Artikel
npm run -s ratgeber:abgleich -- --schreiben --alle        # alle Abweichungen
npm run -s ratgeber:abgleich -- --schreiben --handle a --gross-ueberarbeitet a   # dazu „Aktualisiert“ auf heute
npm run -s ratgeber:abgleich -- --zurueck <rollback.json>
```

- **Überarbeitungsdatum** (`ratgeber.ueberarbeitet_am`): bleibt beim Schreiben
  unverändert, die Ausgabe sagt das. Nur bei einer großen Überarbeitung (neuer
  inhaltlicher Abschnitt, Text neu) den Artikel mit `--gross-ueberarbeitet` kennzeichnen.

- **Erst die Richtung pruefen.** Der Abgleich kennt nur Quelle → Shop. Wurde ein
  Artikel zuletzt von Hand im Shop geaendert, wuerde `--schreiben` das zuruecknehmen
  (am 2026-12-23 waren das 16 Artikel; die Quelltexte sind seitdem nachgezogen).
  Dann zuerst den Quelltext per PR nachziehen; `--alle` nur, wenn jede gezeigte
  Abweichung gewollt ist.
- Vor dem Schreiben liegt der alte Stand unter
  `$TP_PRIVAT_DIR/ratgeber-abgleich/rollback-<zeit>.json`; danach wird frisch gelesen.
  `OK` heisst gegengelesen, nicht „keine userErrors“.
- **Zugang:** Der Shopify-CLI-Anmeldung und dem Dienst-Zugang fehlen (Stand
  2026-12-22) `read_content`/`write_content`; der direkte Lauf bricht dann mit diesem
  Hinweis ab. Bis der Inhaber die Bereiche erteilt, kommt der Shop-Stand aus dem
  Shopify-MCP: `-- --abfrage` gibt die Abfrage aus, die Antworten gehen als Datei(en)
  an `-- --shop-datei <datei>` (ohne `body` in der Abfrage wird der Text nicht
  verglichen und das gemeldet). Mit `--schreiben` entstehen dann Rollback- und
  Mutationsdatei fuer `graphql_mutation`; Gegenprobe = neuer Export, neuer Lauf, Exit 0.

Vor jedem Commit zusaetzlich die Theme-Gates aus `CLAUDE.md`.

## Stand

| Teil | Zustand |
|---|---|
| Bereich Teppichboden, 5 Artikel | live seit 2026-09-21 |
| Redaktionsmodell + Gate | steht |
| Artikel in der Shop-Suche | umgesetzt, noch nicht live |
| Lexikon (16 Begriffe), Problem-Finder (6 mit Ziel), Rechner | gebaut und am Shop geprueft; Metaobjekte angelegt, Seiten fehlen noch |
| Bereiche Teppiche, Vinyl, Untergrund | geplant, Blogs noch nicht angelegt |
| Messung | wartet auf GA4 und Search Console |
