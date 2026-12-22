# Kaufweg Teppiche nach Maß – Diagnose, Varianten, Umsetzung (22.12.2026)

Vorlage `templates/product.einfassung.json` (rund 410 Produkte). Ziel: vom ersten Blick bis zum
Warenkorb ohne Umwege. Kennzeichnung im Text: **Beleg** = gemessen oder aus dem Code,
**Hypothese** = begründete Erwartung, am Umsatz noch nicht bewiesen.
Alle Bedienmessungen sind Simulationen mit Playwright, keine Tests mit echten Kunden.

## Was den Kauf aufhält

| Hindernis | Ort | Ursache (Beleg) | Änderung | Erfolgskriterium |
|---|---|---|---|---|
| Der erste Bildschirm zeigt nur Struktur, keinen Teppich | Galerie | Das Variantenbild ist ein formatfüllender Materialausschnitt und steht vorn | Fertiger Teppich oder Raumbild der gewählten Farbe zuerst, Material auf Platz 2 (`tp-mass-startbild`, `tp-mass-galerie-folge`) | Startbild zeigt die gewählte Farbe, nie eine andere (Test) |
| Auswahl erst weit unten, dazu aufklappbare Schritte | Konfigurator | Farbe, Form und Maße lagen in einer Schritt-Schicht, vorgewählte Werte mussten erneut angetippt werden | Alles offen untereinander, Rechteck vorgewählt, keine Pflichtreihenfolge | Tipps und Strecke bis zum Kaufknopf (Tabelle unten) |
| Preis unklar bis zur vollständigen Eingabe | Preisbereich | Preis erst nach Schritt 3 | Beispielpreis sofort, klar als „Beispiel 80 × 150 cm“ beschriftet; drei Größen mit Endpreis | Preis ohne Eingabe sichtbar |
| Beispielmaß konnte versehentlich gekauft werden | Konfigurator | Vorbelegte 80 × 150 cm wurden wie eine Eingabe behandelt | Beispiel ist nicht kaufbar; der dunkle Knopf „Ihr Maß eingeben“ führt ins Feld | Kaufknopf verborgen, solange das Beispiel steht (Test) |
| Knopf springt beim Tippen | unter den Feldern | „+ Weiteres Maß“ und Rechenzeile schoben sich über den Kaufknopf | Beides darunter bzw. mit fester Höhe | Knopfposition vor und nach der Eingabe gleich |
| Dieselbe Erklärung bis zu dreimal | Kopf, Konfigurator, unter dem Knopf | gewachsene Texte | jede Aussage einmal, dort wo sie gebraucht wird | Sichtprüfung |
| Formwechsel zeigt kein passendes Bild | Formwahl | Formbild lag in einer zweiten Bildfläche unter den Optionen | Freigegebenes Formbild ersetzt das erste Galeriebild, auch im Zoomfenster; ohne Bild bleibt das Original | keine zweite Bildfläche (Browserprüfung) |
| Kantenwahl drängt sich vor | Konfigurator | vier große Karten vor dem Preis | eine Zeile „Kante: gekettelt · Andere Kanten vergleichen“ | Vergleich mit einem Tipp erreichbar, Maß und Farbe bleiben |

## Varianten

- **A – automatisch weiterführend:** eine Auswahl öffnet die nächste.
- **B – alles kompakt sichtbar:** kein Öffnen, jede Angabe jederzeit änderbar.

Gleicher Artikel, gleiche Preise, Handy 390 px, Safari-Engine:

| Aufgabe | heute | A | B |
|---|---|---|---|
| Farbe vorgewählt, 160 × 230 cm, bis Kaufknopf im Bild | 4 Tipps, 2 Eingaben, 1537 px | 4 + 2, 1034 px | **2 + 2, 697 px** |
| andere Farbe, 200 × 290 cm | 4 + 2, 1537 px | 4 + 2, 1034 px | **3 + 2, 1052 px** |
| Farbe nach dem Maß ändern | 2 Tipps, 1224 px | 2, 1224 px | **1 Tipp, 0 px** |
| auf Rund wechseln und zurück | 4 Tipps, Kaufknopf aus dem Bild | 4, aus dem Bild | **2 Tipps, Knopf bleibt im Bild** |
| ungültiges Maß (20 cm) | Meldung am Feld, Knopf außerhalb | wie heute | Meldung am Feld, Knopf im Bild |
| Tastatur bis zum Kaufknopf | 10 Anschläge | 10 | 13 (drei Größen mit Preis liegen dazwischen) |

**Entscheidung: B.** A spart nur Strecke, B auch Tipps und Korrekturen. Nachteil von B: drei
Tastaturschritte mehr. Eine Studie, die beide Muster direkt vergleicht, haben wir nicht gefunden;
die allgemeinen Empfehlungen (Optionen sichtbar statt automatisch weiterspringen, Endpreis früh
und ohne spätere Zuschläge, Größenvorstellung über Bilder) sprechen für B.

## Gegenprobe mit drei Käufertypen (Simulation)

| Rolle | Aufgabe | Ergebnis mit B |
|---|---|---|
| Eilige Käuferin | Farbe steht schon, 160 × 230 cm kaufen | 2 Tipps, 2 Eingaben, danach Kaufknopf im Bild; Testwarenkorb mit gleichem Preis |
| Unsicherer Erstkäufer | Preis abschätzen, Größe und Kante verstehen, sich vertippen | Preis ohne Eingabe da; Größenhilfe, Kantenvergleich und Muster je ein Tipp; Fehlermeldung am Feld, Knopf bleibt im Bild |
| Wiederkehrender Kunde | Link mit Maß öffnen, Kante wechseln, zurückgehen | Maß, Farbe und Preis stehen sofort; Kantenwechsel und Zurück-Taste behalten alles |

Dabei gefunden und behoben: Beispielpreis fehlte nach dem Wechsel auf Rund oder Oval, das Zoomfenster
zeigte beim Formbild das rechteckige Original, lange Formnamen liefen über, der Kantenname stand doppelt.

Aus der Zweitprüfung durch Codex (PR-Diff) behoben, jeweils mit Fall in `qa/run-mass-auswahl.mjs`:
Bei Anfrageformen wie Organisch verschwanden Muster, Bewertung und Beratung; nach einem Farbwechsel
standen kurz die Größenpreise der vorigen Farbe; ein eigenes erstes Maß wurde nach „Weiteres Maß“
ausgeblendet; bei Artikeln ohne nutzbaren Rechner fehlten Muster und Beratung ganz (Ausfall in einem
Entwicklungs-Theme nachgestellt).

## Bisherige Entscheidungen, neu bewertet

- **Beibehalten:** kurzer Kopf, Kante erst nach den Maßen, eine Galerie, Preis direkt am Knopf.
- **Geändert:** keine Pflichtreihenfolge und kein automatisches Weiterspringen; Rechteck ist ohne
  Extra-Tipp gewählt; Maßfelder sind sofort sichtbar; das erste Bild zeigt einen Teppich statt
  Struktur; das Beispielmaß ist vom eigenen Maß getrennt und nicht kaufbar.

## Geprüft

- Beispiel, Rund, Oval, Organisch (Anfrage), Grenzwerte 50 / 400 / 700 cm, zu klein, zu groß,
  gedreht, Kantenwechsel mit Maß, Zurück-Taste: 19 Fälle, Safari-Engine 390 px und Chrome 1280 px,
  keine Abweichung.
- Testwarenkörbe: Preis der Seite gleich Preis im Warenkorb bei Rechteck, Rund, Oval, Paspel mit
  Mindestfläche und Restrolle. Keine Bestellung ausgelöst.
- 320, 390, 768, 1024, 1280 und 1440 px ohne seitliches Überlaufen; 200 % und 400 % Zoom.
- Ausgefallene Bilder: Auswahl und Preis bleiben bedienbar.
- Andere Vorlagen (Matte, Läufer, Teppichboden, Klickvinyl, Sockelleiste, Kategorie, Startseite):
  gleiche Höhe und gleicher Text wie live.
- Ladezeit bei üblichem 4G (Median aus 7, gleiche Vorschau-Bedingungen): größtes Bild
  1,49 / 1,34 / 1,32 s statt 1,54 / 1,45 / 1,37 s; Layout-Sprünge kleiner. Bei stark gedrosselter
  Verbindung schwankt der Wert je Artikel (einer 3,3 s schneller, einer 0,7 s langsamer).

## Grenzen

- Ob mehr Kunden kaufen, zeigt erst der Betrieb. Messgröße: Anteil der Besucher einer
  Maßteppich-Seite, die etwas in den Warenkorb legen, am Handy, je vier Wochen vorher und nachher.
- Für einen Teil der Farben gibt es kein Raumbild oder Eckenfoto; dort steht weiter das Materialfoto.
- Formbilder gibt es nur für wenige Farben; sonst bleibt beim Formwechsel das Original stehen.
