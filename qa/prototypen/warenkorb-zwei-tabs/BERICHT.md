# Zwei Tabs, ein Warenkorb (Issue 3566)

Stand 31.12.2026, Quelle `assets/component-cart-items.js` auf 9f5619dd4 (im Live-Shop gleich). Reiner Testprototyp: Am Theme ist nichts geändert.

- `vorschlag-klein.patch`: die empfohlene kleine Fassung (26 Zeilen dazu, 2 weg)
- `vorschlag.patch`: der erste, große Vorschlag. So **nicht** einbauen, siehe Prüfung
- `attrappe.mjs`: zwei Tabs mit der echten Klasse; Shop, Seite und Tab-Speicher sind nachgestellt
- `zwei-tabs.test.mjs`: Belege, Start mit `node --test qa/prototypen/warenkorb-zwei-tabs/zwei-tabs.test.mjs`

Der Test liegt außerhalb von `qa/tests/`, damit eine spätere Änderung am Warenkorb nicht fremde PRs rot macht.

# Unabhängige Prüfung

## Empfehlung

**Die kleine Fassung bauen, den großen Vorschlag nicht.** Es eilt nicht.

- **Schaden:** echt und still. Aus 8 wird 2, ohne Meldung. Sichtbar ist es nur noch in der Kasse. Die Folge ist eine zu kleine Bestellung. Eine falsche Berechnung entsteht nicht, der Kunde zahlt, was die Kasse zeigt.
- **Häufigkeit:** nicht gemessen, wohl selten. Weder Shopify noch Google Analytics zählen Tabs oder die Fehlerseite. Obergrenze sind alle Kassenaufrufe: 218 in 60 Tagen (132 Handy, 86 Desktop, Issue 2996, Stand 17.12.). Vom 15. bis 27.12. kamen am Handy alle 15 Nutzer an, die „Zur Kasse“ tippten, am Desktop 6 von 8; warum zwei fehlen, ist nicht bekannt. Betroffen ist nur Ware mit änderbarer Menge.
- **Aufwand:** Die kleine Fassung behebt das Überschreiben und die Fehlerseite. Der große Vorschlag zeigt zusätzlich in B den neuen Stand. Dafür bringt er neue Abrufe, neue Sperren und einen eigenen Fehler in eine Kern-Datei. Das lohnt bei einem seltenen Fall nicht.

## Gemessen im echten Shop

Öffentlicher Shop, frische anonyme Sitzung je Fall, eigener Warenkorb, zwei Seiten, echter Klick auf „Zur Kasse“ bis zur Kassenseite. Keine Kundendaten, keine Bestellung, Messanfragen gesperrt. Die Patches lagen nur im Testbrowser über der Shop-Datei.

| Lage | Heute | Kleine Fassung |
|---|---|---|
| A setzt 2 auf 8, Kasse in B | Kasse mit **2**, Warenkorb danach 2 | Kasse mit 8 |
| dasselbe, B ist das Warenkorb-Fenster auf der Produktseite (390 px) | alte Menge | neue Menge |
| A entfernt eine Zeile, sonst nichts | **Kasse, Inhalt richtig, kein 422** | nicht als Klick gemessen; `POST /cart` nur mit `checkout` leitet in dieser Lage weiter |
| A entfernt eine Zeile und ändert eine andere | **422** „Parameter updates ist ungültig“ | Kasse, Inhalt richtig |
| A leert den Warenkorb | **422** | Startseite, keine Fehlerseite |
| A entfernt Hauptartikel samt Zubehör (gleiche `_Gruppe`), Warenkorb leer | **422** | Startseite |
| A legt denselben Teppich nach Maß noch einmal ein | eigene Zeile, beide in der Kasse | ebenso |

**Behauptung 1 (8 wird still zur 2) stimmt. Behauptung 2 (422) stimmt nur zum Teil:** Shopify antwortet mit 422, wenn der Warenkorb leer ist oder zugleich eine andere mitgeschickte Menge abweicht. Fehlt nur eine Zeile, geht es normal zur Kasse. Attrappe und Tests sind daran angepasst.

## Kernfrage: ohne Mengen mit dem richtigen Warenkorb in die Kasse?

**Ja.** `POST /cart` nur mit `checkout` führt zur Kasse mit dem Warenkorb, der beim Shop gespeichert ist. Eine offene Änderung im selben Tab geht nicht verloren, weil „Zur Kasse“ sie vorher speichert und auf die Antwort wartet:

| Im selben Tab | In der Kasse |
|---|---|
| „+“ und sofort „Zur Kasse“ (Chromium; WebKit 390 px) | neue Menge |
| 7 ins Feld getippt, Feld nicht verlassen, „Zur Kasse“ (beide Browser, 390 px) | 7 |
| „+“ in zwei Zeilen, sofort „Zur Kasse“ | beide neuen Mengen |
| Antwort des Shops dauert 4 s | Tipp wartet, dann neue Menge |

Zwei Ausnahmen, beide mit nur einem Tab. Darauf achtet die kleine Fassung und schickt die Menge weiter mit:

1. **Mengenwähler nicht geladen.** Der Kunde tippt 7, gemeldet wird nichts.
2. **Antwort auf eine Mengenänderung verloren.** Gezeigt wird 2, gespeichert ist 3.

## Fehler im großen Vorschlag

1. **P2, verlorene Menge.** `#ohneMengen` löscht alle Mengen, auch eine getippte, die nie gemeldet wurde. Im echten Shop mit blockiertem `component-cart-quantity-selector.js` gemessen: gezeigt 7, Kasse mit 2. Heute und mit der kleinen Fassung sind es 7. Das trifft auch Kunden mit nur einem Tab.
2. **P3, mehr Klicks bei verlorener Antwort.** Der erste Tipp auf „Zur Kasse“ zeigt nur den neuen Stand, erst der zweite geht weiter. Das ist so gewollt, aber anders als heute.
3. **P3, Annahme im Bericht falsch.** Ein leerer Warenkorb führt zur Startseite, nicht zum Warenkorb.

**Maßpositionen und Zubehör:** kein Fehler gefunden. Ihre feste Menge steht in einem versteckten Feld, geht heute also mit. Beide Fassungen lassen sie weg, die gespeicherte Menge bleibt.

## Passt der Patch zu den anderen Änderungen?

| Stand | Beide Patches | Prototyp-Tests |
|---|---|---|
| Änderung aus `claude/warenkorb-rest` (eba8891c9) | passen | 54 von 54 |
| PR 3703 | passen | 54 von 54 |
| beide zusammen | passen | 54 von 54 |

**Unabhängig davon stoßen die beiden anderen Änderungen aneinander:** in `#gruppenKeys`. Von Hand lösen: die Zeile `abwaehlbar: …` aus PR 3703 in `this.#zeilen.map(…)` übernehmen.

## Tests

- Prototyp: alle 53 Fälle grün (Node zählt den Rahmen mit: 54), davon 9 zur kleinen Fassung (6 Fälle, 3 Gegenproben) und einer zur Lücke im großen Vorschlag.
- Browserfreie Warenkorb-Tests (27 Dateien): mit beiden Fassungen je 252 von 252 grün.
- Browsertests für Kasse, Netzfehler und Zurück-Speicher (4 Dateien, Chromium und WebKit), in einer Wegwerf-Kopie: Unverändert scheitern sie mit beiden Fassungen, weil sie die Mengen aus dem Formular lesen. Mit umgestellter Kassen-Attrappe (Abnahme Punkt 1) sind es bei der kleinen Fassung 191 von 191.
- Dieselben umgestellten Browsertests: heutige Quelle 191 von 191. Beim großen Vorschlag scheitert „Plus gespeichert, Antwort verloren“ in beiden Browsern jedes Mal (P3 oben). Ein weiterer WebKit-Fall scheiterte dort einmal bei stark ausgelastetem Rechner und lief in zwei Wiederholungen durch.

## Nicht geprüft

- Echtes iPhone und Firefox. WebKit nur drei Fälle.
- Versteckter Tab und Zurück-Speicher im echten Shop.
- Zubehör nur mit zwei Testzeilen und gesetzter `_Gruppe`, nicht über den Rechner eingelegt.
- Die kleine Fassung als echtes Theme (Vorschau).

## Was bei der kleinen Fassung bleibt

B zeigt weiter den alten Stand, bis der Kunde etwas ändert oder neu lädt. „+“ in B rechnet deshalb weiter auf der alten Menge (aus 8 wird 3). Die Beratungsfelder eines alten Tabs können neuere Angaben überschreiben.

## Abnahme vor dem Einbau

1. Kassen-Attrappen in `warenkorb-kasse-sperre`, `warenkorb-netzfehler-kasse` und `warenkorb-zurueck-speicher` umstellen: Sie lesen die Mengen aus dem Formular und müssen künftig den Warenkorb der Shop-Attrappe mitrechnen.
2. Die kleinen Fälle aus `zwei-tabs.test.mjs` als Browsertest nach `qa/tests/` übernehmen.
3. Kasse aus zwei Tabs in der Vorschau, 390 px und Desktop.
4. Zweiter Blick auf den PR-Diff und Ja des Benutzers, weil es den Weg zur Kasse betrifft. Nach PR 3703 und außerhalb der Kern-Ruhe ab 18.01.

# Erster Entwurf (großer Vorschlag)

Unverändert vom Verfasser, in zwei Punkten von der Prüfung überholt: 422 kommt seltener als hier angenommen, und Punkt 1 des Vorschlags hat die Lücke „verlorene Menge“.

### Befund an der heutigen Quelle

| Lage | Verhalten heute |
|---|---|
| Fenster nebeneinander, A setzt 2 auf 8, B tippt „Zur Kasse“ | Die 8 wird ohne Meldung auf 2 zurückgesetzt |
| Fenster nebeneinander, danach „+“ in B | B rechnet auf der alten Menge: aus 8 wird 3 |
| Versteckter Tab B kommt nach vorn | Kein Abruf, „Zur Kasse“ endet mit 422 |
| A leert den Warenkorb | B bietet „Zur Kasse“ weiter an, 422 |
| B kommt aus dem Zurück-Speicher, eine Zeile fehlt | Stand wird geholt, der erste Tipp verfällt aber |

Das stille Überschreiben ist schwerer als der gemeldete Fehler 422: Der Kunde bestellt eine falsche Menge und merkt es höchstens in der Kasse.

Ursache: Das Formular schickt alle gezeigten Mengen (`updates[<Zeilen-Key>]`) noch einmal mit, und ein Tab erfährt nichts von Änderungen im anderen.

### Vorschlag

1. **Kasse ohne Mengen.** Beim Tipp auf „Zur Kasse“ fallen die `updates[…]`-Felder aus dem Formular (`formdata`). Sie sind dann schon gespeichert. Damit gibt es weder 422 noch Überschreiben, auch wenn B nichts von der Änderung weiß. Ohne JavaScript bleibt alles wie bisher.
2. **Marke im Browser-Speicher.** Jede Änderung schreibt `tp-korb-marke` (nur Zeit und Zufallszahl), beim Senden und nach der Antwort. Sichtbare Tabs holen über das `storage`-Ereignis sofort den neuen Stand, versteckte erst beim Zurückkommen. Mit nur einem Tab entsteht im Normalfall kein zusätzlicher Abruf.
3. **Ein Tipp genügt, wenn nur Zeilen fehlen.** Der wartende Tipp geht nach dem Abruf weiter. Bei neuen Zeilen, anderer Menge, leerem Warenkorb oder Sperre vom Shop sieht der Kunde erst den neuen Stand.
4. **Ungewisse Menge vor der Kasse prüfen.** Ging die Antwort auf eine Mengenänderung verloren, wird erst geholt. Der erste Entwurf hatte hier eine Lücke: Die unsichtbar gespeicherte Menge wäre zur Kasse gegangen. Ein eigener Test hält das fest.

Kein BroadcastChannel: Er kann den Zurück-Speicher des Browsers stören, und `storage` leistet hier dasselbe.

### Belege

- Prototyp: 42 Fälle grün, davon 5 zum heutigen Verhalten, 24 zum Vorschlag und 13 Gegenproben. In jeder Gegenprobe fehlt ein Baustein, und der zugehörige Fall scheitert.
- Browserfreie Bestandstests mit der vorgeschlagenen Fassung: 75 von 75 grün, mit der heutigen Quelle ebenso.

### Nicht getestet

- Echter Browser (Chromium, WebKit), echtes Neuzeichnen durch `morph.js`, echte `formdata`- und `storage`-Ereignisse
- `POST /cart` mit `checkout`, aber ohne `updates`, im echten Shop. **Davon hängt Punkt 1 ab.**
- `npm run -s pruefen` und `npm test`: Beide starten Browser

### Restgefahren

1. Hängt die Anfrage von A noch vor dem Shop, während B zur Kasse geht, zeigt die Kasse kurz den alten Inhalt. Überschrieben wird nichts.
2. „+“ in B, während die Anfrage von A noch unterwegs ist: Es gilt, was beim Shop zuletzt ankommt. Nur eine Sperre über alle Tabs (Web Locks) schlösse das; dafür scheint der Fall zu selten.
3. Der Musterweg verlässt die Seite nach dem Einlegen ohne `cart:update` und schreibt keine Marke. B zeigt dann den alten Inhalt, die Kasse stimmt trotzdem.
4. Beratungsfelder (`attributes[…]`, etwa Telefon) gehen weiter mit. Ein alter Tab kann dort neuere Angaben überschreiben. Eigener Punkt, hier nicht gelöst.
5. Ohne Verbindung bleibt es beim heutigen Weg: Der Tipp lädt den Warenkorb, offline also die Fehlerseite des Browsers. Neu ist nur das Nachholen, sobald das Netz zurück ist.

### Abnahme vor dem Einbau

1. Im echten Shop messen: `POST /cart` nur mit `checkout` führt mit unveränderten Mengen zur Kasse, bei leerem Warenkorb zurück zum Warenkorb. Scheitert das, entfällt Punkt 1.
2. Browsertests in Chromium und WebKit mit zwei Seiten im selben Kontext: versteckt, nebeneinander, leer, Zurück-Speicher, offline, langsame Antwort, jeweils auf Warenkorbseite und im Fenster, bei 390 px und Desktop.
3. Erwartungen anpassen in `warenkorb-kasse-sperre`, `warenkorb-netzfehler-kasse` und `warenkorb-zurueck-speicher`: Sie lesen die Mengen aus dem Formular und müssen künftig den Warenkorb der Shop-Attrappe prüfen. „Plus gespeichert, Antwort verloren“ zeigt neu erst die 3 und geht mit dem zweiten Tipp weiter.
4. Genau eine Kasse je Tipp, auch bei doppeltem Tippen. Mit einem Tab kein zusätzlicher Abruf.
5. Zweiter Blick auf den PR-Diff und Ja des Benutzers, weil es den Weg zur Kasse betrifft.

Zu entscheiden: ob der Kunde einen Hinweis sieht, wenn sich der Warenkorb durch einen anderen Tab ändert. Der Prototyp zeigt keinen.
