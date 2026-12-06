## 2026-12-06 · Versand vorbereiten: Weg, Unterlagen und Sendungsnummer für Pakete und Speditionen

- **Geändert:** Neuer Reiter **Einkauf › Versand**. Für jede Bestellung, deren Ware bei uns liegt und die wir selbst
  verschicken (angekommen oder aus dem Lager zugeschnitten), steht eine Karte mit Kurznummer (V3), Wegvorschlag mit
  Begründung (GLS, DHL für Packstationen, GEL, Spedition – aus Länge, Gewicht und dem vorhandenen GLS/GEL-Tarifvergleich),
  Packstücken („bitte messen“, wo nichts belegt ist) und den fertigen Unterlagen: bei GLS/DHL alle Portalfelder als
  Kopierblock, bei GEL/Spedition der Auftragstext mit Abholung im Laden, Empfänger, Avis-Telefon, Wunschtermin und
  Referenz. Ist die Auftragsmail der Spedition privat hinterlegt, legt der Dienst den Text als **Gmail-Entwurf** an
  (nur Entwurf, nie senden). Der Mensch macht den letzten Klick im Portal und trägt die Sendungsnummer ein (Karte oder
  Telegram „V3 GLS 12345678901“, „#1271 GEL 1234“, „V3 Spedition 777“, „V3 abgeholt“): der Dienst bucht über denselben
  Weg wie „An Kunden raus“ (Shopify-Fulfillment mit Nummer, Shopify schickt die Kundenmail). Der Sekretär-Bericht kann
  „heute versenden / wartet auf Nummer / gebucht“ ohne Namen und Adressen melden (`versandFuerBericht`). Der Dialog
  „An Kunden raus“ bleibt unverändert.
- **Getestet:** `operations/tests/versand-vorbereitung.test.mjs` (23 Fälle: Kandidaten, Ausschlüsse Abholung/Test/Muster/
  Hersteller-Direktlieferung/Kettler, Teilversand, Wegwahl nach Länge/Gewicht/Tarif/Packstation, Kopierblock, Speditionstext,
  Entwurf nur einmal und nie senden, Befehlsparser, keine Doppelbuchung, unklar und Fehler nie wiederholt, Bericht ohne
  Namen), `docs/ai-dashboard/tests/versand-vorbereitung-api.test.mjs` (Ende-zu-Ende mit Shopify-Attrappe: Befehl bucht
  genau einmal mit Nummer und Kundenmail, Rolle „lesen“ 403), `versand-vorbereiten-ansicht.test.mjs` (Karte, Maskierung,
  Rolle „lesen“); `npm test`, `npm run dashboard:test`, `npm run -s pruefen`, `npm run dashboard:pruefen`.
- **Risiken/Annahmen:** Maße und Gewicht sind aus Artikeldaten abgeleitet (kurze Seite + 2 cm, ohne Verpackung) und
  deshalb als „geschätzt“ gekennzeichnet – gekauft wird nichts, der Mensch misst vor dem Etikett. Kettler-Ware hat ihren
  eigenen Dialog „Kettler & Versand“ und steht hier nicht. Ein Telegram-Befehl wird höchstens einmal gebucht; ist das
  Ergebnis „unklar“ oder hat Shopify nicht gebucht, wird nie automatisch wiederholt (Meldung, dann „In Shopify
  nachbuchen“ im Control Center). Der Telegram-Abholer muss `erkenneVersandBefehle`/`merkeVersandBefehl` noch aufrufen
  (Stufe 1b), bis dahin bucht die Karte.
- **Nächste Stufe:** GLS ShipIT und DHL-Geschäftskunden-API (Etikett automatisch) brauchen Zugänge (Werkbank); GEL hat
  keine API. Sendungsnummern aus Trägermails lesen.
