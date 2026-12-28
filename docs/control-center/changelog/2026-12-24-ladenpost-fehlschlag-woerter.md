## 2026-12-24 · Ladenpost: endgültig unzustellbare Mails nie als „Zustellung verzögert“

- **Anlass:** Prüfung PR 3564, Runde 2 (P3). Eine Meldung mit Verzögerung am Betreffanfang galt als „verzögert“, auch wenn
  dahinter ein endgültiger Fehlschlag stand. Beispiel: „Zustellung verzögert: nicht zustellbar“. 23 solche Wörter kannte das
  Muster nicht.
- **Geändert:** `docs/ai-dashboard/lib/ladenpost.mjs` mit einer Liste der Fehlschlag-Wörter, ein Eintrag je Wort. Neu sind
  rejected, refused, bounce(d), blocked, expired, timed out/timeout, gave up, dropped, not (been) delivered, cannot/could not/
  unable to (be) deliver, no longer being retried, permanent error, user/recipient/mailbox unknown, abgelehnt, abgebrochen,
  aufgegeben, gescheitert, nicht zustellbar, nicht möglich, zurückgesandt und Empfänger unbekannt, jeweils auch mit „oe/ue/ae“.
  Eine solche Meldung zeigt jetzt „Mail kam nicht an“.
- **Getestet:** `docs/ai-dashboard/tests/ladenpost-zustellung.test.mjs` mit einem Test je Wort oder Wortgruppe hinter drei Arten
  von Verzögerungsmeldung und einem Gegentest. Reine Verzögerungen bleiben „verzögert“, etwa „still being retried“ und
  „Warning: could not send message“. Entfernt man einzeln einen der 22 neuen Einträge, wird je ein Test rot. Nur erfundene Betreffe.
- **Risiken/Annahmen:** Im Zweifel zeigt die Zeile „Mail kam nicht an“. Eine echte Verzögerung mit einem dieser Wörter im
  angehängten Originalbetreff erscheint deshalb als nicht angekommen. Das ist gewollt.
- **Nächste Stufe:** keine. Neue Wörter aus echten Meldungen kommen bei Bedarf als eigener Eintrag mit Test in die Liste.
