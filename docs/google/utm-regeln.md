# UTM-Regeln fuer TeppichParadies (#53)

Stand 2026-09-29, Google-Abschnitt 2026-12-06. Gilt fuer jeden Link, der von aussen in den Shop fuehrt.

## Grundsatz

**Die automatische Tag-Kennzeichnung (`gclid`) im Ads-Konto muss an sein**
(geprüft 2026-12-01: an). Ads-Conversions und GA4 hängen daran. **Shopify liest
daraus keine Kampagne** – dafür braucht es das „Suffix der finalen URL“ auf
Kontoebene (siehe unten). Weitere UTMs an einzelnen Anzeigen, Kampagnen oder
Zielseiten werden nicht gesetzt. Das Suffix ändert nur der Inhaber.

UTMs gehoeren an **alle anderen** Links: Newsletter, Willkommensmail,
Social Media, Google-Unternehmensprofil, Flyer/QR-Codes, Partnerseiten.

## Schreibweise

- nur Kleinbuchstaben, keine Leerzeichen, keine Umlaute; Woerter mit `-`
- immer alle drei: `utm_source`, `utm_medium`, `utm_campaign`
- `utm_content` nur, wenn es in einer Quelle mehrere Links gibt (z. B. Bild vs. Knopf)
- keine Rabattcodes, Kundendaten oder Lieferantennamen in Parametern

## Feste Werte

| Kanal | utm_source | utm_medium | Beispiel utm_campaign |
|---|---|---|---|
| Google Ads (Suche, Shopping, PMax) | nur Konto-Suffix, siehe unten | – | – |
| Google-Unternehmensprofil | `google` | `organic` | `profil-website`, `profil-produkt` |
| Newsletter / Shopify Messaging | `newsletter` | `email` | `willkommen`, `aktion-2026-10` |
| Transaktionsmails (Versand, Bestellung) | `shopify` | `email` | `versandmail` |
| Instagram (Beitrag, Profil-Link) | `instagram` | `social` | `profil`, `beitrag-<thema>` |
| Facebook | `facebook` | `social` | `beitrag-<thema>` |
| Bezahlte Social-Anzeigen | `facebook` / `instagram` | `paid-social` | `<thema>-<jjjj-mm>` |
| Flyer / Aufkleber / QR-Code | `flyer` | `offline` | `messe-<ort>`, `ausstellung` |
| Partner / Verleger-Empfehlung | `<partner-kurzname>` | `referral` | `empfehlung` |

## Kampagnennamen (Google Ads und uebrige Kanaele gleich benennen)

`<bereich>-<zweck>[-<zeitraum>]`, zum Beispiel:

- `teppichboden-suche` · `teppiche-suche` · `vinyl-suche`
- `verlegeservice-oranienburg`
- `muster-bestellen`
- `aktion-2026-10` (zeitlich begrenzte Aktion)

In Google Ads heissen die Kampagnen genauso. Dann stehen Ads- und
UTM-Zugriffe in GA4 unter demselben Namen nebeneinander.

## Ziel-Seiten (geprueft 2026-09-29, HTTP 200)

- `https://www.teppich-paradies.net/collections/teppichboden`
- `https://www.teppich-paradies.net/collections/teppiche`
- `https://www.teppich-paradies.net/pages/muster`

## Beispiele

```
https://www.teppich-paradies.net/collections/teppichboden?utm_source=newsletter&utm_medium=email&utm_campaign=aktion-2026-10
https://www.teppich-paradies.net/?utm_source=google&utm_medium=organic&utm_campaign=profil-website
https://www.teppich-paradies.net/pages/muster?utm_source=flyer&utm_medium=offline&utm_campaign=ausstellung
```

## So kommt Google in Shopify an

Drei Bausteine landen in der Einstiegs-Adresse:

1. Der **Produktlink im Feed** der Google-&-YouTube-App trägt bei vielen
   Produkten `utm_source=google&utm_medium=product_sync&utm_campaign=sag_organic`
   – egal, ob der Klick kostenlos oder bezahlt ist.
2. Bei **Anzeigenklicks** hängt Google `gad_campaignid=<Kampagnen-ID>` (und
   `gclid`) an.
3. Das **Konto-Suffix** steht dahinter. Bei doppelten Werten nimmt Shopify den
   letzten.

| Konto-Suffix | Shopping-Anzeige in Shopify | Such-Anzeige in Shopify |
|---|---|---|
| `utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={adgroupid}&utm_term={keyword}` | Kampagnen-ID | Kampagnen-ID |
| `utm_term={keyword}` (26.11. bis 03.12.2026) | `sag_organic` oder ohne Quelle | ohne Quelle und Kampagne |

Die Kürzung vom 26.11. war damit die Ursache dafür, dass Shopify ab dem 27.11.
fast keine bezahlten Besuche mehr nach Kampagne zeigte; die Besuche selbst kamen
weiter an (Werkbank w-502, belegt mit den Ziel-Adressen in Google Ads und den
Shopify-Sitzungen je `gad_campaignid`).

**Seit 03.12.2026 abends steht wieder das volle Suffix** (oberste Zeile; per
GAQL `customer.final_url_suffix` am 06.12. gelesen). Shopify-Sitzungen mit
`gad_campaignid`: 04.12. 45 mit `utm_medium=cpc` / 32 ohne, 05.12. 78 / 11,
06.12. 56 / 16. Ein Rest ohne `utm_*` bleibt, die Regel unten zählt ihn trotzdem.
Befundbericht: `docs/analyse/werbemessung-2026-12-06.md`.

## Bezahlt oder nicht

Regel als Funktion: `operations/lib/werbeherkunft.mjs` (`googleHerkunft`).

| Merkmal des Besuchs | zählt als |
|---|---|
| `gad_campaignid` einer eigenen Kampagne | **bezahlt**, auch bei `sag_organic` oder ohne `utm_*` |
| `gad_campaignid` einer anderen Kampagne | Anzeige aus einem fremden Konto, getrennt zählen |
| `sag_organic` in der vollen Adresse, kein `gad_campaignid` | kostenloser Eintrag |
| nur Bestelldaten mit `sag_organic` | **unklar** |

- Die frühere Regel „`sag_organic` ist nicht bezahlt“ ist **falsch**, sobald das
  Suffix keine Kampagnen-ID setzt.
- Die Admin-API liefert `customerJourneySummary…landingPage` ohne den Teil ab
  dem Fragezeichen. Je Bestellung ist die Kampagne deshalb nur sichtbar, wenn
  das Suffix `utm_campaign={campaignid}` setzt.
- Eigene Kampagnen-IDs: Google Ads, `SELECT campaign.id, campaign.name FROM campaign`
  (auch entfernte Kampagnen gehören dazu).

Sitzungen je Kampagne (ShopifyQL, gilt unabhängig vom Suffix):

```
FROM sessions SHOW sessions
WHERE human_or_bot_session = 'human' AND landing_page_url CONTAINS 'gad_campaignid=<Kampagnen-ID>'
GROUP BY utm_campaign TIMESERIES day SINCE -14d UNTIL today
```

Kostenlose Einträge:

```
FROM sessions SHOW sessions
WHERE human_or_bot_session = 'human' AND utm_campaign = 'sag_organic' AND landing_page_url NOT CONTAINS 'gad_campaignid'
TIMESERIES day SINCE -14d UNTIL today
```

## Auswertung in GA4

Berichte → Akquisition → Traffic-Akquisition, Dimension
„Sitzung – Quelle/Medium" bzw. „Sitzung – Kampagne". Eine eigene Segmentierung
ist erst sinnvoll, wenn Zugriffe da sind; die Werte oben sind so gewaehlt, dass
die GA4-Standardgruppen (Email, Organic Search, Organic Social, Paid Social, Referral) greifen; `offline` landet dort unter „Unassigned" und wird ueber utm_source gefiltert.

Offen, braucht das Ads-Konto (Inhaber): doppelte Kauf-Conversion bereinigt? (#52)
