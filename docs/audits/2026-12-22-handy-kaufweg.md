# Handy-Kaufweg: Produktseite bis Kasse (Issue 2996), 22.12.2026

Live-Shop, Playwright-WebKit, 390 × 844 (is_mobile, kein seitlicher Überlauf: scrollWidth = innerWidth = 390) und
1440 × 900. Vier Warenkörbe: Teppichboden 3 m, Teppich nach Maß 80 × 150 cm, Unterlage (auch mit Klickvinyl), Muster.
„Zur Kasse“ nur bis zur ersten Kassenseite, nichts bestellt, Warenkörbe geleert.

**Ergebnis:** Kein technischer Fehler hält Handy-Kunden auf. Es gibt mehrere kleine Hürden im letzten Schritt; fünf davon
sind im Entwurf behoben. Ob sie die Lücke Handy gegen Desktop erklären, ist nicht belegt.

## Hürden, nach vermuteter Wirkung

| # | Hürde | Beleg | Stand |
|---|---|---|---|
| 1 | Muster-Warenkorb liest sich wie eine Bestätigung: „kostenlos“, „So geht es weiter: Ihre Muster kommen …“, nirgends steht, dass noch nichts bestellt ist | Sichtprüfung; dazu GA4 14.–20.12. am Handy: 9 Ansichten der Muster-Warenkorbseite, 1 Tipp auf „Zur Kasse“ (sehr kleine Zahl). Der Text ist am Desktop derselbe | im Entwurf |
| 2 | Versandkosten fehlen neben „Zur Kasse“. Die Leiste zeigt nur den Link „Details zu Versand und Lieferung“, der aus dem Warenkorb hinausführt | Link 150 × 17 px, links neben dem Knopf. Die Versandkarte beginnt im Schubfach bei Y 626 (Teppichboden) bzw. Y 753 (zwei Artikel); die Leiste deckt ab Y 739 zu | im Entwurf |
| 3 | Nach dem Tipp auf „Zur Kasse“ sieht der Knopf unverändert aus, bis die Kasse da ist | Keine Rückmeldung im Code. Bisherige Messungen im Issue: 1 bis 5 s | im Entwurf |
| 4 | Berechnete Zeilen sind hoch: „Menge ergibt sich aus dem Maß.“ und „Zum Produkt“ belegen eigene Zeilen | Zeile Teppich nach Maß 278 px im Schubfach, 302 px auf der Seite | im Entwurf |
| 5 | Das Rabattfeld steht direkt unter den Artikeln, vor den Versandkosten | schiebt die Versandkarte 65 px tiefer | im Entwurf |
| 6 | Hinweis zur Weihnachtspause: fünf Zeilen vor dem ersten Artikel | erster Artikel im Schubfach erst bei Y 183 | offen, läuft am 3.1. aus |
| 7 | PayPal, Apple Pay und Co. gibt es erst in der Kasse, nicht im Warenkorb | Theme-Einstellung `show_accelerated_checkout_buttons` ist aus | offen, Entscheidung Inhaber |
| 8 | Muster brauchen den Umweg Produktseite → Musterseite → Warenkorb → Kasse | vier Seiten, schon am 14.12. notiert | offen |
| 9 | Schubfach öffnet verzögert nach „In den Warenkorb“ | 1,6 bis 3,2 s (Teppichboden) | offen, Festpreis- und Rechnerlogik |

**Ohne Befund:** „Zur Kasse“ ist in allen Körben frei (Y 768, 173 × 48 px), auch bei 320 und 360 px. Schließen,
Entfernen, Plus und Minus sind 44 × 44 px. Nach dem Öffnen des Schubfachs springt nichts. In der Konsole stehen nur
Meldungen von Shopify selbst (401 auf `sf_private_access_tokens`) und einmal „ResizeObserver loop“.

## Was der Entwurf ändert

1. Muster-Warenkorb: erster Schritt „**Noch nicht bestellt:** „Zur Kasse“ wählen und Lieferadresse eintragen – ohne Zahlung.“
2. Leiste nennt die Kosten: „Versandkostenfrei“ oder „zzgl. 4,99 € Versand“, gleiche Bedingungen und Werte wie die Karte. Der Link steht weiter in der Karte.
3. Ladekreis im Knopf nach dem Tipp. Nie gesperrt; nach 8 s und nach „Zurück“ wieder normal.
4. „Zum Produkt“ steht am Handy neben Maß und Papierkorb, der Satz „Menge ergibt sich aus dem Maß.“ klein darunter.
5. Rabattfeld hinter Versandkosten und Verlegeanfrage.

| Handy, 390 px | vorher | nachher |
|---|---:|---:|
| Zeile Teppich nach Maß, Schubfach / Seite | 278 / 302 px | 218 / 242 px |
| Versandkarte Teppichboden, Schubfach / Seite | Y 626 / 757 | Y 498 / 629 |
| Versandkarte Teppich nach Maß, Schubfach / Seite | Y 550 / 681 | Y 422 / 553 |
| Versandkarte zwei Artikel, Schubfach / Seite | Y 753 / 868 | Y 685 / 800 |

Bei zwei Artikeln liegt die Karte auf der Warenkorbseite weiter unter der Leiste; die Kosten stehen jetzt aber in der Leiste.

## Belege zum Wortlaut

- „ohne Zahlung“: Die Kasse mit einem kostenlosen Muster zeigt „Ihre Bestellung ist kostenlos. Keine Zahlung notwendig.“ Der Zusatz erscheint nur, wenn ausschließlich Muster im Warenkorb liegen und der Gesamtbetrag 0 € ist.
- „Versandkostenfrei“ ohne „in Deutschland“: Der Shop liefert nur nach Deutschland (Admin-API `shipsToCountries`: DE; in der Kasse ist Deutschland das einzige Land). Die Versandkarte nennt Deutschland weiterhin.

## Geprüft im Development-Theme

- 320, 360, 390, 768, 1024 und 1440 px: kein Überlauf, Knopf frei.
- Leiste und Karte wechseln beim Ändern der Menge gemeinsam (21,99 € → 65,97 € → 21,99 €), auf Seite und im Schubfach.
- Ungültiger Rabattcode zeigt die Fehlermeldung, Entfernen leert den Warenkorb, keine Skriptfehler.
- Ladekreis erscheint 1 bis 2 ms nach dem Tipp, auf der Seite und im Schubfach. Die Kasse öffnet; nach „Zurück“ oder nach 8 s ist der Knopf wieder normal.

## Grenzen

- Der Mac war während der Messung stark ausgelastet. Sekundenwerte sind nur grobe Anhaltspunkte.
- Den Fall „Safari zeigt die Seite nach Zurück aus dem Speicher“ hat der Testbrowser nicht erzeugt; er ist auf der Seite und im Schubfach nur mit einem nachgestellten Ereignis geprüft. Kein echtes iPhone.
- Ein gültiger Rabattcode wurde nicht probiert.

## Bilder

- [Schubfach 390 px](2026-12-22-handy-kaufweg/390-schubfach.jpg) · [Warenkorb 390 px](2026-12-22-handy-kaufweg/390-warenkorb.jpg) · [schmale Handys und Ladekreis](2026-12-22-handy-kaufweg/schmal-und-nach-dem-tipp.jpg)
- [Warenkorb 1440 px](2026-12-22-handy-kaufweg/1440-warenkorb.jpg) · [Schubfach 1440 px](2026-12-22-handy-kaufweg/1440-schubfach.jpg) · [Muster 1440 px](2026-12-22-handy-kaufweg/1440-muster.jpg)
