## 2026-12-04 · Muster kommt nicht: Mail an den Kunden liegt als Entwurf bereit, Packstation geht nach dem Senden selbst weiter

- **Geändert:** Meldet ein Lieferant ein Muster sicher als nicht lieferbar, liegt im Postfach ein fertiger
  Gmail-Entwurf an den Kunden (Vorlage „Muster nicht verfügbar“, genau die betroffenen Muster, Ersatzfarben aus dem
  Musterlager, Betreff mit Bestellnummer). Gesendet wird nie automatisch. Schickt jemand den Entwurf ab, vermerkt der
  nächste Postfach-Takt das in der Musterpackstation: das gesperrte Muster ist erledigt, die übrigen gehen raus, bzw.
  die reine Musterbestellung ist als „Muster nicht verfügbar“ abgeschlossen. Bezahlter Musterversand, fehlende
  Adresse oder unklare Zuordnung bleiben „von Hand“ (Mitteilung). Erkannt wird nur an der eigenen Message-ID im Ordner
  „Gesendet“, kein Mailtext wird gedeutet (w-561).
- **Getestet:** `operations/tests/muster-entwurf.test.mjs` (8 Tests, echte Serverlogik im Wegwerfordner, Shopify und
  IMAP ersetzt): Entwurf, kein zweiter, von Hand, gesendet → ohne Muster bzw. Schritt, nicht gesendet, neue Sperre
  nach dem Entwurf, Fehler bei einem Fall, Abschalter/Trockenlauf/30 Tage. Ein Test-Entwurf an die eigene Adresse
  per IMAP APPEND war über `in:drafts rfc822msgid:` auffindbar und ist gelöscht. `npm test`, `npm run -s pruefen` grün.
- **Risiken/Annahmen:** Gmail behält beim Senden eines Entwurfs die Message-ID (nicht live geprüft, es wurde nichts
  gesendet). Wird der Entwurf vor dem Senden umgeschrieben (andere Muster), bucht der Takt trotzdem die gemerkten
  Positionen. Die Shop-Sperre bleibt beim Schalter `TP_MUSTER_ABSAGEN_SPERREN`.
- **Nächste Stufe:** nach einigen Wochen Entwurfsbetrieb entscheiden, ob der Takt selbst senden darf.
