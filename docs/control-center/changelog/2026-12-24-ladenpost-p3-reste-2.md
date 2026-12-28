## 2026-12-24 · Ladenpost: Bestellmail bleibt liegen, wenn die Bestelldaten fehlen; Rückfrage bei zweiter Antwort genauer

- **Anlass:** vier P3 aus der Prüfung von PR 3574.
- **Geaendert:**
  - `scripts/ladenpost-api.mjs`, Papierkorb:
    - Fehlt `orders.json` oder ist sie beschädigt, ist bei einer Bestellmail des Shops unklar, wessen Vorgang es ist. Dann
      bleibt die Mail liegen, mit dem Hinweis „Bestelldaten sind gerade nicht lesbar“.
    - Shop-Mails ohne Bestellnummer und gewöhnliche Mails gehen weiter mit einem Klick, es gibt keine Dauersperre.
  - Rückfrage vor einer weiteren Antwort, wenn Ablage und Kennzeichen „Beantwortet“ ausfielen:
    - Ihr Schlüssel trägt die Zeit der letzten Antwort. Eine alte Bestätigung deckt keine spätere Antwort mehr.
    - Die Kennung der Mail bleibt auch nach „Ist angekommen“ erhalten.
    - Die Rückfrage greift auch bei einer Antwort an eine andere Adresse.
    - Sie greift auch bei derselben Mail nach dem Verschieben. Dafür speichert der Vermerk einen Prüfwert der Message-ID,
      nicht die ID selbst (`operations/lib/ladenpost-vorgaenge.mjs`).
- **Getestet:** `docs/ai-dashboard/tests/ladenpost-luecken.test.mjs`, sechs neue Tests ohne Netz.
  - Mit dem alten Stand sind alle sechs rot.
  - Jeder Rückbau macht den zugehörigen Test rot, auch eine Sperre ohne Bestellnummer (Dauersperre).
- **Risiken/Annahmen:** „Erledigt“ bei fehlenden Bestelldaten ist unverändert, wie auf main.
- **Nächste Stufe:** keine.
