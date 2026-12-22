# Verlege-Entfernung × Warenwert: Entwurf der Darstellung (Rundgang-Befund 32)
Nur Entwurf, keine neuen Preise. Quellen: Seite /pages/liefer-verlegeservice (live, 17.12.), `templates/page.verlegung-berlin-nord.json` (FAQ „Was kostet die Anfahrt“). Preise und Wortlaut entscheidet der Inhaber.

## Warum es widersprüchlich wirkt
- Kopfleiste „Verlegeservice bis 50 km“, Kasten „kostenlos … bis 15 km“, „Unter 649 €: ab 39 €“, „Ab 649 € und weiter als 15 km: ab 49 €“. Wer mehr kauft (ab 649 €), sieht 49 € statt 39 €; das liest sich wie „mehr kaufen = mehr Anfahrt“. Tatsächlich sind es zwei Achsen (Warenwert, Entfernung), die der Text nacheinander statt gemeinsam zeigt.
- Zusätzlich nennt die Berlin-Nord-Seite Stufen bis 15 km 39 €, bis 30 km 49 €, bis 50 km 69 €. Die Hauptseite nennt nur „ab 49 €“ für alles über 15 km. Ob 49 € dort die Untergrenze (bis 30 km) meint, ist nicht ausgesprochen: **Inhaber bitte bestätigen, dass die Stufen 39/49/69 für alle Seiten gelten.**

## Entwurf Tabelle (Lieferung/Anfahrt, Rollenware)
| Entfernung (Luftlinie ab Oranienburg) | unter 649 € Warenwert | ab 649 € Warenwert |
|---|---|---|
| bis 15 km | ab 39 € | kostenlos (Lieferung + lose Verlegung) |
| 15–30 km | 49 € | 49 € |
| 30–50 km (Einsatzgebiet) | 69 € | 69 € |
| über 50 km | nicht im Einsatzgebiet | nicht im Einsatzgebiet |
Lose Verlegung (außer ab 649 € und bis 15 km): 8,95 €/m², mind. 129 € je Auftrag. Fixierung/Verklebung ab 9,95 €/m² (Komplettpreis). Fixierung zusätzlich vergünstigt ab 3,95 €/m² bis 15 km.
Zellen 15–50 km: Werte aus der Berlin-Nord-FAQ übernommen; „unter 649 €“ für diese Stufen ist dort nicht ausdrücklich genannt (offen).

## Darstellung
- „Bis 50 km“ in der Leiste als „Einsatzgebiet bis 50 km“, Tabelle direkt unter „Bester Service ab 649 €“, Ein-Satz-Merkhilfe: „Kostenlos nur, wenn beides stimmt: ab 649 € und bis 15 km.“
- Die zwei Kästen „Unter 649 €“ und „Weiter als 15 km“ ersetzt die Tabelle (Aufwand S, `templates/page.liefer-verlegeservice.json` bzw. zugehöriger Abschnitt).
- Handy: Tabelle 3 Spalten, Zeilenköpfe fett, keine Querscroll.
