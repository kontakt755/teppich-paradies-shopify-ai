## 2026-12-04 · Schalter `avisIstVersand` wird aus den Stammdaten gelesen

- **Geändert:** Die Stammdaten-Prüfung kannte das neue Feld nicht und verwarf es beim Lesen; die Avis-Regel aus dem
  Eintrag davor griff deshalb nie. Das Feld ist jetzt im Schema (true, false oder leer).
- **Getestet:** Feld kommt durch `pruefeStammdaten`; `npm run -s pruefen`.
- **Risiken/Annahmen:** keine neuen – erst mit `true` am Lieferanten wird über die Avisierung gebucht.
- **Nächste Stufe:** –
