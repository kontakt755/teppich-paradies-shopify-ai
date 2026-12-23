## 2026-12-16 · Abholnachricht auch bei mehreren Teppichen aus einem Rollenstück

- **Geaendert:** Eine Auftragsbestätigung ohne Einzelmengen setzt ihren Termin an allen Kettelpositionen, wenn sie jede Position mit Etikettnummer nennt. Die WhatsApp-Texte nennen dann kein gerechnetes Liefermaß je Teppich, sondern „ein Stück für alle“.

- **Getestet:** Tests in `belegvermerke.test.mjs` und `kettel-whatsapp.test.mjs`; Probelauf am echten Stand trifft genau die zwei betroffenen Bestellungen.

- **Risiken/Annahmen:** Fehlt eine Etikettnummer in der AB, bleibt es beim Stopp. Rechnung und Versandmeldung bleiben unverändert streng.

- **Nächste Stufe:** keine.
