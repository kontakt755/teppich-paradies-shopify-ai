# Judge.me Ladeumfang (17.12.2026, nur lesend, Playwright 390 px, oeffentlicher Shop)

- Befund "52,6 KB im Kopf jeder Seite" gilt heute nicht mehr.
- Start, Kategorie (teppichboden), Warenkorb: 0 Judge.me-Anfragen, 0 Skripte/CSS (nur ein Web-Pixel-Eintrag im Inline-JSON von Shopify).
- Produktseite (vorwerk-modena, ohne Bewertungen): genau 1 Anfrage, `loader.js` der App-Einbettung (judgeme-904), 9,97 KB, `defer`, im Head; keine CSS, kein Widget. Auch nach Scrollen ans Ende kommt nichts nach (Bereich bleibt `hidden`, da rating_count < 1).
- Das Widget (~330 KB laut Kommentar) ist schon lazy: `sections/tp-bewertungen.liquid` legt es in ein `<template>` und laedt es erst bei 800 px Naehe, `#bewertungen`/`judgeme_*` in der Adresse, nur wenn Bewertungen existieren.
- Bewertungen stehen nur auf Produktseiten (Section tp-bewertungen in templates/product*.json); keine auf Start/Kategorie/Warenkorb.
- Eingebunden ueber die App-Einbettung (Shopify-Extension), nicht ueber layout/ oder snippets/ des Themes; `config/settings_data.json` enthaelt keinen Judge.me-Eintrag.
- Nicht gemessen: Produkt mit Bewertungen (Widget-Nachladen nach Scroll), Desktop.
- Restpotenzial: die 10 KB `loader.js` laedt auch auf Produktseiten ohne Bewertungen und auf allen Produkttypen.
- Kleinste robuste Aenderung: keine noetig. Falls gewuenscht: im Theme-Editor die Judge.me-App-Einbettung nur dort aktiv lassen, wo sie gebraucht wird (laesst sich pro Seite nicht beschraenken, nur global an/aus; global aus bricht Sterne/Widget). Empfehlung: so lassen, Eintrag "52,6 KB" im Audit als erledigt markieren.
