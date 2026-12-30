## 2026-12-30 · Bestell-Ampel rechnet mehr Bestellungen und zeigt unsichere als „Vorläufig“

- **Geaendert:** Fehlt ein Einkaufspreis, nutzt die Bestell-Ampel jetzt auch Rechnungen und Auftragsbestätigungen mit derselben Artikelnummer; neue strukturierte Rechnungen wirken nach dem nächsten Prüflauf von selbst. Letzte Quelle ist das Kostenfeld in Shopify. Ist der Einkaufspreis nicht sicher belegt (Kostenfeld, abgeleitet, Rollen- statt Raummaß-Preis, Widerspruch zum eigenen Beleg), steht „Vorläufig: bleibt etwa …“ an der Bestellung; das betrifft zunächst die meisten. Rollen- und Raummaß-Preis werden getrennt gehalten, Paketware wird über die m² je Paket umgerechnet. Behoben, auch im Bestelldialog: Fertige Teppiche mit Cover oder Paspel wurden mit dem Preis der Rollenware gerechnet, wenn beide dieselbe Artikelnummer tragen. Einfassen bei Läufern zählt mit seinem eigenen Einkaufspreis. Neu: `npm run -s bestell-ampel -- --kosten` nennt je Kostenposten, ob er tatsächlich, geschätzt oder unbekannt ist.

- **Getestet:** Neue Tests für Preisquellen, Rangfolge, Kostenblatt und Anzeige; Probe an den bisherigen Bestellungen; `npm run -s pruefen`.

- **Risiken/Annahmen:** Das Kostenfeld kann deutlich falsch sein. Verpackung, eigene Fahrten und Werbung je Bestellung sind nicht hinterlegt und bleiben unbekannt.

- **Nächste Stufe:** Händlerpreise für Zubehör und für den Lieferanten ohne Preisliste sowie Raummaß-Preise in der Einkaufsliste nachtragen.
