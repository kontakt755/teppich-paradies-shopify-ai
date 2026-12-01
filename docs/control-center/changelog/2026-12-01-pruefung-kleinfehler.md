## 2026-12-01 · Kleine Fehler aus der Sichtprüfung (Control Center und Shop)

- **Geändert:** Das Alter der ältesten Serviceanfrage zählt ab dem Eingangsdatum, nicht ab dem Importtag. Die
  Rolle „lesen“ sieht kein Formular mehr zum Hochladen von Baustellenfotos (der Server lehnte es schon ab).
  Die nächsten Schritte im Produktdaten-Status stehen mit Umlauten da. Im Rohertrag steht nicht mehr
  „Fehlt: Einkaufspreis fehlt“. Im Shop: Brotkrumen ohne toten Link „Marken“, „+1 Farbe“ in der Einzahl,
  Rollenbreiten-Filterknöpfe einzeilig, Verlegeseite am Handy ohne Leerraum um das Titelfoto. Die Vinyl-Karten
  nennen bei „Sockelleiste inklusive“ jetzt „je 5 Pakete“ statt „ab 10 m²“ (so rechnet der Warenkorb).
- **Getestet:** `npm run -s pruefen`, `npm run dashboard:pruefen` für die betroffenen Ansichten mit Rollen;
  Filterknöpfe und Verlegeseite vorab mit eingesetztem CSS am Live-Shop gemessen.
- **Risiken/Annahmen:** reine Anzeige; keine Daten, Preise oder Rechte geändert.
- **Nächste Stufe:** keine.
