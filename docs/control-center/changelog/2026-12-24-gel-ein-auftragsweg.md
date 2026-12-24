## 2026-12-24 · Je Sendung nur ein Auftrag an die Spedition

- **Geaendert:** Ist das GEL-Portal eingeschaltet, entsteht für GEL-Sendungen kein Mail-Entwurf mehr, auch wenn noch eine
  Angabe fehlt; die Karte nennt sie. Liegt schon ein Entwurf, wird nichts von selbst ins Portal geladen: Karte und Telegram
  sagen „erst klären, dann anlegen“. Ist die Sendung schon im Portal, steht das auf der Karte statt Auftragstext und
  Entwurf-Knopf. Bei unklarem Stand sagt sie, welche Datei repariert werden muss. Ein kaputtes Journal und eine
  verschwundene Konfiguration melden sich einmal per Telegram. Der Versandbericht nennt die Sperre. Hält eine Störung den
  Upload auf (Anmeldung abgelehnt, Angabe oder Passwort fehlt), steht sie auf Karte und im Bericht, solange sie besteht.
  Sendungen, die der Dienst nie anlegt (Bestellung älter als 90 Tage, Stück zu groß), behalten Auftragstext und Entwurf.
- **Tests ohne Netz:** `scripts/test-kein-netz.mjs` bricht in allen `npm`-Testläufen jede Verbindung ab, die nicht zum
  eigenen Rechner geht. Der Postfachweg des Entwurf-Knopfs ist ersetzbar (`createApi({ entwurfAblegen })`).
- **Getestet:** `gel-doppelauftrag` (jede Lage und die Wege, auf denen früher zwei Aufträge entstanden),
  `test-kein-netz`, `versand-vorbereiten-ansicht`; nur erfundene Daten, kein echtes Portal oder Postfach.
- **Risiken/Annahmen:** Ein vorhandener Entwurf sperrt den Upload dauerhaft, auch wenn er schon gelöscht ist: Der Dienst
  sieht das Postfach nicht. Die Sendung wird dann im Portal von Hand angelegt. Programme, die kein Node sind (curl,
  Python), erfasst die Netzsperre nicht.
- **Nächste Stufe:** Knopf „Entwurf verworfen“, damit der Dienst danach wieder hochladen darf.
