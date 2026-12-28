## 2026-12-24 · Ladenpost: Rückfrage auch vor dem Senden, „Abbrechen“ als Vorgabe, Zahl neuer Mails in der Liste

- **Geaendert:**
  - Antworten: Ist die neueste Mail eines Kunden offen und eine ältere seit unserem letzten Schritt noch nicht geöffnet,
    fragt die Ansicht vor dem Senden dasselbe wie vor „Erledigt“ („… noch nicht geöffnet. Bitte erst alle ansehen.“,
    Knopf „Trotzdem senden“). „Abbrechen“ sendet nichts und lässt den Entwurf, wie er ist. Weiterleiten, neue Mails und
    Antworten auf eine ältere Mail fragen nicht.
  - Die Rückfrage ist ein eigener Dialog statt des Browserfensters: „Abbrechen“ hat den Fokus, Enter, Escape und ein Klick
    daneben brechen ab. Ein zweites Enter nach dem auslösenden Klick bestätigt nicht mehr. Wechselt die Seite (Zurück,
    anderer Bereich), schließt die Frage ohne zu senden; wechselt während der Frage die Mail, wird auch nicht gesendet.
    Nach „Abbrechen“ steht der Fokus wieder auf „Senden“. Wird deshalb nicht gesendet (etwa weil „In Ordner legen“ die
    Mail während der Frage schloss), sagt die Ladenpost es („Nicht gesendet: Die Mail ist nicht mehr offen …“), der
    Entwurf bleibt oben unter „Senden nicht abgeschlossen“. Gehaltenes Enter öffnet und schließt die Frage nicht mehr.
  - Weniger falsche Rückfragen: Ist eine ältere Kundenmail offen, fragt die Ansicht nicht (die neuere hält den Kunden
    ohnehin in „zu tun“). Ist unsere eigene Mail oder eine Kundenmail derselben Sekunde offen, fragt sie weiter. Mails, die mehr als 14 Tage vor der neuesten Kundenmail kamen, zählen nicht. Eine Mail ohne Kennzeichen
    „gelesen“ (Kontaktformular, Adresse mit Sonderzeichen, gestörte Suche) gilt als geöffnet, sobald sie seit dem Start
    des Dienstes an irgendeinem Platz in der Ladenpost geöffnet wurde.
  - Liste „Wir sind dran“: Hat ein Kunde seit unserem letzten Schritt mehrere Mails geschickt, steht in der Zeile
    „N neue Mails“. „Erledigt“ in der Zeile fragt weiter nicht.
  - „Rückruf“ oder „Wieder melden“, während ein Nachtrag kommt: Öffnet danach jemand den Nachtrag und übergibt oder löst
    ab, gilt der gesetzte Tag nicht mehr; der Kunde bleibt in „zu tun“. Maßgeblich ist, was beim Setzen des Tages
    bekannt war (`tagGesehen` am Eintrag).
  - Monatslauf: „nicht prüfbar“ (Adresse mit Sonderzeichen) zählt nur, wenn alle früheren Mails aus Outlook oder kontakt@
    kamen. Eine fehlende Rückfrage nach der Mail eines Kollegen zählt als Fehler (`ohne-rueckfrage:laden`).
  - Merksatz im Umstiegsplan berichtigt.
- **Getestet:** neue Tests für Senden mit Frage (Ansicht und Schreibfenster), echtes Öffnen einer älteren Mail, „Warten
  auf Kunde/Lieferant“, ältere Mail offen, 14-Tage-Grenze, Zahl in der Zeile, Mail ohne Kennzeichen, Rückruf mit
  Nachtrag, unsere Mail offen mit ungeöffnetem Nachtrag, gleiche Sekunde, Dialog (`rueckfrage.test.mjs`), Seiten- und
  Mailwechsel während der Frage, feste Restfrist 30 ms (keine Verbindung). 30 Rückbauten, alle rot. Dialog im echten Browser (390 und
  1440 px): Fokus auf „Abbrechen“, zweites Enter, Escape, Klick daneben, Hash-Wechsel und Zurück brechen ab, Fokus
  kehrt zurück.
- **Risiken/Annahmen:** Das Merken geöffneter Mails ohne Kennzeichen hält nur bis zum Neustart des Dienstes; danach fragt
  die Ansicht wieder. Eine Mail, die im Postfach gelesen, aber nie wirklich angesehen wurde (Vorschau in Outlook), gilt
  als geöffnet. Abhaken in der Liste fragt nicht. Mails, die mehr als 14 Tage vor der neuesten kamen, lösen weder Frage
  noch Zahl in der Zeile aus.
- **Naechste Stufe:** keine.
