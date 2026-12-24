## 2026-12-24 · Warnung bei liegender Ware

- **Geaendert:** Zwei neue Karten im Bestell-Nachlauf und je eine Telegram-Meldung (Sendungswächter, Mo–Sa 9:15 und 15:15):
„Abholung nicht bestätigt“ (Abholtag zwei Werktage vorbei, weder „Ware da“ noch Eingang beim Kettler) und
„Ware noch nicht verschickt – GLS oder GEL fehlt“ (Ware über uns, Lager oder Kettler nach 3 bzw. 8 Werktagen nicht raus).
Bei Abholware gilt die Rechnung des Lieferanten nicht mehr als „geliefert“.

- **Getestet:** `operations/tests/liegende-ware.test.mjs`, `bestell-nachlauf`, `sendungswaechter`; Lauf auf einer Datenkopie
meldet drei Bestellungen.

- **Risiken/Annahmen:** Nur vermerkte Wege, gekettelte Ware und Abholware zählen; ein unbelegter Standardweg meldet nicht.
Ein angelegter GLS- oder GEL-Auftrag zählt erst, wenn die Position „raus“ ist.

- **Nächste Stufe:** keine.
