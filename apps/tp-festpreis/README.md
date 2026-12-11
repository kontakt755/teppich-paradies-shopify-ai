# tp-festpreis: Festpreis-Zeile fuer Teppich nach Mass

Konzept und Freigaben: `docs/weiterentwicklung/kasse-festpreis-zeile.md`.

- `src/festpreis.mjs` - rechnet mit dem Rechenkern des Shops (`assets/tp-masstepich-rechnung.js`)
  aus Shopify-Daten nach und legt die Variante mit dem fertigen Preis an oder findet sie wieder
  (SKU `FP-<Quellvariante>-R-<B>x<L>-K`, Produkt `fp-<handle>`, Tags `tp-festpreis`, `ohne-rabatt`).
- `src/worker.mjs` - Cloudflare Worker, `POST /festpreis`.
- `tests/` - laeuft in `npm test`.

## Stufe 1

Nur Art "ketteln", Form Rechteck, ohne gemeinsamen Rollenbestand, ohne Formzuschlag.
Alles andere: `{ ok: false, grund }`, der Rechner im Theme legt die bisherigen Zeilen an.

## Theme

`assets/tp-einfass-konfigurator.js` (`festpreisZeile`) fragt den Server nur, wenn das
Shop-Metafeld `tp_kasse.festpreis_url` gesetzt ist. Leer = alles wie bisher. Das Feld ist
zugleich der Notschalter: leeren, und der Shop legt sofort wieder die alten Zeilen an.
Der Festpreis wird nur genommen, wenn er auf den Cent dem angezeigten Preis entspricht.

## Testbetrieb (seit 2026-12-11)

Worker `tp-festpreis-test` (`wrangler.toml`) gegen den Testshop `tp-kasse-test-plus`,
Zugang ueber die Test-App (Geheimnisse nur bei Cloudflare). Gemessen: 0,4 s (Variante
vorhanden) bis 0,8 s (neue Variante).

## Vor dem echten Shop offen

- Eigene App im echten Shop (nur Produktrechte) und eigener Worker-Abschnitt `[env.live]`.
- Aufrufgrenze je Besucher, Aufraeumen alter Varianten (eigene Freigabe).
- Shop-Warenkorb mit der neuen Zeile im Arbeitstheme pruefen (Mengenanzeige, Sperre).
- Bestellmail, Lieferschein, Control Center, Flow auf die neue Zeile umstellen.
- Festpreis-Produkte aus Suche, Kollektionen, Sitemap und Feeds halten.
