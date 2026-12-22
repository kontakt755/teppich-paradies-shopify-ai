# Produktseite Handy: Skript-Last je Datei (17.12., nur Messung)
Seite: /products/alvento-teppichboden-400cm-500cm, Playwright 390 px, CPU 4x gedrosselt, CDP-Profiler (Eigenzeit je Skript-URL). Netzwerk ungedrosselt. Eine Messung, Werte schwanken.
Gesamt: 117 Skripte, 453 KB Skript-Bytes (Content-Length, komprimiert gemeldet). Eigenzeit eigene Domain ca. 1,1 s, cdn.shopify.com 30 ms. Der Rest ("inline/native", ca. 11,8 s) ist Leerlauf, Layout und Parsen ohne Skript-Zuordnung, nicht verwertbar.
## Top-10 nach Eigenzeit
| ms | Bytes | Skript |
|---|---|---|
| 284 | 123 271 | /cdn/wpm/...js (Shopify Web Pixels Manager) |
| 212 | 16 107 | tp-rollware-rechner.js |
| 102 | 1 192 | storefront autosizes |
| 76 | 2 072 | drag-zoom-wrapper.js |
| 65 | 35 417 | shopify-perf-kit |
| 33 | 2 592 | predictive-search.js |
| 31 | 5 625 | sticky-add-to-cart.js |
| 26 | 2 606 | morph.js |
| 25 | 2 742 | tp-lieferdatum.js |
| 24 | 0 | checkouts/internal/preloads.js |
Seiteninline (HTML selbst): 120 ms.
## Vorschlag (nichts umgesetzt)
- Shopify-eigen (wpm, perf-kit, preloads): nicht beeinflussbar, kein Theme-Hebel; wpm hängt an den installierten Pixeln/Apps (Kundenereignisse im Admin prüfen, nicht im Theme).
- `tp-rollware-rechner.js` (212 ms, größter eigener Posten): bereits Kernfunktion (Paket-/Verschnittrechner). Möglich: Initialisierung erst bei Sichtbarkeit/erstem Eingriff (IntersectionObserver) statt beim Laden. Risiko mittel (Warenkorblogik): nur mit Test von Menge, Preis, In den Warenkorb.
- `drag-zoom-wrapper.js` (76 ms): erst bei erstem Touch/Klick auf die Galerie laden; Risiko niedrig-mittel (Galerie testen).
- `predictive-search`, `sticky-add-to-cart`: klein (je ~30 ms), Gewinn zu gering.
- Erwarteter Gesamtgewinn eigener Skripte ca. 0,2-0,3 s Main-Thread bei 4x CPU. Der LCP (Bild) hängt daran nur indirekt; vorher mit `lighthouse:messen` auf genau dieser Seite gegenmessen.
