# Livegang Seite „Wände streichen Oranienburg“ (Handle `raumausstattung-oranienburg`, seit 02.12.2026 neutral umbenannt; alte Adresse `/pages/maler-oranienburg` leitet per 301 um)

Template im Repository: `templates/page.raumausstattung-oranienburg.json`. **Reihenfolge ist wichtig:** Die Shopify-Seite muss existieren und das Template-Suffix `raumausstattung-oranienburg` tragen, bevor das Theme live geht; sonst rendert sie mit `page.json`.

## 1. Seite anlegen (unveröffentlicht)

`pageCreate` über die Admin-API (Skill `shopify-massendaten` zu den GraphQL-Fallen, vorher `pages`-Felder im Schema nachsehen):

- `title`: `Wände streichen lassen in Oranienburg`
- `handle`: `raumausstattung-oranienburg`
- `templateSuffix`: `raumausstattung-oranienburg`
- `isPublished`: `false`
- `body`: leer (der Inhalt kommt aus dem Template)

Danach Title-Tag und Description setzen (Metafelder `global.title_tag` und `global.description_tag`, wie in `domains/shopify/verlegeservice-livegang-vorlage.md`, Abschnitt B). `snippets/meta-tags.liquid` hängt „ – TeppichParadies“ an den Titel an.

- Title-Tag (≤ 55 Zeichen vor dem Zusatz): `Wände streichen lassen in Oranienburg`
- Description (ca. 150 Zeichen): `Wände und Decken spachteln, tapezieren und streichen, auf Wunsch mit neuem Boden: alles aus einer Hand in Oranienburg, Oberhavel und Berlin.`

## 2. Prüfen auf dem Mac (Remote-Sitzungen erreichen die Storefront nicht)

1. Branch mergen nach Freigabe (Skill `ship`), `npm run workflow:doctor`, `workflow:preview`.
2. Preview: Seite bei 390 und 1366 px, eine H1, Formular absenden (intern markierte Anfrage), Mail kommt mit Betreff „Anfrage Malerarbeiten“, Control Center ordnet sie „Malerarbeiten“ zu, Pixel `tp_lead_form_submit` nur nach Erfolg.
3. Seite veröffentlichen, dann `workflow:live` (Skill `deploy`), danach den öffentlichen Shop ohne Preview-Parameter ansehen.
4. `qa/seo.config.json`: Seite `/pages/raumausstattung-oranienburg` ergänzen (Title und Description wie oben) und `npm run seo:check` laufen lassen.

## 3. Danach: Anzeigen

Entwurf: `docs/google/maler-boden-search-entwurf-2026-11-27.md`. Anzeigen erst aktivieren, wenn Seite live ist und die Formular-Conversion nachgewiesen ist.

## Phase 0 (02.12.2026, Werkbank w-480)

Eintragung des Inhabers: Raumausstatter. Deshalb neutral: Handle und Vorlage `raumausstattung-oranienburg` (alte Adresse per 301), Parkett und Laminat aus den Seitentexten, Baustein „Termine und Angebot“ von der Seite genommen (er trug „Maler- und Tapezierarbeiten“, Festpreisangebot und „etwa 3 Wochen“; beides gilt nur für Boden), vorbelegtes Anliegen im Formular „Wände und Decken“. Der interne Mail-Betreff „Anfrage Malerarbeiten“ bleibt, solange das Control Center daran die Leistung erkennt. Offen: Festpreis und Vorlauf für Wandaufträge, Google-Ads-Endadressen erst zum Anzeigenstart umstellen (die Weiterleitung fängt die alte ab). Anzeigen bleiben pausiert, bis die Handwerkskammer geantwortet hat.
