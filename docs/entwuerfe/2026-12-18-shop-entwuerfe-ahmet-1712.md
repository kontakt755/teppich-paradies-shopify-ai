# Entwürfe aus der Klickrunde vom 17.12.2026 (Stand 18.12.2026)

Nichts davon ist live, nichts gemergt. Theme-Entwürfe liegen im Arbeitstheme
(`--only`-Push), Bilder bei 390 und 1440 px in der Werkbank-Vorlage an Ahmet.
Große Gestaltung geht erst nach der Horizon-Erneuerung im Januar live (w-746).
Keine Preise, Varianten oder Kasseneinstellungen geändert.

| Punkt | Entwurf | Dateien |
|---|---|---|
| w-759 Plakette „Unsere Empfehlung“ | nur Vorschlag der Auswahl (unten), kein Theme-Code nötig | Metafeld `custom.empfehlung`, Anzeige schon in `blocks/_product-card-gallery.liquid` |
| w-761 Handy: häufige Längen mit Gesamtpreis | Schnellwahl 3 / 4 / 5 / 6 m im Rollenware-Rechner | `blocks/tp-rollware-rechner.liquid`, `assets/tp-rollware-rechner.js` (`updateSchnell`) |
| w-729 Startseite „Teppich nach Maß online“ zuerst | Überschrift, Einleitung, Abschnitt „Zwei Wege“ unter dem Hero mit Online größer und zuerst | `templates/index.json` |
| w-737 „Was jetzt passiert“ | neue Seitenvorlage `page.was-jetzt-passiert` + Pflegehinweis-Text (unten) | `sections/tp-info-schritte.liquid`, `templates/page.was-jetzt-passiert.json` |
| w-758 Rückruf + Bewertungsmail | Seitenvorlage `page.rueckruf` (Name, Nummer, E-Mail, ohne Fremd-App) + Mailtext (unten, nicht eingeschaltet) | `sections/tp-rueckruf.liquid`, `templates/page.rueckruf.json` |

## w-759 Vorschlag: wer trägt die Plakette (Verkäufe der letzten 365 Tage)

Quelle: Shopify-Verkaufsbericht nach Produkt, Umsatz brutto (Beträge stehen nur in der Werkbank, nicht im öffentlichen Repository). Markenzusätze der
Titel weggelassen. Stückzahlen bei Maßware sind verzerrt (Einheit cm), deshalb
zählt dort der Umsatz. Ahmet bestätigt; erst dann wird `custom.empfehlung`
gesetzt (Produktdaten, nicht Teil dieses Entwurfs).

| Kategorie | Vorschlag (nach Umsatz) |
|---|---|
| Teppichboden (Meterware) | Plaza SD, Torvana, Alexis, Gerbera |
| Nadelvlies | Basvera, Granelio, Titavo |
| Teppich nach Maß | Modena, Amara, Moonlight, Glycinia |
| Klebevinyl | Dornova Patchwork Beige, nur ein Produkt mit Verkäufen |
| Vinyl von der Rolle | Eichwald Eiche Greige, nur ein Produkt mit Verkäufen |
| Kautschukboden | Gommara |

Bei Teppichboden tragen heute 15 von 17 geprüften Produkten die Plakette (z. B.
Kontura, Vallora, Rivena, Wovena, Regalia); der Vorschlag nimmt sie von den
übrigen weg. Kategorien ohne Verkäufe (Laminat, Parkett, Linoleum) bleiben ohne
Plakette, bis es Zahlen gibt.

## w-737 Pflegehinweise für die Versandmail (ENTWURF, nicht eingetragen)

Als Baustein in der Versandbestätigung (`domains/shopify/benachrichtigungen/`),
je Bodenart ein Block. Hier der Block für Teppich und Teppichboden; weitere
Bodenarten erst nach Freigabe der Struktur. Pflegetipps stehen im Ratgeber, nicht
in der Mail.

```
Sobald Ihre Ware da ist, zwei Hinweise für die ersten Tage:

1. Sehen Sie Maß, Farbe und Kanten direkt nach dem Auspacken an. Fällt etwas
   auf, melden Sie sich bitte bei uns.
2. Rollwellen glätten sich meist von selbst, wenn die Ware ein bis zwei Tage
   flach liegt. Neue Teppiche können anfangs etwas riechen oder flusen; das
   lässt nach.

Pflege und Fleckenentfernung finden Sie im Ratgeber: [Link zum Ratgeber-PDF].
Fragen? Antworten Sie auf diese Mail oder rufen Sie uns an: 03301 573 37 20.
```

Offen (`[NEED]`): Zeit bis Versand und Zustellung für die Seite „Was jetzt
passiert“ erst nach neuer Messung nennen (Messung vom 09.11. durch die
Weihnachtspause überholt); die zwei Angaben für die Terminerinnerung
(Vorbereitung durch den Kunden, Nummer am Einsatztag) fehlen.

## w-758 Bewertungsmail (ENTWURF, nicht eingeschaltet)

Rechtlich: Eine Bewertungsbitte per E-Mail kann ohne Einwilligung als Werbung
gelten (BGH VI ZR 225/17). Deshalb nur an Kunden mit E-Mail-Einwilligung, als
eigene Mail (nie in Bestell-, Versand- oder Rechnungsmails), einmalig. Ob die
Ausnahme für Bestandskunden (§ 7 Abs. 3 UWG) für Warenkäufer reicht, ist
ungeprüft; die Kanzlei-Prüfung (w-245) entfällt laut Ahmet, das Risiko bleibt
beim Einschalten. Der Shopify-Flow startet an der Auslieferung der Bestellung
(Versand), nicht an der Zustellung; „7 Tage nach Lieferung“ heißt im Flow:
7 Tage nach Versand, bei Spedition kann die Ware noch unterwegs sein.

```
Betreff:       Wie war Ihre Erfahrung mit Teppich Paradies?
Vorschautext:  Eine Bewertung bei Google dauert zwei Minuten.

Guten Tag {{ customer.first_name }},

Ihre Bestellung {{ order.name }} wurde vor einigen Tagen versendet. Wie war Ihre
Erfahrung mit uns, von der Beratung bis zur Lieferung?

Wenn Sie mögen, schreiben Sie uns eine Bewertung bei Google. Gern mit einem
Foto vom verlegten Boden, sobald er liegt.

[ Bewertung bei Google schreiben ]

Etwas passt nicht oder Sie haben eine Frage? Antworten Sie auf diese Mail oder
rufen Sie uns an: 03301 573 37 20 (Mo bis Fr 8:30 bis 18:00, Sa 8:30 bis 14:30 Uhr).

Freundliche Grüße
Ihr Team von Teppich Paradies Oranienburg

Sie erhalten diese Nachricht, weil Sie dem Empfang unserer E-Mails zugestimmt haben.
[Abmelden]
```

## Rückruf-Formular: offene Punkte vor dem Livegang

- **Wer ruft wann zurück?** Text „Wir rufen Sie zurück.“ ist neutral; Ahmet legt Zusage und Zeitfenster fest (Einstellung `zusage`).
- **E-Mail ist Pflicht**, weil Shopify für das Kontaktformular eine Antwortadresse braucht (Testabsendung vor Livegang nicht gemacht, siehe Werkbank).
- **Control Center:** Betreff „Rückruf“ ist in `docs/ai-dashboard/lib/serviceanfragen.mjs` noch nicht als Service-Anfrage erkannt; vor dem Livegang dort eintragen.
- **Seite anlegen:** Die Seiten „Was jetzt passiert“ und „Rückruf“ müssen im Admin als Seiten mit der jeweiligen Vorlage angelegt werden (Handle `was-jetzt-passiert`, `rueckruf`); das geschieht erst beim Livegang. Der Link im Entwurf der Seite „Was jetzt passiert“ zeigt auf `/pages/rueckruf`.
