## 2026-12-24 · Ladenpost: Bestellmail bleibt auch bei leerem Export und bei „Erledigt“ liegen; unklarer Versand an andere Adresse fragt nach

- **Anlass:** drei P3, die nach PR 3575 offen blieben. Alle drei waren auf main e426f65bb nachgestellt und bestanden noch.
- **Geaendert:**
  - `scripts/ladenpost-api.mjs`:
    - Ist ein Versand auf dieselbe Mail noch unklar, fragt eine Antwort aus einem zweiten Reiter auch an eine andere Adresse
      nach („ob sie rausging, ist unklar“). Der Schlüssel ist derselbe wie bisher.
    - Ein gültiger, aber leerer Bestellexport zählt wie fehlende Bestelldaten. Eine Bestellmail mit Nummer bleibt dann liegen.
    - Bei fehlenden Bestelldaten lehnen auch „Erledigt“ und die anderen Einträge zu einer Bestellmail mit Nummer ab
      („Es ist nichts eingetragen“). Sonst landete der Eintrag beim Shop-Absender.
    - Shop-Mails ohne Bestellnummer bleiben frei; eine Dauersperre gibt es nicht.
  - `scripts/dashboard-api.mjs`, `kundenSuche`: zusätzliches Feld `ohneBestellungen` bei leerem Export. Die Ansichten nutzen es
    nicht.
- **Getestet:**
  - `docs/ai-dashboard/tests/ladenpost-luecken.test.mjs`: drei neue Tests, ohne Netz, auf main rot.
  - `docs/ai-dashboard/tests/api.test.mjs`: `[]` und `{"orders":[]}` melden `ohneBestellungen`, ein normaler Export nicht.
  - Jede der fünf Rückbau-Proben macht den zugehörigen Test rot, auch die Dauersperre.
- **Risiken/Annahmen:** Fehlen die Bestelldaten dauerhaft, lassen sich Bestellmails mit Nummer so lange nur einsortieren.
  Das ist gewollt, die Meldung sagt „dem Inhaber Bescheid geben“.
- **Nächste Stufe:** keine.
