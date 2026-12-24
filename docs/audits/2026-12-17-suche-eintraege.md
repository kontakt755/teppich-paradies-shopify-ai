# Eintragsliste Shop-Suche (Search & Discovery), Stand 17.12.2026

Nur Vorschlag zum Eintragen im Admin: Apps → Search & Discovery. Nichts wurde angelegt. Alle Ziel-URLs antworteten am 17.12. per curl mit HTTP 200 (Basis `https://www.teppich-paradies.net`). Hintergrund und Zahlen: `2026-12-17-suche.md`.

## a) Synonymgruppen (Search & Discovery → Suche → Synonyme → „Synonymgruppe hinzufügen")
Je Zeile eine Gruppe, Begriffe gleichberechtigt (Kommas trennen die Begriffe).

1. läufer, flurläufer, teppichläufer, treppenläufer
2. nach maß, nach mass, maßteppich, massteppich, kettelteppich, gekettelt, kettelung
3. vinyl, vinylboden, klebevinyl, designboden
4. hochflor, hochfloor
5. schlinge, schlingenware, berber
6. linoleum, linoleumboden
7. kugelgarn, kugelgarnteppich

Hinweis Gruppe 5: Nur eintragen, wenn Berber-Ware wirklich in „Teppichboden Schlinge" liegt (Inhaber prüft, sonst nur „schlinge, schlingenware").
Hinweis Gruppe 7: nur sinnvoll zusammen mit der Weiterleitung unter b) (kein Produkt im Shop).

## b) Weiterleitungen Suchbegriff → Ziel (Search & Discovery → „Suchumleitung" bzw. Kollektionsvorschlag)

| Suchbegriff(e) | Ziel-URL (200) |
|---|---|
| jab | /collections/jab-anstoetz-teppichboden |
| vorwerk | /collections/vorwerk-teppichboden |
| schlinge, schlingenware | /collections/teppichboden-schlinge |
| büro | /collections/teppichboden-buero-gewerbe |
| läufer, flurläufer, teppichläufer | /collections/laeufer-nach-mass |
| sisal | /collections/sisal-kokos-teppiche-nach-mass |
| kunstrasen | /collections/kunstrasen |
| teppichboden | /collections/teppichboden |
| kugelgarn | /pages/kontakt (Entscheidung Inhaber: eigene Seite „auf Anfrage" mit Wortlaut; bis dahin Kontakt) |

Nicht eintragbar, weil keine Kollektion „Grau" gefunden (/collections/teppichboden-grau = 404): „grauer teppichboden" bleibt in der normalen Suche (10 Treffer). Erst eine Farb-Kollektion anlegen, dann weiterleiten.

## c) Seitenumleitungen
| Suchbegriff(e) | Ziel-URL |
|---|---|
| teppichreinigung | /pages/teppichreinigung (200) |
| muster | /pages/muster (200) |
| öffnungszeiten, kontakt, adresse | /pages/kontakt (200); eine eigene Seite /pages/oeffnungszeiten gibt es nicht (404) |

Offen für den Inhaber: Wortlaut/Seite für „kugelgarn"; Berber-Zuordnung; ob die Öffnungszeiten auf /pages/kontakt stehen (bitte beim Eintragen prüfen).
