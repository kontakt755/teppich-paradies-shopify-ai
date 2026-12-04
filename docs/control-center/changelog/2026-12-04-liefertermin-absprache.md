## 2026-12-04 · Liefertermin mit dem Kunden ausmachen (Speditionsware direkt zum Kunden)

- **Geändert:** Geht Ware per Spedition direkt vom Lieferanten zum Kunden (Vermerk „direkt an Kunden“ oder
  Stammroute, dazu Rollenware oder Teppich mit kurzer Seite über 200 cm), steht nach dem Bestellen genau eine
  Karte „Liefertermin ausmachen #Nummer“ in Kunden › Rückrufe & Beratungen und auf Heute: drei Schritte zum
  Abhaken (Lieferant fragen, ab wann lieferbar · Kunden anrufen, Tag eintragen · Termin dem Lieferanten melden),
  Telefonnummer, „Terminvorschlag per WhatsApp“ (öffnet nur `wa.me` mit fertigem Text, nur bei Mobilnummer) und
  „Vorlage kopieren“ für die E-Mail. Täglich fällig, bis Tag und Meldung stehen; ab 3 Tagen nach der Bestellung rot.
  Paketware bekommt den Ablauf nicht; nicht Ableitbares entscheidet im Dialog „Liefertermin / Wareneingang“ das Feld
  „Liefertermin mit dem Kunden abstimmen“ (automatisch / ja / nein). Gespeichert im vorhandenen
  `bestelluebersicht/kundentermine.json` (Tag, Zeitfenster, frühestens lieferbar, gemeldet, mit Verlauf und
  „Letzte Änderung zurücknehmen“), getrennt vom Liefertermin des Lieferanten. Neuer Endpunkt
  `/api/einkauf/liefertermin-absprache` (Schreibliste). Die Bestell-Ampel bekommt den Zusatzgrund `termin_offen`
  (gelb, nach 3 Tagen rot, Knopf „Termin ausmachen“) über `lib/bestell-zusatzgruende.mjs` (Feld `terminOffen` der Zeile).
- **Getestet:** `docs/ai-dashboard/tests/liefertermin-absprache.test.mjs` (Kennzeichen, Speicher, Rücknahme,
  WhatsApp nur Mobil, Fälligkeit, API: eine Karte, Ampel, verschwindet nach Tag + Meldung). `npm run -s pruefen`.
- **Risiken/Annahmen:** Spedition wird nur aus Rollenware/Größe abgeleitet; Paletten mit Paketware brauchen das Feld
  „ja“. Kein Versand, kein Bot, kein Shopify-Schreibzugriff.
- **Nächste Stufe:** Wortlaut der Nachricht nach Rückmeldung des Inhabers anpassen.
