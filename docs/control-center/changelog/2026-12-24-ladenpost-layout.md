## 2026-12-24 · Ladenpost: Mail öffnen funktioniert auf jeder Bildschirmbreite

- **Geaendert:**
  - 861 bis 1250 px (Laden-PC mit unbekannter Auflösung oder Windows-Skalierung, auch 1440er Bildschirm mit 125 %):
    Die Spalten rollen wieder einzeln wie bei breiten Bildschirmen. Ordner stehen über der Liste, Mail und Kunde
    nebeneinander; „Erledigt“, „Übernehmen“ und die übrigen Knöpfe stehen nach dem Klick sofort im Bild. Vorher öffnete
    die Mail oben auf der Seite, während das Fenster unten in der Liste blieb, und die Knöpfe lagen unter der ganzen
    Liste (bei 1024 px rund 5.000 px tief).
  - Handy und schmale Fenster (bis 860 px): Nach dem Klick springt die Ansicht an den Anfang der Mail, auch nachdem sie
    geladen ist; „Zurück zur Liste“ führt an die alte Stelle der Liste. Chrome sprang vorher mitten in die Mail.
  - Verlauf beim Kunden: Mails, nach denen „Bitte erst alle ansehen“ fragt, tragen „noch nicht geöffnet“.
  - Unzustellbar-Meldungen des Mailservers zeigen „Mail kam nicht an“ statt „Kunde wartet seit …“.
  - Hinweise ohne „rechts“ (am Handy steht dort nichts): „beim Kunden …“.
  - Nicht im Laden: „Entfernen“ ist ein Knopf mit Klickfläche, nach dem Entfernen steht 10 Sekunden „Rückgängig“;
    Auswahlfelder im Eintragen-Formular in normaler Höhe.
  - Aufklappbares in der Ladenpost („Erledigt (n)“, „Früherer Verlauf“, kleine Bilder) mit Pfeil.
- **Getestet:** Browser im Vorführsystem bei 390, 768, 1024, 1152×650, 1280, 1440 und 1920 px (Mail am Listenende
  anklicken: Mailanfang und Knöpfe sichtbar, kein seitliches Überlaufen, keine JavaScript-Fehler); Ansichtstests für
  Layout-Regeln, Springen und Zurück, Markierung im Verlauf, Unzustellbar-Text, Rückgängig beim Entfernen. Rückbauten rot.
- **Risiken/Annahmen:** Zwischen 861 und 1250 px ist die Ordnerliste auf gut ein Drittel der Höhe begrenzt und rollt
  für sich. Echter Laden-PC (Windows, Edge/Chrome) nicht gesehen.
- **Naechste Stufe:** keine.
