## 2026-12-24 · Reste aus dem AB-Abgleich und den Stornos

- **Geaendert:** AB-Abgleich (Schalter bleibt aus): Kommt eine neue Fassung mit derselben AB-Nummer und ist sie nicht lesbar oder
  nicht vergleichbar, bleibt die Abweichung der früheren Fassung stehen, mit „Neuere Fassung vom … noch nicht prüfbar“. Der
  Abschnitt „Storno ohne Bestellung“ spricht auch von Absagen und Mustern. Beide Rückfragen beim Abhaken sagen, dass sich das im
  Control Center nicht zurücknehmen lässt. Kommentar und Doku sagen, dass die Abfrage des Einkauf-Rechts derzeit niemanden sperrt.
- **Getestet:** `ab-abgleich`, `lieferbelege` und `bestellungen-arbeitsfilter` (Tests), nur erfundene Daten. Schalter aus:
  Antwort des Servers gleich.
- **Risiken/Annahmen:** Rechte sind unverändert. Der Befehl `ab-abgleich` zählt eine stehen gebliebene frühere Fassung als
  eigene AB.
- **Nächste Stufe:** Einschalten des Abgleichs entscheidet der Inhaber.
