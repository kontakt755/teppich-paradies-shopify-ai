# Produktseite Handy: LCP und 204 Bilder (Messung 17.12., Playwright 390 px, ungedrosselt)
Seite: Vorwerk Modena (/products/alvento ist 404, daher Ersatzprodukt). Nur lesend.
- LCP-Element = erstes Produktbild (`product-media__image`, 832 px breit, 122 KB), LCP 0,9-1,0 s ungedrosselt. Es ist NICHT lazy (eager, fetchpriority=high). Falsch geladen wird es nicht.
- Bilder im DOM: 204 (alle lazy bis auf 3), aber nur ca. 10 werden geladen. Quellen: Mega-Menue 55 (`mega-menu-list.liquid`, `tp-menu-karte`), Drawer-Menue 49 (`tp-drawer-liste.liquid`), Farbauswahl 35 + Swatches 34 (`tp-farbauswahl.liquid`, Zeile ~177, 64 px), Karten ca. 16. Das ist DOM-Last, kein Netzwerkproblem.
- Eigentliche Bremse: 374 Requests, davon 115 Scripts (ca. 90 Horizon-Module einzeln, dazu Shopify-Perf-Kit, Privacy-Banner, Wallets). Bei Lighthouse (4x CPU) schiebt das Parsen/Ausfuehren den LCP auf 5 s. Gesamt 2,1 MB.
- Gegenprobe noetig: Lighthouse-Lauf auf diesem Produkt, Main-Thread-Zeit und LCP-Phasen (Render-Delay) lesen; nicht gemessen, daher Gewinn geschaetzt.
## Vorschlaege (nicht umgesetzt)
1. Mega-Menue und Drawer-Menue auf Handy nicht ins DOM rendern: Mega-Menue (55 Bilder, Desktop-Navigation) per `@media`/Liquid nur Desktop, oder Bilder erst beim Oeffnen (`data-src`). Risiko mittel (Menue ist geschuetzt: nur `scripts/menue-umbau.mjs`). Gewinn: -100 Bilder/DOM-Knoten, ca. 3-6 Punkte, LCP -0,2-0,4 s.
2. Swatches/Farbauswahl (69 Bilder): nur erste ca. 12 rendern, Rest ueber "alle Farben" nachladen oder `content-visibility:auto` am Container. Risiko niedrig-mittel (Farbwahl ist Kernfunktion, Mobile testen). Gewinn: ca. 2-4 Punkte.
3. Third-Party/Skripte: Shopify-Perf-Kit, Privacy-Banner und nicht benoetigte Horizon-Module (video-background, layered-slideshow, volume-pricing auf Produkten ohne Block) nur dort laden, wo gebraucht. Risiko mittel (Apps/Warenkorb pruefen). Gewinn: wohl der groesste, 5-10 Punkte, LCP -0,5-1 s (Schaetzung).
