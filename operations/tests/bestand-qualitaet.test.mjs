import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  jsonlZuBestand, ladeExport, leseGewichte, pruefeBestand, zusammenfassung, REGELN,
  dateiStamm, istRaumbild, abstand, breitenAusText, linienName, schindeln, jaccard, arbeitsliste, arbeitslisteCsv,
} from '../lib/bestand-qualitaet.mjs';
import { argumente, zielImRepository, cliProxy, BULK_QUERY } from '../scripts/bestand-pruefen.mjs';

// Alle Daten erfunden: Linie "Wolkenmeer", Hersteller "Musterweber".
let n = 0;
function bild(over = {}) {
  n += 1;
  return { id: `gid://shopify/MediaImage/${n}`, art: 'IMAGE', alt: `Bild ${n}`, url: `https://cdn.example/files/bild-${n}.jpg?v=1`, breite: 2000, hoehe: 1500, bytes: 400000 + n, ...over };
}
function produkt(over = {}) {
  n += 1;
  const handle = over.handle ?? `p-${n}`;
  return {
    id: `gid://shopify/Product/${n}`, handle, title: `Produkt ${n}`, status: 'ACTIVE', productType: 'Teppichboden', vendor: 'Musterweber',
    tags: [], createdAt: '2026-01-01T00:00:00Z', onlineStoreUrl: `https://shop.example/products/${handle}`, category: 'Fussboeden',
    description: 'Ein strapazierfaehiger Boden fuer Wohnraeume. Pflege: regelmaessig saugen. Verlegung vollflaechig verkleben. '.repeat(3) + n,
    seo: { title: `SEO ${n}`, description: `Beschreibung ${n}` }, mediaCount: 3, hauptbild: null,
    options: [{ name: 'Farbe', values: ['Grau', 'Blau'] }], collections: ['teppichboden'],
    custom: {}, metafelder: { 'custom.material': { typ: 'single_line_text_field', wert: 'Polyamid' } },
    medien: [bild({ alt: 'Farbe: Grau Raumansicht' }), bild({ alt: 'Farbe: Blau' }), bild()],
    variants: [
      { id: `v${n}a`, sku: `S${n}A`, title: 'Grau', price: '10', image: 'x', selectedOptions: [{ name: 'Farbe', value: 'Grau' }], custom: {}, requiresShipping: true, versandprofil: null },
      { id: `v${n}b`, sku: `S${n}B`, title: 'Blau', price: '10', image: 'y', selectedOptions: [{ name: 'Farbe', value: 'Blau' }], custom: {}, requiresShipping: true, versandprofil: null },
    ],
    ...over,
  };
}
/** Funf unauffaellige Geschwister, damit "ueblich" (80 %, mindestens 5) greift. */
const geschwister = (k = 5, over = {}) => Array.from({ length: k }, () => produkt(over));
const regel = (erg, name) => erg.regeln.find((r) => r.regel === name);
const handles = (erg, name) => regel(erg, name).faelle.map((f) => f.handle);

test('jsonlZuBestand haengt Medien, Metafelder, Sammlungen und Varianten am Produkt an', () => {
  const zeilen = [
    { id: 'gid://shopify/Product/1', handle: 'a', title: 'A', status: 'ACTIVE', productType: 'Teppichboden', tags: [], options: [], mediaCount: { count: 1 }, seo: { title: '', description: null }, description: 'x' },
    { id: 'gid://shopify/MediaImage/9', mediaContentType: 'IMAGE', alt: 'raum', image: { width: 900, height: 600, url: 'u' }, originalSource: { fileSize: 5 }, __parentId: 'gid://shopify/Product/1' },
    { handle: 'teppichboden', __parentId: 'gid://shopify/Product/1' },
    { namespace: 'custom', key: 'material', type: 'single_line_text_field', value: 'Wolle', __parentId: 'gid://shopify/Product/1' },
    { namespace: 'service', key: 'leer', type: 'single_line_text_field', value: '', __parentId: 'gid://shopify/Product/1' },
    { id: 'gid://shopify/ProductVariant/2', sku: 'S', title: 'T', price: '1', selectedOptions: [], image: { url: 'b' }, __parentId: 'gid://shopify/Product/1' },
  ];
  const [p] = jsonlZuBestand(zeilen.map((z) => JSON.stringify(z)).join('\n'));
  assert.deepEqual(p.collections, ['teppichboden']);
  assert.equal(p.medien.length, 1);
  assert.equal(p.hauptbild.breite, 900);
  assert.equal(p.custom.material, 'Wolle');
  assert.ok('custom.material' in p.metafelder);
  assert.ok(!('service.leer' in p.metafelder), 'leere Werte zaehlen nicht');
  assert.equal(p.variants[0].image, 'b');
});

test('Bilder: nur eins, doppelt, zu klein, Farbe ohne Bild, kein Raumbild, Alt fehlt', () => {
  const einBild = produkt({ medien: [bild({ alt: 'Raumbild' })], options: [] });
  const doppelt = produkt({ medien: [bild({ url: 'https://cdn.example/files/a.jpg?v=1', alt: 'raum' }), bild({ url: 'https://cdn.example/files/a_0a1b2c3d-1111-2222-3333-444455556666.jpg?v=2' })] });
  const klein = produkt({ medien: [bild({ breite: 800, hoehe: 600, alt: 'Raum Farbe: Grau Blau' }), bild()] });
  const ohneFarbe = produkt({
    options: [{ name: 'Farbe', values: ['Grau', 'Blau', 'Rot'] }],
    variants: [{ id: 'q', sku: 'Q', price: '1', image: 'x', selectedOptions: [{ name: 'Farbe', value: 'Grau' }], custom: {} }],
    medien: [bild({ alt: 'Farbe: Blau Raumansicht' }), bild()],
  });
  const ohneRaum = produkt({ medien: [bild({ alt: 'Detail' }), bild({ alt: '' })] });
  const zubehoer = produkt({ productType: 'Kleber', medien: [bild({ alt: 'Eimer' }), bild()] });
  const erg = pruefeBestand({ produkte: [einBild, doppelt, klein, ohneFarbe, ohneRaum, zubehoer] });
  assert.ok(handles(erg, 'bild-nur-eins').includes(einBild.handle));
  assert.deepEqual(handles(erg, 'bild-doppelt'), [doppelt.handle]);
  assert.deepEqual(handles(erg, 'bild-unter-1000px'), [klein.handle]);
  assert.ok(handles(erg, 'farbe-ohne-bild').includes(ohneFarbe.handle));
  assert.match(regel(erg, 'farbe-ohne-bild').faelle.find((f) => f.handle === ohneFarbe.handle).text, /1 von 3 Farben ohne eigenes Bild: Rot/);
  assert.ok(handles(erg, 'kein-raumbild').includes(ohneRaum.handle));
  assert.ok(!handles(erg, 'kein-raumbild').includes(zubehoer.handle), 'Zubehoer braucht kein Raumbild');
  assert.ok(handles(erg, 'alt-fehlt').includes(ohneRaum.handle));
});

test('Daten: fehlendes uebliches Feld, Breite Titel gegen Variante, seltener Art-Tag, Farbe nicht im Titel', () => {
  const alle = geschwister(5, { tags: ['art: teppichboden'], metafelder: { 'custom.material': { typ: 't', wert: 'PA' }, 'service.lieferzeit': { typ: 't', wert: '2' } } });
  const ohne = produkt({ tags: ['art: teppichboden'], metafelder: { 'custom.material': { typ: 't', wert: 'PA' } } });
  const breite = produkt({ title: 'Wolkenmeer Teppichboden 400cm', options: [{ name: 'Farbe', values: ['Grau', 'Blau'] }, { name: 'Breite', values: ['400 cm', '500 cm'] }], tags: ['art: teppichboden'], metafelder: alle[0].metafelder });
  const fliese = produkt({ title: 'Wolkenmeer Teppichfliese 50x50', tags: [], metafelder: alle[0].metafelder });
  const tippfehler = produkt({ tags: ['art: tepichboden'], metafelder: alle[0].metafelder });
  const einfarbig = produkt({ title: 'Wolkenmeer Sand', options: [{ name: 'Farbe', values: ['Anthrazit'] }], tags: ['art: teppichboden'], metafelder: alle[0].metafelder });
  // Fuenf einfarbige Geschwister nennen ihre Farbe im Titel, eins auf Englisch - die Art fuehrt die Farbe also im Titel.
  const mitFarbe = ['Grau', 'Blau', 'Rot', 'Beige'].map((f) => produkt({ title: `Wolkenmeer ${f}`, options: [{ name: 'Farbe', values: [f] }], tags: ['art: teppichboden'], metafelder: alle[0].metafelder }));
  const englisch = produkt({ title: 'Wolkenmeer Grey', options: [{ name: 'Farbe', values: ['Grau'] }], tags: ['art: teppichboden'], metafelder: alle[0].metafelder });
  const viele = geschwister(40, { tags: ['art: teppichboden'], metafelder: alle[0].metafelder });
  const erg = pruefeBestand({ produkte: [...alle, ohne, breite, fliese, tippfehler, einfarbig, ...mitFarbe, englisch, ...viele] });
  const df = regel(erg, 'daten-fehlen').faelle.find((f) => f.handle === ohne.handle);
  assert.deepEqual(df.felder, ['service.lieferzeit']);
  assert.match(regel(erg, 'breite-widerspruch').faelle.find((f) => f.handle === breite.handle).text, /nicht im Titel: 500/);
  assert.ok(handles(erg, 'art-widerspruch').includes(fliese.handle));
  assert.ok(handles(erg, 'art-widerspruch').includes(tippfehler.handle));
  assert.deepEqual(handles(erg, 'farbe-titel'), [einfarbig.handle]);
});

test('Metaobjekt-Tippfehler und Filterwerte ohne Produkt', () => {
  const mo = [
    { id: 'gid://shopify/Metaobject/1', type: 'fasermaterial', handle: 'polyamid', displayName: 'Polyamid' },
    { id: 'gid://shopify/Metaobject/2', type: 'fasermaterial', handle: 'polyamidd', displayName: 'Polyammid' },
    { id: 'gid://shopify/Metaobject/3', type: 'fasermaterial', handle: 'wolle', displayName: 'Wolle' },
    { id: 'gid://shopify/Metaobject/4', type: 'nutzungsklasse', handle: 'k32', displayName: 'Klasse 32' },
    { id: 'gid://shopify/Metaobject/5', type: 'nutzungsklasse', handle: 'k33', displayName: 'Klasse 33' },
  ];
  const ref = (ids) => ({ 'custom.fasermaterial': { typ: 'list.metaobject_reference', wert: JSON.stringify(ids) }, 'custom.nk': { typ: 'metaobject_reference', wert: 'gid://shopify/Metaobject/4' } });
  const a = produkt({ metafelder: ref(['gid://shopify/Metaobject/1']) });
  const archiv = produkt({ status: 'ARCHIVED', metafelder: ref(['gid://shopify/Metaobject/3']) });
  const zusatz = { metaobjekte: mo, definitionen: [{ namespace: 'custom', key: 'florart', name: 'Florart', validations: [{ name: 'choices', value: '["Kurzflor","Hochflor"]' }] }] };
  a.metafelder['custom.florart'] = { typ: 'single_line_text_field', wert: 'Kurzflor' };
  const erg = pruefeBestand({ produkte: [a, archiv], zusatz });
  const tipp = regel(erg, 'metaobjekt-tippfehler').faelle;
  assert.equal(tipp.length, 1, 'Klasse 32/33 ist gewollt, Polyamid/Polyammid nicht');
  assert.match(tipp[0].text, /Polyamid.*Polyammid/);
  const ohne = handles(erg, 'filterwert-ohne-produkt');
  assert.ok(ohne.includes('fasermaterial:polyamidd'));
  assert.ok(ohne.includes('fasermaterial:wolle'));
  assert.ok(ohne.includes('nutzungsklasse:k33'));
  assert.ok(ohne.includes('custom.florart:Hochflor'));
  assert.ok(!ohne.includes('custom.florart:Kurzflor'));
  assert.match(regel(erg, 'filterwert-ohne-produkt').faelle.find((f) => f.handle === 'fasermaterial:wolle').text, /nur an Entwurf\/Archiv/);
});

test('Zuordnung: Hauptkategorie fehlt, Produkt ohne Filterwerte, Linie mit Farbluecke', () => {
  const ref = { 'custom.fasermaterial': { typ: 'list.metaobject_reference', wert: '["gid://shopify/Metaobject/1"]' } };
  const alle = geschwister(5, { metafelder: ref });
  const ohneKat = produkt({ collections: ['sonstiges'], metafelder: ref });
  const ohneFilter = produkt({ metafelder: {} });
  const rolle = produkt({ title: 'Wolkenmeer Teppichboden 400cm', options: [{ name: 'Farbe', values: ['Grau', 'Blau', 'Rot', 'Sand'] }], metafelder: ref });
  const mass = produkt({ title: 'Wolkenmeer Teppich nach Mass', productType: 'Teppich nach Maß', options: [{ name: 'Farbe', values: ['Grau', 'Blau', 'Rot'] }], collections: ['teppiche'] });
  const erg = pruefeBestand({ produkte: [...alle, ohneKat, ohneFilter, rolle, mass] });
  assert.ok(handles(erg, 'kategorie-typ').includes(ohneKat.handle));
  assert.ok(handles(erg, 'ohne-filterwerte').includes(ohneFilter.handle));
  const luecke = regel(erg, 'linie-luecke').faelle;
  assert.deepEqual(luecke.map((f) => f.handle), [mass.handle]);
  assert.match(luecke[0].text, /Sand/);
});

test('Erreichbarkeit: archiviert ohne 301, Weiterleitung ins Leere; ohne Daten "nicht geprueft"', () => {
  const aktiv = produkt({ handle: 'neu' });
  const alt = produkt({ handle: 'alt', status: 'ARCHIVED' });
  const altMit = produkt({ handle: 'alt2', status: 'ARCHIVED' });
  const zusatz = { kollektionen: [{ handle: 'teppichboden' }], weiterleitungen: [
    { path: '/products/alt2', target: '/products/alt' },
    { path: '/products/x', target: '/collections/gibt-es-nicht' },
    { path: '/products/y', target: '/products/neu' },
  ] };
  const erg = pruefeBestand({ produkte: [aktiv, alt, altMit], zusatz });
  assert.deepEqual(handles(erg, 'archiviert-ohne-weiterleitung'), ['alt']);
  assert.deepEqual(handles(erg, 'weiterleitung-ins-leere').sort(), ['/products/alt2', '/products/x']);
  const ohne = pruefeBestand({ produkte: [aktiv], zusatz: { fehlt: { weiterleitungen: 'Access denied' } } });
  assert.equal(regel(ohne, 'archiviert-ohne-weiterleitung').anzahl, null);
  assert.match(regel(ohne, 'archiviert-ohne-weiterleitung').nichtGeprueft, /Access denied/);
});

test('Texte/SEO: leer, doppelt, kurz, gleichlautend, Pflege/Verlegung, veraltete Angaben', () => {
  const text = 'Dieser robuste Boden eignet sich fuer Wohnzimmer Flur und Buero. Pflege mit dem Staubsauger. Verlegung vollflaechig verklebt auf ebenem Untergrund mit passendem Kleber. Lieferung als Rollenware in vielen Farben ab Lager.';
  const a = produkt({ title: 'Wolkenmeer', description: `Wolkenmeer ${text}`, seo: { title: 'Gleich', description: 'x' } });
  const b = produkt({ title: 'Sternfeld', description: `Sternfeld ${text}`, seo: { title: 'Gleich', description: 'y' } });
  const kurz = produkt({ description: 'Kurz.', seo: { title: '', description: '' } });
  const ohnePflege = produkt({ description: 'Ein Boden mit sehr vielen Worten ohne Hinweise. '.repeat(6) + 'Verlegung schwimmend.' });
  const mass = (min, b, l) => ({ 'service.mindestpreis': { typ: 'number_decimal', wert: String(min) }, 'service.max_breite_cm': { typ: 'number_integer', wert: String(b) }, 'service.max_laenge_cm': { typ: 'number_integer', wert: String(l) } });
  const alt = produkt({ description: `${text} Mindestpreis 99 € und maximal 500 x 600 cm.`, metafelder: mass(129, 500, 1000) });
  // Dieselbe Angabe ist bei einer Linie mit 600 cm Hoechstlaenge richtig; ohne Metafeld kein Urteil.
  const richtig = produkt({ description: `${text} Mindestpreis 129 € und maximal 500 x 600 cm.`, metafelder: mass(129, 500, 600) });
  const ohneMetafeld = produkt({ description: `${text} Mindestpreis 99 € und maximal 500 x 600 cm.`, metafelder: {} });
  const erg = pruefeBestand({ produkte: [a, b, kurz, ohnePflege, alt, richtig, ohneMetafeld, ...geschwister(3)] });
  assert.ok(handles(erg, 'seo-fehlt').includes(kurz.handle));
  assert.ok(handles(erg, 'seo-doppelt').includes(a.handle) && handles(erg, 'seo-doppelt').includes(b.handle));
  assert.ok(handles(erg, 'text-kurz').includes(kurz.handle));
  const gruppe = regel(erg, 'text-gleich').faelle.filter((f) => f.mitglieder.includes(a.handle));
  assert.equal(gruppe.length, 1, 'eine Gruppe, ein Befund');
  assert.ok(gruppe[0].mitglieder.includes(b.handle));
  assert.equal(gruppe[0].anzahl, gruppe[0].mitglieder.length);
  assert.ok(handles(erg, 'pflege-verlegung-fehlt').includes(ohnePflege.handle));
  const veraltet = regel(erg, 'veraltete-angabe').faelle;
  assert.deepEqual(veraltet.map((f) => f.handle), [alt.handle, alt.handle]);
  assert.match(veraltet.map((f) => f.text).join(' '), /service\.mindestpreis ist 129 €.*500 × 1000 cm|500 × 1000 cm.*service\.mindestpreis ist 129 €/);
});

test('kein Raumbild nur in Produktarten, in denen die Erkennung greift', () => {
  const mitRaum = geschwister(5);
  const ohneRaum = produkt({ medien: [bild({ alt: 'Detail' }), bild({ alt: 'Flaeche' })] });
  const wohn = Array.from({ length: 6 }, () => produkt({ productType: 'Wohnteppich', medien: [bild({ alt: 'Teppich' }), bild()] }));
  const erg = pruefeBestand({ produkte: [...mitRaum, ohneRaum, ...wohn] });
  assert.deepEqual(handles(erg, 'kein-raumbild'), [ohneRaum.handle]);
  assert.ok(erg.hinweise.some((h) => /Wohnteppich nicht erkennbar \(0 von 6/.test(h)));
});

test('Hauptkategorie: Aktionssammlungen und Teppichfliesen zaehlen nicht', () => {
  const alle = geschwister(6, { collections: ['teppichboden', 'black-week-2026'] });
  const ohneAktion = produkt({ collections: ['teppichboden'] });
  const fliese = produkt({ title: 'Wolkenmeer Teppichfliese', tags: ['art: teppichfliese'], collections: ['teppichfliesen'] });
  const erg = pruefeBestand({ produkte: [...alle, ohneAktion, fliese] });
  assert.deepEqual(handles(erg, 'kategorie-typ'), []);
});

test('Zubehoer und Auslauf', () => {
  const erg = 'shopify--discovery--product_recommendation.complementary_products';
  const mit = geschwister(4, { metafelder: { [erg]: { typ: 'list.product_reference', wert: '["gid://shopify/Product/1"]' } } });
  const ohne = produkt({ metafelder: {} });
  const entwurf = produkt({ status: 'DRAFT', tags: ['auslauf'] });
  const gemeldet = produkt({ handle: 'gemeldet' });
  const auslauf = { geprueftAm: '2026-12-21T04:00:00Z', befunde: [{ lieferant: 'A', ergebnis: 'fehlt', kennung: 'X1', handles: ['gemeldet'] }, { lieferant: 'A', ergebnis: 'ohne-muster', kennung: 'X2', handles: [ohne.handle] }] };
  const r = pruefeBestand({ produkte: [...mit, ohne, entwurf, gemeldet], auslauf });
  assert.ok(handles(r, 'zubehoer-fehlt').includes(ohne.handle));
  assert.deepEqual(handles(r, 'auslauf-status').sort(), [entwurf.handle, 'gemeldet'].sort());
});

test('Importpruefung laeuft mit (Praefix import:), Gewicht sortiert, Zusammenfassung', () => {
  const ohneKategorie = produkt({ collections: [], handle: 'ohne-kat' });
  const wichtig = produkt({ handle: 'wichtig', medien: [bild({ alt: 'raum' })] });
  const unwichtig = produkt({ handle: 'unwichtig', medien: [bild({ alt: 'raum' })] });
  const gewichte = leseGewichte('handle;gewicht\nwichtig;500\nunwichtig;1');
  const erg = pruefeBestand({ produkte: [ohneKategorie, unwichtig, wichtig], gewichte });
  assert.ok(handles(erg, 'import:kategorie').includes('ohne-kat'));
  assert.deepEqual(handles(erg, 'bild-nur-eins').slice(0, 2), ['wichtig', 'unwichtig']);
  const text = zusammenfassung(erg, { top: 1 });
  assert.match(text, /bild-nur-eins \[belegt\]: 2 Faelle/);
  assert.match(text, /wichtig \(500\)/);
  assert.ok(!erg.regeln.some((r) => r.regel === 'import:filterfelder'), 'durch daten-fehlen ersetzt');
});

test('Hilfen: Dateistamm, Raumbild, Abstand, Breiten, Linie, Aehnlichkeit', () => {
  assert.equal(dateiStamm('https://cdn.example/files/Boden_A.jpg_?v=1'), 'boden_a.jpg_');
  assert.equal(dateiStamm('https://cdn.example/files/a_0a1b2c3d-1111-2222-3333-444455556666.jpg?v=2'), 'a.jpg');
  assert.ok(istRaumbild({ alt: '', url: 'https://cdn.example/files/RB_Standard.jpg' }));
  assert.ok(!istRaumbild({ alt: 'Detail', url: 'https://cdn.example/files/flaeche.jpg' }));
  assert.equal(abstand('polyamid', 'polyammid'), 1);
  assert.deepEqual(breitenAusText('Teppichboden 400cm 500cm'), [400, 500]);
  assert.deepEqual(breitenAusText('400/500 cm'), [400, 500]);
  assert.equal(linienName({ title: 'Musterweber Wolkenmeer Teppichboden', vendor: 'Musterweber' }), 'wolkenmeer');
  assert.equal(jaccard(schindeln('a b c d e'), schindeln('a b c d e')), 1);
  assert.ok(REGELN.length >= 20);
});

test('Export-Ordner lesen, Argumente, Ziel nie im Repository, CLI-Weg ohne Schreibrecht', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bestand-test-'));
  fs.writeFileSync(path.join(dir, 'produkte.jsonl'), JSON.stringify({ id: 'gid://shopify/Product/1', handle: 'a', title: 'A', status: 'ACTIVE', tags: [], options: [] }) + '\n');
  fs.writeFileSync(path.join(dir, 'zusatz.json'), JSON.stringify({ weiterleitungen: [] }));
  const d = ladeExport(dir);
  assert.equal(d.produkte.length, 1);
  assert.deepEqual(d.zusatz.weiterleitungen, []);
  assert.throws(() => argumente(['--holen']), /--ziel/);
  assert.throws(() => argumente([]), /--export/);
  assert.equal(argumente(['--export', dir, '--top', '5']).top, '5');
  assert.ok(zielImRepository('docs/x'));
  assert.ok(!zielImRepository(dir));
  let aufruf = null;
  const proxy = cliProxy({ ausfuehren: (cmd, args) => { aufruf = args; return '{"shop":{"name":"x"}}'; } });
  assert.deepEqual(await proxy.execute('{ shop { name } }'), { shop: { name: 'x' } });
  assert.ok(!aufruf.includes('--allow-mutations'));
  assert.ok(!/mutation/i.test(BULK_QUERY));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Restrollen brauchen kein Raumbild, aber ein Bild der Schnittkante', () => {
  const rolle = { tags: ['Sonderposten'], medien: [bild({ alt: 'Wolkenmeer Draufsicht' }), bild({ alt: 'Wolkenmeer Flaeche' })] };
  const ohneKante = produkt(rolle);
  const mitKante = produkt({ ...rolle, medien: [bild({ alt: 'Draufsicht' }), bild({ alt: 'Ecke mit Schnittkante' })] });
  const mass = produkt({ ...rolle, productType: 'Teppich nach Maß' });
  const erg = pruefeBestand({ produkte: [...geschwister(6), ohneKante, mitKante, mass] });
  assert.deepEqual(handles(erg, 'kein-raumbild'), []);
  assert.deepEqual(handles(erg, 'restrolle-kante-fehlt'), [ohneKante.handle]);
});

test('Teppich nach Mass: Kante der eigenen Farbe, Skizze und andere Farbe zaehlen nicht', () => {
  const m = (medien) => produkt({ productType: 'Teppich nach Maß', options: [{ name: 'Farbe', values: ['Grau', 'Grau Dunkel'] }], medien });
  const voll = m([bild({ alt: 'Linie | Farbe: Grau | Kettelecke' }), bild({ alt: 'Linie | Farbe: Grau Dunkel | Einfassung (Beispielbild)' })]);
  const teil = m([bild({ alt: 'Linie Kettelteppich | Farbe: Grau | Raumansicht' }), bild({ alt: 'Linie | Farbe: Grau Dunkel | Kettelecke' }), bild({ alt: 'Kante: Gekettelt - Skizze, Grau weicht ab' })]);
  const komma = m([bild({ alt: 'Linie, Grau, Kante' }), bild({ alt: 'Linie, Grau Dunkel, Teppichecke' })]);
  const erg = pruefeBestand({ produkte: [voll, teil, komma] });
  assert.deepEqual(handles(erg, 'kante-fehlt'), [teil.handle]);
  assert.match(regel(erg, 'kante-fehlt').faelle[0].text, /^1 von 2 Farben ohne Bild der eingefassten Kante: Grau$/);
});

test('"pflegeleicht" allein ist kein Pflegehinweis; Arten ohne Mehrheit stehen als Hinweis da', () => {
  const lang = 'Ein Boden mit vielen Worten. '.repeat(10) + 'Verlegung verklebt. ';
  const nur = produkt({ description: `${lang}Robust und pflegeleicht.` });
  const echt = produkt({ description: `${lang}Pflegeleicht: Flecken mit Pflegemittel behandeln.` });
  const vinyl = geschwister(5, { productType: 'Klickvinyl', description: `${lang}Pflegeleicht.` });
  const erg = pruefeBestand({ produkte: [...geschwister(6), nur, echt, ...vinyl] });
  assert.deepEqual(handles(erg, 'pflege-verlegung-fehlt'), [nur.handle]);
  assert.ok(erg.hinweise.some((h) => /Pflegehinweis: Klickvinyl .*0 von 5/.test(h)));
});

test('Arbeitsliste: eine Zeile je Produkt, nach Gewicht, ohne Produkte ohne Nachfrage', () => {
  const a = produkt({ handle: 'viel', title: 'Wolken; "Meer"', medien: [bild({ alt: 'raum', breite: 800, hoehe: 600 })] });
  const b = produkt({ handle: 'wenig', medien: [bild({ alt: 'raum' })] });
  const c = produkt({ handle: 'nichts', medien: [bild({ alt: 'raum' })] });
  const erg = pruefeBestand({ produkte: [c, b, a], gewichte: new Map([['viel', 90], ['wenig', 5]]) });
  const liste = arbeitsliste(erg);
  assert.deepEqual(liste.map((z) => z.handle), ['viel', 'wenig']);
  assert.ok(liste[0].regeln.includes('bild-nur-eins') && liste[0].regeln.includes('bild-unter-1000px'));
  assert.equal(new Set(liste[0].regeln).size, liste[0].regeln.length, 'jede Regel nur einmal');
  const csv = arbeitslisteCsv([{ ...liste[0], titel: '=1+1' }, liste[0]]).split('\n');
  assert.equal(csv[0], 'rang;gewicht;handle;titel;produktart;luecken;befunde');
  assert.match(csv[1], /^1;90;viel;'=1\+1;/, 'Formeln werden nicht ausgefuehrt');
  assert.match(csv[2], /"Wolken; ""Meer"""/);
  assert.equal(argumente(['--export', 'x', '--gewichte', 'g.csv', '--arbeitsliste', 'a.csv']).arbeitsliste, 'a.csv');
  assert.throws(() => argumente(['--export', 'x', '--arbeitsliste', 'a.csv']), /--gewichte/);
});
