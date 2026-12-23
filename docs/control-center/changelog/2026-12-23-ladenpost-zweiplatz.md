## 2026-12-23 · Ladenpost: sichere Bedienung an mehreren Plätzen

- **Geaendert:**
  - Jeder Klick gilt nur für das, was auf dem Bildschirm stand. Lädt die Liste beim Tippen still nach, hakt „Erledigt“
    und „Alle n erledigt“ trotzdem nur die gezeigten Zeilen und deren Stand ab.
  - „Mail nicht mehr da: Erledigt“ schickt den Stand der Zeile mit; eine Mail, die danach kam, bleibt offen.
  - Steht über einer Mail „Es gibt eine neuere Mail“, gilt beim Antworten und Abhaken nur die offene Mail als gelesen.
  - Hat ein Kollege den Vorgang inzwischen übernommen, erledigt oder eine Mail geschickt, lehnt ein Klick auf altem
    Stand ab und nennt den Namen („Person A kümmert sich seit 10:01 Uhr darum …“); die Ansicht lädt dann neu.
    Notizen sperren niemanden.
  - Notiz und Nachfassdatum vom anderen Platz erscheinen beim nächsten Abruf (spätestens nach einer Minute).
  - Ein gescheiterter Entwurf von Claude steht im Schreibfenster, nicht mehr als „Senden nicht abgeschlossen“.
  - Vor jedem Versand (auch „Neue Mail“ und „Als neue Mail weiterschreiben“) fragt die Ladenpost nach, wenn ein
    Kollege dem Kunden inzwischen geschrieben, ihn übernommen oder umgestellt hat, gerade schreibt oder aus kontakt@
    geantwortet wurde, mit Namen und Uhrzeit, alles in einer Rückfrage. Eine Regel: jede fremde Spur, die der
    Bildschirm beim Beginn der Mail nicht kannte, fragt; ist dieser Stand unbekannt, fragt sie im Zweifel. Ein zweiter
    Klick auf „Senden“ schickt die Mail bewusst trotzdem, aber nur für genau das Gezeigte: kommt danach etwas Neues
    dazu (weitere Antwort, weiterer Empfänger), fragt sie erneut. Dieselbe Person fragt sich nie selbst. Jeder Versand
    wird je Empfänger vermerkt (`ladenpost-versand.json`, 60 Tage), auch für Kopien.
  - Hat ein Kollege übernommen (auch während die Mail rausging), bleibt er nach dem Senden zuständig.
  - Mit kontakt@ abgeglichen werden nur Adressen, die der Laden selbst kennt; eine eingetippte fremde Adresse nicht.
  - Eine Bestätigung gilt nur für genau die Empfänger der Rückfrage; kommt einer dazu, fragt sie wieder.
  - Stirbt der Dienst mitten im Senden, steht vorher schon ein Vermerk „Versand begonnen“: Kollegen werden einen Tag
    lang gefragt („… ob sie rausging, ist unklar – bitte im Ordner „Gesendet“ nachsehen“), die Statuszeile nennt es.
    Es wird nie von selbst neu gesendet.
  - Ist die Mail schon beantwortet, nennt gleich die erste Rückfrage Namen und Uhrzeit; eine Bestätigung reicht.
  - „Neue Mail“ merkt sich den Stand beim Beginn des Schreibens; ein Nachladen der Liste währenddessen ändert ihn nicht.
  - Die Nachfrage zu kontakt@ fragt vor dem Senden immer frisch nach, auch wenn die Liste kurz vorher nichts fand.
  - Klicken zwei Plätze gleichzeitig „Übernehmen“, gewinnt einer, der andere bekommt den Namen statt eines Fehlers.
  - Fehlt der Ordner „Gesendet“, wird die beantwortete Mail trotzdem als „Beantwortet“ markiert.
  - Eine „Neue Mail“ kurz nach einer noch nicht angezeigten Kundenmail lässt den Kunden unter „Wir sind dran“.
  - Aus kontakt@ übernimmt die Ladenpost nur noch den Zeitpunkt der Antwort an den gefragten Kunden: weitere
    Empfänger, Kopien und eigene Adressen einer kontakt@-Mail erscheinen nicht mehr in der Arbeitsliste.
  - Abhaken aus der Liste klappt auch direkt nach einem Verschieben.
- **Getestet:**
  - Zwei-Platz-Prüfstand (eine Serverinstanz, Person A und B, Uhr stellbar, Versand als Zähler) mit den Abnahmefällen
    Z1 bis Z13; Klicktests der Ansicht ohne Browser. Noch offene Fälle stehen dort als „bleibt rot bis …“.
- **Risiken/Annahmen:**
  - „Angerufen“ durch einen Kollegen mit aktuellem Stand macht ihn weiter zuständig (Entscheidung des Inhabers offen).
  - Ist kontakt@ beim Senden nicht in 5 s erreichbar, geht die Mail mit Hinweis raus.
  - `#/laden` und Ladenpost kennen ihre Übernahmen noch nicht gegenseitig (Z12).
- **Nächste Stufe:**
  - Abgleich mit `#/laden` (L5).
