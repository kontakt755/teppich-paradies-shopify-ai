## 2026-12-04 · Muster kommt nicht: Mail an den Kunden liegt als Entwurf bereit, Packstation geht nach dem Senden selbst weiter

- **Geändert:** Meldet ein Lieferant ein Muster sicher als nicht lieferbar, liegt im Postfach ein fertiger
  Gmail-Entwurf an den Kunden (Vorlage „Muster nicht verfügbar“, genau die betroffenen Muster, Ersatzfarben aus dem
  Musterlager, Betreff mit Bestellnummer). Gesendet wird nie automatisch. Schickt jemand den Entwurf ab, vermerkt der
  nächste Postfach-Takt das in der Musterpackstation: das gesperrte Muster ist erledigt, die übrigen gehen raus, bzw.
  die reine Musterbestellung ist als „Muster nicht verfügbar“ abgeschlossen. Bezahlter Musterversand, fehlende
  Adresse in der Bestellung oder unklare Zuordnung bleiben „von Hand“ (Mitteilung). Erkannt wird am Gmail-Faden des
  Entwurfs (gesendete Nachricht darin) oder an der eigenen Message-ID im Ordner „Gesendet“, kein Mailtext wird gedeutet
  (w-561). Der Entwurf wird vor dem Ablegen gemerkt und danach gesucht; fehlt er, legt der nächste Takt ihn mit
  derselben Message-ID erneut ab, nie doppelt – außer die Muster sind inzwischen nicht mehr gesperrt. Gebucht wird im
  Dashboard-Dienst selbst (minütlich), nicht vom Takt: so schreibt nur ein Prozess in die Statusdateien. Adresse ist die
  Kontaktadresse der Bestellung, nicht das Kundenprofil.
- **Getestet:** `operations/tests/muster-entwurf.test.mjs` (16 Tests, echte Serverlogik im Wegwerfordner, Shopify und
  IMAP ersetzt): Entwurf, kein zweiter, von Hand, gesendet → ohne Muster bzw. Schritt, nicht gesendet, neue Sperre
  nach dem Entwurf, Fehler bei einem Fall, Abschalter/Trockenlauf/30 Tage, Faden mit gesendeter Nachricht unter
  anderer Message-ID, Faden ohne Gesendetes, Faden nicht ermittelbar, Zeitüberschreitung nach dem Ablegen, Adresse
  der Bestellung statt Profil, Buchung nur im Dienst, kein erneuter Entwurf nach Entsperren, überlappende
  Buchungsläufe. Ein Test-Entwurf an die eigene Adresse
  per IMAP APPEND war über `in:drafts rfc822msgid:` auffindbar und ist gelöscht. `npm test`, `npm run -s pruefen` grün.
- **Risiken/Annahmen:** Ob Gmail beim Senden die Message-ID behält, ist nicht belegt; deshalb zählt vor allem der Faden.
  Die Faden-Suche nach Gesendetem ist nicht live geprüft (es wurde nichts gesendet). Wird der Entwurf vor dem Senden umgeschrieben (andere Muster), bucht der Dienst trotzdem die gemerkten
  Positionen. Die Shop-Sperre bleibt beim Schalter `TP_MUSTER_ABSAGEN_SPERREN`.
  Der Dashboard-Dienst muss nach dem Merge neu starten, sonst bleibt „gesendet“ ungebucht (Hinweis nach 2 Stunden).
- **Nächste Stufe:** nach einigen Wochen Entwurfsbetrieb entscheiden, ob der Takt selbst senden darf.
