import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Rollen-Freigabeliste fuer die Dashboard-API (Pruefung 2026-12-07).
//
// darfPfad() in scripts/serve-dashboard.mjs ist eine SPERRliste: was nicht in
// NUR_INHABER steht, darf jeder Angemeldete (Rolle "lesen" nur lesend). Ein
// neuer Pfad in der Routen-Regex war deshalb schon mehrfach zunaechst fuer
// Mitarbeiter offen (Protokoll, Angebote, Org-Pruefung). Dieser Test macht die
// Zuordnung ausdruecklich: jede Route steht in genau einer der drei Listen
// unten. Eine neue Route laesst ihn rot werden, bis jemand entschieden hat, wer
// sie nutzen darf. Das Laufzeitverhalten aendert er nicht.

// Nur Inhaber - muss mit NUR_INHABER im Server uebereinstimmen.
const NUR_INHABER_ERWARTET = [
  'sonderposten/bestand',
  'sync',
  'activity',
  'agent-runs',
  'benutzer',
  'team/liste',
  'team/aendern',
  'sitzungen/abmelden',
  'social/link-neu',
  'social/sperren',
  'einkauf/kennzahlen',
  'protokoll',
  'org/pruefen',
  'verbrauch/claude',
  'dolmetscher/stand',
  'ausschreibungen/liste',
  'seo/monitor',
];

// Eigene Regel in darfPfad() (nicht die Rolle allein).
const EIGENE_REGEL = [
  'onlineshop/gewinn', 'onlineshop/ampel', // darfOnlineshop() in operations/lib/onlineshop-gewinn.mjs
];

// Alle Angemeldeten (Rolle "lesen" nur lesend). Einkaufspreise fuer Mitarbeiter: Entscheidung 24.11.
const MITARBEITER_ERLAUBT = [
  'capabilities',
  'version',
  'prozesse/links',
  'einkauf/kettelversand',
  'einkauf/versand-vorbereitung',
  'einkauf/versandtarife',
  'einkauf/bestellungen',
  'einkauf/produktstatus',
  'einkauf/klaerung',
  'einkauf/auftragsstatus',
  'einkauf/bestell-warten',
  'einkauf/shopify-abgleich',
  'einkauf/lieferanten',
  'einkauf/lieferant',
  'einkauf/bestellmail',
  'einkauf/angebot-bestelltexte', // Kundenname und Ware ohne Preise, erst mit Schalter; "lesen" 403
  'einkauf/musterlager',
  'einkauf/musterlager-farben',
  'einkauf/reste-abgleich',
  'einkauf/mustersperre',
  'einkauf/belege',
  'lexikon/liste',
  'lexikon/druckliste',
  'lexikon/etiketten-status',
  'lexikon/produkt',
  'lexikon/mengenhilfe',
  'kunden/suche',
  'kunden/detail',
  'kunden/rueckrufe',
  'kunden/muster-anrufe',
  'kunden/serviceanfragen',
  'kunden/liste',
  'angebote/liste',
  'angebote/lexware', // Nachfass-Liste mit Betrag seit 23.12.2026 (Inhaber); "lesen" 403, Abschlussquote nur Inhaber
  'warenkoerbe/liste',
  'bestand/liste',
  'erfuellung/liste',
  'shopwache/status',
  'aktualisierung',
  'aktualisierung/status',
  'aktualisierung/start',
  'kunden/bestellungen',
  'kunden/musteretiketten',
  'kunden/ratgeber-druck',
  'kunden/ratgeber-vorlage',
  'kunden/muster-begleitblatt-druck',
  'kunden/muster-begleitblatt',
  'kunden/muster-packen',
  'kunden/musterwirkung',
  'kunden/muster-texte',
  'kunden/nachfassen-abmelden',
  'kunden/nachfassen-senden',
  'kunden/liefertermin-senden',
  'kunden/bestellung-fertig',
  'kunden/bestellung-abhaken',
  'kunden/lieferzeit-anfrage',
  'kunden/faelle',
  'kunden/fall-marke',
  'org/liste',
  'org/zu-kunde',
  'org/eintrag',
  'org/kennzahlen',
  'org/export',
  'fotos/neu',
  'fotos/liste',
  'fotos/produkt',
  'social/zugaenge',
  'mein-passwort',
  'org/analyse',
  'org/neu',
  'org/aendern',
  'org/kommentar',
  'org/liste-einfuegen',
  'org/anhang',
  'org/anhang-lesen',
  'akquise/liste',
  'akquise/aendern',
  'akquise/referenz',
  'hausverwaltungen/liste',
  'hausverwaltungen/speichern',
  'einkauf/kundentermin',
  'einkauf/liefertermin-absprache',
  'sonderposten/liste',
  'sonderposten/verkauft',
  'bildrechte/liste',
  'laden/zahlen',
  'laden/post-ordner', // Rolle "lesen" bekommt im Server 403
  'laden/post-liste',
  'laden/post-mail',
  'laden/post-anhang',
  'laden/post-kunde',
  'laden/post-vorgaenge',
  'laden/post-vorgang',
  'laden/post-schreibt',
  'laden/post-senden',
  'laden/post-verschieben',
  'laden/post-gelesen',
  'laden/post-entwurf',
  'laden/post-baustein',
  'laden/post-abwesend',
  'laden/uebersicht',
  'laden/zustaendig',
  'laden/aufgabe-erledigt',
  'laden/uebergabe',
  'laden/aufgabe',
  'laden/telefonisch',
  'heute/rotstand',
  'fehler/melden',
  'fehler/liste',
  'werkbank/fragen',
  'werkbank/antworten',
  'freigaben/liste',
  'freigaben/abhaken',
  'freigaben/uebernehmen',
  'fehler/bild',
  'etiketten/mac-druck',
  'dolmetscher/verlauf',
  'dolmetscher/senden',
];

const quelle = fs.readFileSync(new URL('../../../scripts/serve-dashboard.mjs', import.meta.url), 'utf8');

function routenAusRegex() {
  const m = quelle.match(/pathname\.match\(\/\^\\\/api\\\/\(\?:\(([^)]*)\)\|tasks/);
  assert.ok(m, 'Routen-Regex in handleApi nicht gefunden - Test an die neue Form anpassen');
  return m[1].split('|').map((x) => x.replace(/\\\//g, '/'));
}

function nurInhaberAusQuelle() {
  const m = quelle.match(/const NUR_INHABER = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(m, 'NUR_INHABER nicht gefunden');
  return [...m[1].replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

test('jede API-Route ist ausdruecklich einer Rolle zugeordnet', () => {
  const routen = routenAusRegex();
  const zugeordnet = new Set([...NUR_INHABER_ERWARTET, ...EIGENE_REGEL, ...MITARBEITER_ERLAUBT]);
  const fehlen = routen.filter((r) => !zugeordnet.has(r));
  assert.deepEqual(fehlen, [], `Neue API-Route ohne Rollenentscheidung: ${fehlen.join(', ')} - entweder in NUR_INHABER (scripts/serve-dashboard.mjs) und NUR_INHABER_ERWARTET oder in MITARBEITER_ERLAUBT eintragen`);
  const tot = [...zugeordnet].filter((r) => !routen.includes(r));
  assert.deepEqual(tot, [], `In der Freigabeliste, aber keine Route mehr: ${tot.join(', ')}`);
});

test('jede Route steht in genau einer Liste', () => {
  const alle = [...NUR_INHABER_ERWARTET, ...EIGENE_REGEL, ...MITARBEITER_ERLAUBT];
  assert.deepEqual(alle.filter((r, i) => alle.indexOf(r) !== i), []);
});

test('NUR_INHABER im Server stimmt mit der Freigabeliste ueberein', () => {
  assert.deepEqual(nurInhaberAusQuelle().sort(), [...NUR_INHABER_ERWARTET].sort());
});
