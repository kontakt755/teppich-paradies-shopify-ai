# TP Amazon-Rechnungen (Chrome-Erweiterung, lokal)

Lädt auf amazon.de die Rechnungs-PDFs der gerade angezeigten Bestellungen nach
`Downloads/Amazon-Rechnungen/`. Der Mac-Dienst `belege-eingang` übernimmt sie von dort ins
Rechnungs-Archiv und ordnet sie den Abbuchungen zu.

- Läuft nur auf Klick, nur auf `www.amazon.de`, eine Anfrage nach der anderen. Kein Login, keine
  gespeicherten Zugangsdaten, keine Daten an Dritte (Rechte: `downloads`, `storage`, nur amazon.de).
- Merkt sich geladene Rechnungen; ein zweiter Klick lädt nichts doppelt.
- Bestellungen ohne PDF (Rechnung beim Verkäufer anfordern) stehen nach dem Lauf im Kasten.

## Einmal installieren

1. In Chrome `chrome://extensions` öffnen, oben rechts „Entwicklermodus“ einschalten.
2. „Entpackte Erweiterung laden“ → Ordner `~/tp-dashboard/operations/chrome-amazon-rechnungen` wählen.

## Monatlich

1. amazon.de → „Meine Bestellungen“, Zeitraum auf den Vormonat bzw. „letzte 30 Tage“ stellen.
2. Unten rechts „Rechnungen dieser Seite laden“ klicken; für jede weitere Seite wiederholen.
