## 2026-12-30 · Nächster Schritt rechnet mit der Lieferzeit des Lieferanten

- **Geaendert:** „Beim Lieferanten nachhaken“ und „Problem: Ware seit … bestellt und nicht da“ (Kunden › Zu tun, Kundenakte) richten sich bei Ware nach der üblichen Lieferzeit aus den Lieferanten-Stammdaten, wie die Bestellliste schon. Vorher galten dort feste 7 und 14 Tage, auch wenn die Liste den Auftrag noch im Plan zeigte. Der Satz „Üblich ist weniger als … Tage“ nennt jetzt die Zahlen, mit denen gerechnet wird. Bei mehreren Lieferanten in einem Auftrag zählt die dringendste Position. Muster und Lieferanten ohne Angabe bleiben bei 7 und 14 Tagen.

- **Getestet:** Neue Suite `lieferzeit-naechster-schritt.test.mjs` (4 Tests, 3 davon rot auf dem alten Stand). Dazu ein Test für die Nachfrage-Mail bei Direktmustern: Bricht ein Lauf nach dem Mailversand ab, trägt der nächste den Vermerk „vermutlich“ nach, ohne zweite Mail (rot, wenn die Schutzzeile fehlt). `npm run -s pruefen`.

- **Risiken/Annahmen:** Aufträge bei Lieferanten mit langer Lieferzeit werden in „Zu tun“ später gelb und rot als bisher. Die Umrechnung Werktage in Kalendertage ist weiter vorläufig. Kein Kundentext und kein Mailversand geändert.

- **Nächste Stufe:** Umrechnung der Lieferzeit (Werktage × 7/5, rot eine Woche später) vom Inhaber bestätigen lassen.
