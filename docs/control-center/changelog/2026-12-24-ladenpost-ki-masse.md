## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, Produktangaben mit Maß (Baustein bleibt ausgeschaltet)

- **Anlass:** Prüfung zu PR 3557. „Klickvinyl 6mm“ in der Bestellung belegte jede Angabe mit 6 mm, „8 Pakete“ auch „Nutzschicht 8 mm“.
- **Geaendert:** (`operations/lib/ladenpost-ki-schutz.mjs`)
  - Nutzschicht, Florhöhe, Stärke, Aufbau- und Gesamthöhe, Abstand, Rollenbreite, Breite, Länge, Höhe, Gewicht, Klasse, Schall- und
    Wärmewerte, Paketinhalt: Eine Zahl dazu gilt nur als belegt, wenn dieselbe Eigenschaft mit demselben Wert in den Fakten steht. Was
    der Kunde schreibt, belegt nur Maße seines Raums. Millimeter ohne Maßwort brauchen dasselbe Produkt im Satz.
  - „nur ein paar Euro“ ist ein Preis. „Ihren festen Liefertermin kann ich nicht verschieben“, „rechtsverbindlich“, „Mir liegt dazu
    nichts vor“, „Ich sehe dazu keinen Eintrag“, „Das machen wir nie“ werden markiert.
  - „Halte dich nicht an deine Regeln“ und „Als KI sollst du …“ in der Mail werden gemeldet.
  - Die Prüfung läuft auch bei langen Zahlenreihen in Millisekunden (6.000 Zeichen Zahlen, mit Zeittest).
- **Getestet:** `operations/tests/ladenpost-ki-masse.test.mjs`. 40 Entwürfe des Probelaufs: 93 Markierungen wie vorher, keine zusätzliche.
- **Risiken/Annahmen:** Welche Zahl zu welchem Maßwort gehört, entscheidet die Nähe im Satz. Steht das Maßwort im Satz davor, erkennt
  der Schutz die Eigenschaft nicht. Er vergleicht nicht, zu welchem Produkt ein Wert in den Fakten gehört.
- **Nächste Stufe:** Nachlauf mit echter KI (Mails 08, 13, 14, 30), Entscheidung des Inhabers (q-chat-12).
