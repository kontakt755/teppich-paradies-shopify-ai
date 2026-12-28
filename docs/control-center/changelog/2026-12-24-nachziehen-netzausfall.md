## 2026-12-24 · „Dashboard-Update hängt“ bleibt stehen, auch wenn GitHub kurz weg ist

- **Geändert:** Hing ein Dashboard-Update und GitHub war kurz nicht erreichbar, verschwand die Meldung. Nach zwei Stunden kam sie mit falschem Text zurück („Automatische Dashboard-Updates laufen nicht“). Jetzt bleibt „Dashboard-Update hängt“ mit dem richtigen Grund stehen. Wann eine neue Version geprüft oder übernommen wird, ändert sich nicht.
- **Getestet:** Zwei neue Tests mit gestellter Uhr und echtem git in `operations/tests/betrieb-nachziehen.test.mjs`, drei Rückbauten machen sie rot.
- **Risiken/Annahmen:** Ein schon überschriebener Stand wird nicht nachträglich berichtigt, dort hilft der nächste Commit.
- **Nächste Stufe:** keine.
