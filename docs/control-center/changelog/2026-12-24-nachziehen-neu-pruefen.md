## 2026-12-24 · Dashboard-Update: rote Prüfung einmal wiederholen (Entwurf, Standard aus)

- **Geändert:** Wird die Prüfung einer neuen Version rot, kann der Dienst sie nach 20 Minuten genau einmal wiederholen, statt auf den nächsten Commit zu warten. Ohne den Schalter `TP_NACHZIEHEN_NEU_PRUEFEN=1` im eingerichteten Dienst bleibt alles wie bisher. „Dashboard-Update hängt“ steht vom ersten Rot an und verschwindet erst nach einer grünen Prüfung.
- **Getestet:** Acht neue Tests mit gestellter Uhr in `operations/tests/betrieb-nachziehen.test.mjs`; elf Rückbauten machen sie rot. Der Test für „ohne Schalter“ besteht unverändert auch gegen den bisherigen Programmcode.
- **Risiken/Annahmen:** Ein seltener echter Fehler kann beim zweiten Lauf durchrutschen. Der zweite volle Lauf belastet den Rechner; er startet nur unter der Lastschwelle von `last:warten`. Ein erneutes Einrichten des Dienstes setzt den Schalter zurück.
- **Nächste Stufe:** Entscheidung des Inhabers, ob der Schalter eingeschaltet wird.
