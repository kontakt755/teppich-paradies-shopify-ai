## 2026-12-01 · Kürzere Handy-Seiten: Kunden, Musterlager, Sprung zu den Problemen

- **Geändert:** Bis 640 px Breite zeigt „Kunden · Zu tun“ 10 statt aller Fälle je Seite (am Rechner 25), lange
  Artikellisten stecken hinter „N Artikel ansehen“. Im Musterlager sind Produkte, Erklärung, „Im Shop gesperrte
  Muster“ und „Einlagern?“ zugeklappt; die Kopfzeile eines Produkts nennt leere und knappe Farben. Offen bleiben
  Produkte mit wartender Bestellung sowie alle Treffer bei Suche oder „Ohne Fach“. Auf „Heute“ führt ein Knopf
  „Rote Probleme ansehen“ direkt zu den Problemen; die Reihenfolge der Blöcke bleibt.
- **Getestet:** `npm run -s dashboard:test`, `npm run -s dashboard:pruefen` (Heute, Kunden, Musterlager; kein
  seitliches Scrollen) und die Handy-Screenshots angesehen. Seitenhöhe bei 390 px an der Datenkopie: Kunden rund
  28.200 → 4.700 px, Musterlager rund 21.000 → 5.400 px.
- **Risiken/Annahmen:** Ob eine Seite „schmal“ ist, wird beim Zeichnen entschieden; nach dem Drehen des Geräts gilt
  die neue Breite erst beim nächsten Zeichnen. Reine Anzeige, keine gespeicherten Daten geändert.
- **Nächste Stufe:** keine.
