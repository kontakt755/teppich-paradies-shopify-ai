## 2026-12-24 · Ladenpost: „Antwort vorschlagen“, Lieferantenschutz strenger (Baustein bleibt ausgeschaltet)

- **Geaendert:**
  - Sind die Lieferanten-Stammdaten nicht lesbar oder fehlt durch einen Fehler ein Lieferant oder sein Name (falsche Form,
    ungültige oder doppelte Kennung, unbrauchbarer Name), gibt es keinen Vorschlag und keinen Aufruf der KI. Vorher fiel der
    Eintrag still weg. Dasselbe gilt für ein zweistelliges Namenswort („QX GmbH“), das `lieferanten/weitere-namen.json` nicht
    nennt. Fehler bei Telefon, Mail, Adresse, Lieferzeit oder Absender sperren nicht. Die Meldung nennt die Ursache.
  - Lieferantennamen werden in jeder üblichen Schreibweise markiert: ä/ae, ß/ss, Leerzeichen, Bindestrich oder zusammen,
    „Firma-Name“, „Nameware“, „Nameteppichböden“, Name ohne Firmenform. Angehängt zählen nur Warenwörter, damit Wörter, die
    zufällig so anfangen, frei bleiben.
  - Eine wirkungslose Zeile beim Verwerfen entfernt (`post-ki.mjs`): der eingeblendete Haken wird schon beim Holen gelöscht.
- **Getestet:** `operations/tests/ladenpost-ki-gegenbeispiele.test.mjs` mit erfundenen Namen und Gegenbeispielen; jeder Teil
  einzeln zurückgebaut, jedes Mal wird ein Test rot.
- **Risiken/Annahmen:** Namen bis drei Zeichen aus der weiteren Liste gelten nur genau so geschrieben. Bekannte Grenzen: Von
  Hand in ein anderes Schreibfenster kopierter Vorschlagstext geht ohne Haken raus; derselbe Allerweltssatz wie im
  verworfenen Vorschlag kann den Haken unnötig verlangen (ein Klick).
- **Nächste Stufe:** Namensliste und Probelauf vor dem Einschalten; das entscheidet der Inhaber (q-chat-12).
