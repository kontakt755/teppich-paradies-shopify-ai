## 2026-12-23 · WhatsApp-Dolmetscher startet nach Änderungen automatisch neu

- **Geändert:** `betrieb:nachziehen` startet den Dolmetscher bei Änderungen in `operations/` (oder an den Bibliotheken) jetzt mit neu. Bisher fehlte er in der Liste, obwohl die Anleitung es behauptete; er lief dadurch vom 16. bis 22.12. mit altem Code. Neu ist auch das saubere Beenden: Die laufende Nachricht geht noch raus, die nächste übernimmt der neue Prozess.
- **Getestet:** Neustart-Liste und Ablauf in `betrieb-nachziehen.test.mjs`; Stoppen mitten in einer Übersetzung in `dolmetscher-postausgang.test.mjs`.
- **Risiken/Annahmen:** Dauert eine Übersetzung beim Neustart länger als 15 Sekunden (üblich sind 1 bis 3), geht diese eine Nachricht verloren. Startet der Dolmetscher nach einem Update nicht, geht das Nachziehen wie bei den anderen Diensten auf den alten Stand zurück.
- **Nächste Stufe:** keine.
