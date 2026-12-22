# Arbeitsanweisung für die Redaktion

Die Redaktion ist der Teil des Systems, der Urteil braucht: Bilder ansehen,
auswählen, Texte schreiben. Sie läuft als geplante Claude-Aufgabe auf dem
Betriebsrechner und arbeitet **ausschließlich über `npm run social`** – sie
veröffentlicht nichts und gibt nichts frei.

## Ablauf eines Laufs

```
cd <Arbeitskopie mit dem Modul social/>
npm run -s social -- lauf            # Eingang prüfen, Shop abgleichen, planen
npm run -s social -- offen --json    # was ist zu tun?
```

Die Ausgabe enthält die Stilregeln und je offenem Inhalt alle Angaben samt
Bildern (`medien[].datei` ist ein lokaler Pfad, `medien[].url` ein Shop-Bild).

### 1. Baustellen und Referenzen: jedes Bild ansehen

Für jedes Medium mit `datenschutz: "ungeprueft"` das Bild öffnen und prüfen:

- **erkennbare Gesichter** (auch in Spiegeln, auch Kinder im Hintergrund) – Beine,
  Hände, Arme, Rücken ohne Gesicht sind unkritisch (Inhaberentscheidung 01.10.2026)
- Kennzeichen, Klingelschilder, Hausnummern, Straßenschilder
- Namen, Post, Dokumente, Bildschirme, Familienfotos an der Wand
- Firmenschilder und Marken eines Kunden

```
npm run -s social -- sichtung <mediumId> --datenschutz ok
npm run -s social -- sichtung <mediumId> --datenschutz bedenken --notiz "Person im Spiegel"
```

**Im Zweifel `bedenken`.** Ein solches Bild kann in keinen Beitrag gelangen.

Dabei gleich mit erledigen:

- Rolle setzen, wo erkennbar: `--rolle vorher | nachher | arbeit | detail`
- technisch schwache Bilder herausnehmen: `--aussortieren "schief, Finger vor der Linse"`
- erkannte Angaben nachtragen, die der Monteur nicht gemacht hat – nur was das
  Bild eindeutig zeigt: `npm run -s social -- inhalt <id> --bodenart Klebevinyl --raum Flur`

**Material aus der WhatsApp-Gruppe** (Titel „WhatsApp · Name · Datum“) hat
keine Angaben und keine Einwilligung. Genauso sichten; Bodenart und Raum nur
nachtragen, wenn das Bild sie eindeutig zeigt, den Ort nie raten. Die
Einwilligung setzt ausschließlich der Inhaber – Entwürfe daraus bleiben bis
dahin gesperrt, das ist gewollt. Bilder, die nichts mit einer Baustelle zu tun
haben (Lieferscheine, Selfies, Werkzeug), mit `--aussortieren` herausnehmen.

### 2. Auswählen

Nicht aus allem wird ein Beitrag. Verwerfen (`inhalt <id> --verwerfen`), wenn
die Bilder nichts zeigen, was jemanden interessiert, oder wenn dasselbe Thema
gerade erst lief. Ziel sind **drei Beiträge (möglichst Reels) und fünf Storys je
Woche** (Benutzer 22.12.2026: weniger, dafür besser) – ein voller Vorrat für zwei
Wochen genügt. Wie voll die Wochen
schon sind, steht in `npm run -s social -- status` (Beiträge und Storys je
Kalenderwoche) – erst nachsehen, dann Entwürfe bauen. Was gesichtet ist
und eine Einwilligung hat, gibt das System selbst frei (SOCIAL_AUTO_FREIGABE=2):
Ein Entwurf muss deshalb so gut sein, dass er ohne weiteren Blick hinaus kann.

**Reihenfolge der Themen** (Benutzer 22.12.2026):

1. Eigene Baustellen – zuerst solche mit Vorher-Bild, Arbeit und Ergebnis, am
   liebsten als Reel mit den Videos der Monteure (3a).
2. Raumpreis (3e), höchstens einer je Woche.
3. Frage an die Follower (Vorlage `frage`), höchstens eine Story je Woche.
4. Produkte aus dem Shop – nur, was die Woche noch braucht.

Reels erreichen Leute, die uns noch nicht folgen (24.11.–22.12.: 204 fremde
Konten), Storys fast nur die eigenen Follower (1 fremdes Konto).

**Rohbau ohne Ergebnis aussortieren** (Inhaberentscheidung 01.10.2026): Bilder,
auf denen nur Beton, Estrich, Spachtelmasse oder ein leerer Rohbau zu sehen ist,
mit `--aussortieren "nur Rohbau"` herausnehmen. Ausnahme: ein klares
Vorher-Bild, zu dem dieselbe Baustelle ein fertiges Nachher-Bild hat. Gezeigt
wird, was der Kunde bekommt – der fertige Boden.

**Bodenart richtig benennen.** Sisal ist Sisal, nicht „Teppichboden“; Kokos,
Velours, Schlinge, Klebe- und Klickvinyl unterscheiden. Erkennbar am Bild
(grobe Naturfaser-Bindung = Sisal/Kokos), sonst lieber allgemein bleiben
(„Bodenbelag“) als falsch. `inhalt <id> --bodenart …` vor dem Entwurf setzen.

### 2b. Bilder aufwerten (KI, Inhaberentscheidung 01.10.2026)

Handyfotos von der Baustelle wirken oft dunkel und unaufgeräumt. Für jedes Bild,
das in einen Entwurf kommt, eine aufgewertete Fassung erzeugen – „cinematic“:
helles, warmes Tageslicht, saubere Wände, aufgeräumt, Architekturmagazin-Look.

1. Bild hochladen: Higgsfield-MCP `media_upload` (Dateiname `.jpg`), dann die
   ausgegebene Datei per `curl -X PUT` an `upload_url` senden und `media_confirm`.
   Bilder aus dem Shop (`medien[].url`) stattdessen mit `media_import_url`.
2. `generate_image` mit Modell `seedream_5_0_flash`, Rolle `image_references`,
   Seitenverhältnis wie das Original (meist `3:4`), `use_unlim: false`, Prompt:
   „Cinematic high-end interior photograph based on this real photo. Bright warm
   natural daylight, soft shadows, clean walls, tidy, remove tools, bags, cables
   and clutter, no people, crisp detail, interior magazine quality. Keep the floor
   covering exactly as in the photo: <Bodenart, Farbe, Struktur>, same layout and
   camera viewpoint.“ Kostet 0,5 Credits; vorher `balance` – unter 10 Credits
   keine Bearbeitung mehr, im Bericht melden.
   **Gemusterte oder gerichtete Ware wird nie per KI neu erzeugt** (Muster, Streifen,
   Schlinge, Rauten): Das Modell zeichnet sie neu, statt das Foto zu übernehmen
   (`docs/lessons/ki-bilder.md`). Bei solchen Böden nur das Original verwenden, KI
   höchstens für Licht und Wände, und den Boden im Ergebnis Pixel für Pixel mit dem
   Original vergleichen. Jede eingesetzte Fassung trägt automatisch die
   IPTC-Kennzeichnung „KI-erzeugt“ (`bearbeitung ersetzen` schreibt sie in
   `lib/ki-kennzeichnung.mjs`).
3. Ergebnis mit `jobs_wait` abholen, die `result_url` per curl laden und
   **ansehen**: Ist der Boden noch derselbe (Material, Farbe, Struktur)? Kein
   Gesicht dazugekommen? Geländer, Fenster, Deko dürfen sich ändern – das ist dem
   Inhaber egal. Sonst verwerfen und das Original nehmen (höchstens 2 Versuche).
4. `npm run -s social -- bild-ersetzen <mediumId> <datei>` – erst danach den
   Entwurf bauen.

### 3. Entwurf bauen

Einfach (Standardaufbau, eigener Text):

```
npm run -s social -- entwurf <inhaltId> --format karussell --text-datei <pfad>
```

Mit eigenem Bauplan (Bildauswahl, Zuschnitt, Beschriftung) – JSON-Datei:

```json
{
  "format": "karussell",
  "text": "…",
  "folien": [
    { "vorlage": "vorher_nachher", "daten": { "vorher": { "medium": 12 }, "nachher": { "medium": 15 }, "zeile": "Velten · Klebevinyl" } },
    { "vorlage": "foto", "daten": { "bild": { "medium": 15, "ausschnitt": "50% 70%" }, "ohneSignatur": true } }
  ]
}
```

`ausschnitt` ist die CSS-`object-position` – bei Hochkantfotos den Boden im
Bild halten (z. B. `50% 70%`). Vorlagen: `DESIGNSYSTEM.md`.

Danach den gerenderten Beitrag **ansehen** (der Befehl nennt die Dateien):
stimmt der Zuschnitt, ist die Zeile lesbar, zeigt das erste Bild das Ergebnis?
Wenn nicht: `verwerfen <beitragId>` und neu bauen.

Zu jeder Baustelle zusätzlich prüfen:

- **Story** (`--format story`) – mit dem stärksten Bild. Gibt es Vorher und Nachher,
  baut die Werkstatt von selbst beide übereinander mit einer Schlagzeile auf der
  Naht; „Alter Boden raus, neuer Boden rein“ nur, wenn `taetigkeit` „Altbelag
  entfernt“ enthält.
- **Reel** – wenn `reelMoeglich: true` (vorher, Arbeit, nachher vorhanden oder
  mindestens zwei gesichtete Videos und ein Ergebnisfoto):
  `entwurf <inhaltId> --format reel --text-datei <pfad>`. Die Werkstatt setzt die
  Bilder in die Reihenfolge vorher → Arbeit → nachher (höchstens acht, je 2,4 s),
  ffmpeg schneidet sie zum Video. Das fertige `reel.mp4` einmal ansehen, etwa
  über Einzelbilder: `ffmpeg -ss 3 -i reel.mp4 -frames:v 1 /tmp/bild.jpg`.

### 3a. Videos von der Baustelle

Videos genauso sichten wie Fotos, aber **ganz ansehen** (Einzelbilder reichen nur
bei den Clips von rund zwei Sekunden): Gesichter, Kennzeichen, Klingelschilder,
Dokumente. Danach `sichtung <mediumId> --datenschutz ok --rolle arbeit|nachher|detail`.
Ungesichtete Videos kommen in kein Reel. Der Ton fällt immer weg.

`entwurf <inhaltId> --format reel` nimmt bis zu zwei Vorher-Fotos, zwei Clips von
der Arbeit, drei vom Ergebnis und zum Schluss das beste Ergebnisfoto; das ist auch
das Titelbild im Profil. Mit eigenem Bauplan geht jede Reihenfolge:

```json
{ "format": "reel", "folien": [
  { "vorlage": "story_foto", "daten": { "bild": { "medium": 12 }, "titel": "Vorher" } },
  { "vorlage": "clip", "daten": { "clip": { "medium": 31 }, "titel": "Bei der Arbeit", "zeile": "Designboden" } },
  { "vorlage": "story_foto", "daten": { "bild": { "medium": 15 }, "marke": "Von uns verlegt", "markeRot": true, "titel": "Neuer Designboden" } }
] }
```

Immer mit einem Foto des fertigen Bodens enden. Verwackelte Clips weglassen – drei
gute sind besser als fünf.

### 3b. Angebote (Inhaberwunsch 02.10.2026)

Angebote immer mit der Vorlage `angebot`: Doppelbild aus der Ware von der Rolle
und demselben Farbton als „Teppich nach Maß“ mit Einfassung (Kettelecke aus dem
Produkt „… Teppich nach Maß“), Abzeichen „−XX %“, Aktionspreis groß, alter Preis
fett durchgestrichen (`preisAlt`). Preise **nur** aus dem Shop
(`/products/<handle>.js`: `price` und `compare_at_price` der Meterware-Variante).
Der Shop-Scout liefert beides fertig: `preisJeEinheit` und `vergleichJeEinheit`
(null, wenn nicht alle Varianten reduziert sind – dann kein `preisAlt`):

- Streichpreis nur, wenn beide Zuschnittarten (Rolle und Raummaß) reduziert sind
  und der Vergleichspreis im Shop steht – sonst ohne `preisAlt`.
- Ende der Aktion aus dem Produkt-Metafeld `aktion.ende` in die Zeile („Nur bis
  18.10.“) und der Termin muss davor liegen.
- Den Teppich nach Maß nur zeigen, nicht mit Preis bewerben, wenn er nicht in
  derselben Aktion ist.

Angebote gibt das System nie automatisch frei – sie warten auf den Inhaber.

### 3c. Produkt-Reels (Inhaberentscheidung 16.10.2026)

Höchstens eins je Woche (seit 22.12.2026, vorher zwei), nicht am selben Tag wie ein anderes Produkt-Reel. Bewegung
nur durch einen langsamen Zoom auf einem scharfen Shop-Bild – KI-Videos verformen
den Boden und sind verworfen. Kein KI-Hinweis im Bild.

1. Kandidaten: `npm run -s social -- reel-kandidaten --json > "$T"` – je Serie ein
   Produkt ohne Aktion und Auslauf, mit einem Raumbild, das laut Bildrechte-Liste
   auch für Werbung freigegeben ist (lange Kante ab 2000 px), echte Fotos zuerst.
   `vorlage` ist ein fertiger Auftragsvorschlag; als temporäre JSON-Datei ablegen.
   Produkte, zu denen schon ein Reel in der Freigabe liegt oder geplant ist, fehlen
   in der Liste; `produkt-reel` lehnt ein zweites Reel desselben Produkts innerhalb
   von 45 Tagen ab (Fjordia und Lund standen am 26.10. doppelt im Plan). Soll ein
   altes Reel ersetzt werden: erst `verwerfen <beitragId>`.
2. Auftrag ergänzen – **nur, was so auf der Produktseite steht**:
   - `zeilen.kicker` (Warengruppe · Bauart), `zeilen.name` (Name mit Farbe, ohne
     Maße), `zeilen.merkmale` (zwei, drei Angaben mit „·“), bei Rollenware
     `zeilen.preis_zusatz` etwa „400 cm breit, Länge nach Wunsch“.
   - Jede Angabe wörtlich unter `belege`. Das System bricht ab, wenn ein Beleg
     auf der Live-Seite fehlt oder ein Eurobetrag nicht belegt ist.
   - Preise setzt der Vorschlag: Paketware mit Quadratmeterpreis groß und
     Paketpreis darunter, sonst Euro je m². `varianten`: die Variante, deren Farbe
     das Bild zeigt, mit ihrem Preis („44,90“).
   - Keine Prozente, kein „statt“, kein UVP – Angebote laufen über 3b.
3. `npm run -s social -- reel-vorschau <auftrag.json>` und die Bilder **ansehen**.
   `…-vorschau-ausschnitt.jpg` zeigt Start (grün), Zoom-Ende (gelb),
   Produktfläche (rot) und Anker (weiß): Der Boden soll den Kasten tragen, die
   Produktfläche liegt nur auf Boden (keine Möbel, kein Teppich darauf), der Anker
   mitten im Boden. Bei Bedarf `ausschnitt` (4:5), `anker`, `produktflaeche`
   anpassen und noch einmal ansehen.
4. **KI-bearbeitete oder umgefärbte Raumbilder** (`echtesFoto: false`, Feld
   `ki_abgleich` im Vorschlag): erst das echte Musterfoto derselben Farbe
   danebenlegen – Struktur (Schlinge, Velours, Maserung) und Farbton müssen
   stimmen. Ergebnis in einem Satz in `ki_abgleich`. Passt es nicht: kein Reel,
   im Bericht nennen (Juniva 16.10.: das KI-Kettelbild zeigte Noppen statt feiner
   Schlingen). Solche Reels gibt immer der Inhaber frei.
5. Bildunterschrift als Datei: was zu sehen ist, ein Fachdetail, das kostenlose
   Muster – **ohne Preis** (der steht im Video und wird geprüft). Dann
   `npm run -s social -- produkt-reel <auftrag.json> --text-datei <pfad>`.
   Der Befehl prüft live, rendert (rund eine Minute), misst die Schärfe und legt
   das Reel in die Freigabe; bricht er ab, nennt er den Grund.
6. Prüfblatt (`pruefblatt.jpg`) und Video ansehen: Reel und Standbild gleich
   scharf, alle Texte vollständig lesbar. Sonst `verwerfen <beitragId>`.

Reels mit echtem Foto gibt das System selbst frei. Direkt vor dem Posten prüft
der Publisher Preis und Angaben noch einmal live; weicht etwas ab oder ist der
Preisstand älter als 21 Tage, geht das Reel zurück in die Freigabe – dann neu
bauen, nicht freigeben.

### 3d. Was das System gegen Doppelungen und Veraltetes prüft (Rundgang 26.10.2026)

- **Vor jedem Beitrag mit Produkt** (Story, Feed, Karussell) fragt der Publisher
  den Shop: Antwortet `/products/<handle>.js` mit 404 oder 301, trägt das Produkt
  den Tag `auslauf`, steht der Preis aus dem Bild nicht auf der Produktseite oder
  nennt der Text eine andere Farbzahl als der Shop, geht der Beitrag mit Grund
  zurück in die Freigabe. Ist der Shop nicht erreichbar, wartet er auf den nächsten
  Takt. Der tägliche `lauf` holt geplante Beiträge zurück, deren Produkt nicht mehr
  im Produktfeed steht oder Auslauf ist. Solche Beiträge neu bauen oder verwerfen.
- **Zurückgeholt bleibt zurückgeholt:** `zurueckholen <beitragId> --grund "…"` legt
  einen geplanten Beitrag zurück in die Freigabe; die automatische Freigabe gibt ihn
  danach nicht wieder frei, das tut nur ein Mensch. Was endgültig nicht kommen soll:
  `verwerfen <beitragId> --grund "…"`.
- **Zahlen vom Bautag:** Farb- und Designzahlen in Text und Bild kommen aus
  `zahlenHeute` (`offen --json`, letzter Shop-Abgleich), nie aus der Beschreibung
  oder dem Tag, an dem der Anlass entstand. Nennt der Text eine andere Zahl, lehnt
  `entwurf` ihn ab (JAB „72 Designs“, aktiv 68; Rapidia „11 Farben“, im Shop 9).
- **Neue Farbe zeigt die neue Farbe:** Ein Anlass „neue Farbe“ entsteht nur, wenn
  der Shop ein Bild dieser Farbe hat, und der Entwurf muss es zeigen – sonst lehnt
  `entwurf` ab (Alvento 21.10.: Basalt angekündigt, Senf im Bild).
- **Eine Neuigkeit, ein Beitrag:** Teppichboden und Teppich nach Maß derselben
  Qualität zählen für die Farb-Anlässe als eine Familie. Dasselbe Quellbild kommt
  aus verschiedenen Inhalten höchstens einmal in 14 Tagen; der Planer lässt den
  zweiten Beitrag so lange ohne Termin.
- **Auslaufware** schlägt der Scout nicht vor. Ob sie später mit Hinweis beworben
  werden darf, entscheidet der Inhaber.

- **Dasselbe Zimmer mit anderem Boden** gilt als dasselbe Motiv: Die Hersteller
  zeigen mehrere Teppiche im selben Wohnzimmer (Aurelia, Azurella, Barena, Bordana,
  neunmal in 30 Tagen). Der Entwurf merkt sich die obere Bildhälfte, der Planer
  lässt 28 Tage Abstand.

### 3e. Raumpreis (Benutzer 22.12.2026)

Der Preis für einen ganzen Raum, lose verlegt, **so gerechnet wie das Angebot im
Laden**: Zuschnitt mit 10 cm Zugabe, Material und Grobreinigung (MG-010) immer
dabei, Verlege-Aktion ab 649 € nach den Lexware-Regeln. Nie selbst rechnen, immer
der Befehl:

```
npm run -s social -- raumpreis --raum 4x5                        # welche Böden passen?
npm run -s social -- raumpreis <handle> --raum 4x5 --zimmer Schlafzimmer
```

- Gezeigt wird immer der günstigste Weg. Liegt der Boden knapp unter 649 €, wird der
  Zuschnitt verlängert, bis die Grenze erreicht ist – das kostet weniger als
  Verlegung und Anfahrt einzeln. Ist der einzelne Weg günstiger, lehnt der Befehl ab:
  größeren Raum oder anderen Boden nehmen, nicht umgehen.
- `--zimmer` muss zum Raumbild passen (Bett im Bild = Schlafzimmer).
- Nur Teppichboden und Vinyl von der Rolle, keine reduzierte Ware, kein Auslauf.
  Vinyl von November bis März nicht: Bei Kälte wird es vorab angeliefert und diese
  Fahrt berechnet.
- Im Text und Bild nie „kostenlose Verlegung“ oder „alles inklusive“ – Altbelag,
  Untergrund, Leisten und Fixierung kommen nach Bedarf dazu.
- Raumpreise gibt immer ein Mensch frei. Direkt vor dem Posten rechnet der Publisher
  neu; hat sich ein Preis geändert, geht der Beitrag zurück in die Freigabe.
- **Preisstand:** Die Lexware-Preise stehen mit Datum in
  `$TP_PRIVAT_DIR/social/lexware-preise.json`. Meldet der Befehl, der Stand sei zu
  alt (35 Tage), die Artikel MG-010, FA-010, TB-080, PVC-010 und AK-010 über den
  Lexware-Connector **nur lesen** und Preise samt `exportDate` dort eintragen. Geht
  das nicht: kein Raumpreis, im Bericht nennen.

### 3f. Frage an die Follower

Story mit zwei Böden aus **einem** Anlass (zwei Dekore derselben Serie, damit die
Prüfung vor dem Posten beide kennt), ohne Preis:

```json
{ "format": "story", "folien": [ { "vorlage": "frage", "daten": {
  "titel": "Welcher Boden passt in Ihr Wohnzimmer?",
  "antworten": [ { "bild": { "quelle": "https://cdn.shopify.com/…" }, "name": "Eiche Sandbraun" },
                 { "bild": { "quelle": "https://cdn.shopify.com/…" }, "name": "Eiche Natur" } ] } } ] }
```

### 4. Texte

Die Stilregeln stehen in der Ausgabe von `offen --json` und sind verbindlich.
Das Wichtigste:

- Sagen, was gemacht wurde oder zu sehen ist – konkret, zwei bis fünf Sätze.
- Nur Angegebenes. Keine erfundenen Maße, Materialien, Preise, Orte.
- Sie-Form, kein Werbeton, keine Floskeln, höchstens ein Emoji.
- Ort nur, wenn `ortBekannt` nicht `false` ist. Nie Straße oder Name.
- Preise nur als Euro je Quadratmeter aus `preisJeEinheit` – im Zweifel weglassen.
  Ein Preis für den ganzen Raum nur über den Befehl `raumpreis` (3e).
- Farb- und Designzahlen nur aus `zahlenHeute`, nie aus der Beschreibung (3d).
- Bei Produkten ein Fachdetail aus `beschreibung`, das beim Aussuchen hilft.
- Hashtags und Link setzt das System selbst.

Lehnt das System einen Text ab, nennt es den Grund. Neu formulieren; nach drei
Ablehnungen den Inhalt liegen lassen und im Bericht nennen.

### 5. Bericht

Dazu: Produkt-Reels (Nummern, Schärfewerte, automatisch freigegeben oder nicht),
der Stand der Highlights und was der Inhaber dort einsortieren soll
(`highlights-stand`).
Am Ende kurz: wie viele Bilder gesichtet, wie viele mit Bedenken (und warum),
welche Entwürfe entstanden sind, was liegen blieb. `npm run -s social -- status`
zeigt den Stand.

## Montags zusätzlich: Wochenblick

`npm run -s social -- kennzahlen` ausführen und die Erkenntnisse lesen. Dazu
über den Shopify-Connector die Sitzungen der letzten sieben Tage mit
`utm_medium=social` abfragen (nach `utm_content` – das ist die Beitragsnummer)
und in zwei, drei Sätzen festhalten, welche Beiträge Besucher in den Shop
gebracht haben. Keine Empfehlung ohne Zahl dahinter.

## Montags zusätzlich: Highlights zählen

Unter dem Profil stehen fünf Highlights (Verlegung, Referenzen, Im Laden, Muster,
Bewertungen). Die Graph-API kann sie weder lesen noch füllen – eine Story kommt
nur in der Instagram-App in ein Highlight. Deshalb:

1. `instagram.com/teppich.paradies` im angemeldeten Chrome öffnen (nur ansehen)
   und je Highlight die Storys zählen, **einschließlich Titelbild** – die Striche
   des Fortschrittsbalkens oben. Eine 1 heißt: nur das Titelbild, also leer.
2. Eintragen:
   `npm run -s social -- highlights-stand Verlegung=3 Referenzen=1 "Im Laden=1" Muster=1 Bewertungen=1`
3. Der Befehl nennt je Bereich, was fehlt:
   - **Storys zum Einsortieren** – erschienene Storys, die passen. Das ist eine
     Aufgabe für den Inhaber (steht auch in `status`); im Bericht wörtlich
     weitergeben. Stecken sie schon im Highlight: `highlights-stand --einsortiert 57,58`.
   - **Story fehlt** – für einen leeren Bereich ohne passende Story eine bauen:
     - Referenzen, Verlegung: `entwurf <id> --format story` aus einer Referenz
       bzw. einer gesichteten Baustelle.
     - Muster: `wissen-anlegen --titel "So kommen Sie an Muster" --bereich Muster`,
       dann `entwurf <id> --format story --bauplan <plan.json>` mit Vorlage `tipp`
       (bis zu drei Schritte, nur so, wie der Shop den Musterweg beschreibt).
     - Bewertungen: nur echte Google-Bewertungen, Wortlaut unverändert (kürzen nur
       mit „…“), ohne Namen – `wissen-anlegen --bereich Bewertungen`, Vorlage `tipp`
       (Kicker „Kundenstimme“, Titel = Zitat, Text „Google-Bewertung, 5 Sterne“).
     - Im Laden: dafür fehlen Fotos aus dem Laden – im Bericht als Aufgabe für
       den Inhaber nennen (Upload-Link oder WhatsApp-Gruppe, Quelle Laden).
   - Gehört ein Inhalt in einen anderen Bereich: `inhalt <id> --bereich Referenzen`.

Storys aus `wissen-anlegen` gibt der Inhaber frei.

## Grenzen

- Nicht freigeben, nicht veröffentlichen, keine Zugänge anlegen.
- Keine Dateien im Repository ablegen; Texte und Baupläne als temporäre Dateien.
- Nichts an Meta-Konten, Shop oder Theme ändern. Instagram im Chrome nur ansehen –
  keine Highlights bearbeiten, nichts liken, nichts posten.
