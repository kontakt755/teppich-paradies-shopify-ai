# Suche: Vorschlag B – Flor-Begriffe (2026-12-17)

Änderung in `snippets/tp-suche-thema.liquid`: drei neue Regeln. Bei „velours“, „schlinge“, „hochflor“ kommen bis zu 8 lieferbare Produkte der jeweiligen Kategorie nach vorn (gleiche Mechanik wie „auslegware“, Farbwörter greifen weiter).

| Wort | Kategorie-Handle | Prüfung (curl, 2026-12-17) |
|---|---|---|
| velours | `teppichboden-velours` | HTTP 200; `/collections/velours` leitet dorthin um |
| schlinge | `teppichboden-schlinge` | HTTP 200; `/collections/schlinge` leitet dorthin um |
| hochflor | `teppichboden-hochflor` | HTTP 200; `/collections/hochflor` leitet dorthin um |

Schutz: Steht „teppich“ im Begriff, aber nicht „teppichboden“ (z. B. „hochflor teppich“), greift die Regel nicht, weil das den Wohnteppich meint. Fehlt die Kategorie oder ist sie leer, entfällt sie wie bei den bestehenden Regeln.

Nicht geprüft: Anzahl lieferbarer Produkte je Kategorie (Storefront-JSON gesperrt) und Darstellung in der Vorschau. Beides vor dem Merge in der Preview ansehen.
