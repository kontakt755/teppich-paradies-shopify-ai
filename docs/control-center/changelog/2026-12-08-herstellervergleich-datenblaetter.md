## 2026-12-08 · Herstellervergleich: Browser-Linkprüfung, Datenblätter zweier Hersteller

- **Geaendert:** `npm run hersteller:vergleiche` prüft Links jetzt wie ein Browser (Browser-Kennung,
Herkunftsseite = Startseite des Herstellers), weil manche Hersteller einfache Abrufe mit 403
sperren, im Browser aber normal ausliefern (Benutzer 08.12.2026). Die Abgleichsregel liest weitere
Schreibweisen der Datenblätter: „Kokosgarn“, „Schwerbeschichtung (Bitumen)“, Formate mit Zusatz
(„ca. 50 x 50 cm ohne Rand …“), Mischungen mit Bindestrich („60% PA6 - 40% PP“).
Private Daten: Kennwerte für 19 Sauberlauf-Produkte eines Herstellers und 26 Teppichböden aus
den technischen Datenblättern eines weiteren Herstellers nachgetragen; Lexikon mit Herstellerangabe 118 → 134.

- **Getestet:** `herstellervergleich.test.mjs` (neue Fälle), `npm run -s pruefen`.

- **Risiken/Annahmen:** Hersteller-eigene Rückennamen („Twin back“, „Ecoluxe back“) gelten weiter
als ungleich zu „Textilvlies“ – ohne Beleg wird nichts gleichgesetzt.

- **Nächste Stufe:** Belegte Bedeutung der Rückennamen beim Hersteller erfragen und als Familie aufnehmen.
