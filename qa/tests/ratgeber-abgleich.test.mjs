import assert from 'node:assert/strict';
import test from 'node:test';
import {
  argumente, normalisiereBody, sollFelder, istFelder, unterschiede, waehleQuelle, lauf, planeRueckweg, artikelAusExport, dateiZugang, datumsZeile, ABFRAGE,
} from '../../scripts/ratgeber-abgleich.mjs';

const meta = (extra = {}) => ({
  handle: 'a', blog: 'ratgeber-teppichboden', title: 'A', status: 'veroeffentlicht', tags: ['Pflege'],
  seo: { title: 'Titel A', description: 'Beschreibung A' },
  metafields: { kurzantwort: 'Kurz.', cta: ['rechner', 'muster'] },
  ...extra,
});
const HTML = '<p>Hallo</p>\n<!-- Notiz -->\n<p>Welt</p>\n';

/** Shop-Attrappe: haelt Artikel im Speicher, versteht die drei Aufrufe des Skripts. */
function shop(artikel, { schluckeBody = false } = {}) {
  const aufrufe = [];
  const admin = (query, variablen = {}, { mutation = false } = {}) => {
    aufrufe.push({ query, variablen, mutation });
    if (/articles\(/.test(query)) return { articles: { nodes: artikel.map(a => structuredClone(a)), pageInfo: { hasNextPage: false, endCursor: null } } };
    if (/articleUpdate/.test(query)) {
      const a = artikel.find(x => x.id === variablen.id);
      if (variablen.article.body !== undefined && !schluckeBody) a.body = variablen.article.body;
      if (variablen.article.tags) a.tags = variablen.article.tags;
      return { articleUpdate: { article: { id: a.id }, userErrors: [] } };
    }
    if (/metafieldsSet/.test(query)) {
      for (const m of variablen.metafields) {
        const a = artikel.find(x => x.id === m.ownerId);
        const alias = { 'ratgeber.cta': 'cta', 'global.title_tag': 'seoTitel', 'global.description_tag': 'seoBeschreibung', 'ratgeber.ueberarbeitet_am': 'ueberarbeitetAm' }[`${m.namespace}.${m.key}`];
        a[alias] = { value: m.value };
      }
      return { metafieldsSet: { userErrors: [] } };
    }
    if (/metafieldsDelete/.test(query)) return { metafieldsDelete: { userErrors: [] } };
    throw new Error(`Unerwartete Abfrage: ${query}`);
  };
  return { admin, aufrufe, mutationen: () => aufrufe.filter(a => a.mutation) };
}

const shopArtikel = (extra = {}) => ({
  id: 'gid://shopify/Article/1', handle: 'a', blog: { handle: 'ratgeber-teppichboden' },
  body: '<p>Hallo</p>\n\n<p>Welt</p>', tags: ['Pflege'],
  cta: { value: '["rechner","muster"]' }, seoTitel: { value: 'Titel A' }, seoBeschreibung: { value: 'Beschreibung A' },
  ...extra,
});

test('Argumente: --handle sammelt, unbekannte Flags brechen ab', () => {
  assert.deepEqual(argumente(['--handle', 'a,b', '--handle', 'c']).handles, ['a', 'b', 'c']);
  assert.equal(argumente(['--schreiben', '--alle']).alle, true);
  assert.throws(() => argumente(['--los']), /Unbekanntes Argument/);
  assert.throws(() => argumente(['--handle']), /--handle braucht/);
});

test('Body: Leerraum und Kommentare zaehlen nicht, Text schon', () => {
  assert.equal(normalisiereBody('<p>Hallo</p>\n\n  <p>Die   Welt</p> '), normalisiereBody('<p>Hallo</p><p>Die Welt</p>'));
  assert.equal(normalisiereBody('<p>a</p><!-- x --><p>b</p>'), normalisiereBody('<p>a</p><p>b</p>'));
  assert.notEqual(normalisiereBody('<p>Hallo</p>'), normalisiereBody('<p>Hallo!</p>'));
  // So formatiert Shopify gespeicherten Text um (gelesen 2026-12-22).
  assert.equal(normalisiereBody('<ol>\n<li>\n<strong>A</strong> Text</li>\n</ol><tr>\n<th>x</th>\n</tr>'), normalisiereBody('<ol>\n<li><strong>A</strong> Text</li>\n</ol><tr><th>x</th></tr>'));
  // Geschuetztes Leerzeichen: Quelle schreibt &nbsp;, der Shop liefert teils das Zeichen U+00A0 (gelesen 2026-12-23).
  assert.equal(normalisiereBody('<tr><th>&nbsp;</th><th>5&nbsp;m</th></tr>'), normalisiereBody('<tr>\n<th>\u00a0</th>\n<th>5\u00a0m</th>\n</tr>'));
});

test('Gleicher Stand: keine Unterschiede', () => {
  assert.deepEqual(unterschiede(sollFelder(meta(), HTML), istFelder(shopArtikel())), []);
});

test('Unterschiede je Feld; Tags ohne Reihenfolge, CTA mit', () => {
  const ist = istFelder(shopArtikel({ body: '<p>Alt</p>', tags: ['Pflege', 'Alt'], cta: { value: '["muster","rechner"]' }, seoTitel: null }));
  const u = unterschiede(sollFelder(meta(), HTML), ist);
  assert.deepEqual(u.map(x => x.feld), ['body', 'tags', 'cta', 'seoTitel']);
  assert.ok(u.every(x => x.schreibbar));
  assert.deepEqual(unterschiede(sollFelder(meta({ tags: ['B', 'A'] }), HTML), istFelder(shopArtikel({ tags: ['A', 'B'] }))), []);
});

test('Leere Quelle loescht nichts im Shop: gemeldet, aber nicht schreibbar', () => {
  const u = unterschiede(sollFelder(meta({ seo: {}, metafields: { kurzantwort: 'Kurz.', cta: [] } }), HTML), istFelder(shopArtikel()));
  assert.deepEqual(u.map(x => [x.feld, x.schreibbar]), [['cta', false], ['seoTitel', false], ['seoBeschreibung', false]]);
});

test('Quelle: nur freigegeben/veroeffentlicht ohne Sperrgrund', () => {
  const q = waehleQuelle([
    { meta: meta(), html: HTML },
    { meta: meta({ handle: 'b', status: 'freigegeben' }), html: HTML },
    { meta: meta({ handle: 'c', status: 'entwurf' }), html: HTML },
    { meta: meta({ handle: 'd', status: 'fachpruefung' }), html: HTML },
    { meta: meta({ handle: 'e', status: 'weiterleiten' }), html: HTML },
    { meta: meta({ handle: 'f' }), html: '<p>PRUEFEN</p>' },
  ]);
  assert.deepEqual(q.offen.map(a => a.meta.handle), ['a', 'b']);
  assert.deepEqual(q.gesperrt.map(a => a.handle), ['c', 'd', 'e', 'f']);
});

const quelle = (...liste) => waehleQuelle(liste.map(m => ({ meta: m, html: HTML })));

test('Lesemodus schreibt nie, meldet Abweichungen und fehlende Artikel', () => {
  const s = shop([shopArtikel({ body: '<p>Alt</p>' })]);
  const r = lauf({ quelle: quelle(meta(), meta({ handle: 'neu' })), admin: s.admin, optionen: argumente([]) });
  assert.equal(s.mutationen().length, 0);
  assert.deepEqual(r.abweichend.map(a => [a.handle, a.unterschiede.map(u => u.feld)]), [['a', ['body']]]);
  assert.deepEqual(r.fehltImShop, ['neu']);
  assert.equal(r.exitCode, 1);
});

test('Gleicher Handle in zwei Blogs wird nicht verwechselt', () => {
  const s = shop([shopArtikel({ id: 'x', blog: { handle: 'anderer-blog' }, body: '<p>Fremd</p>' }), shopArtikel()]);
  const r = lauf({ quelle: quelle(meta()), admin: s.admin, optionen: argumente([]) });
  assert.equal(r.abweichend.length, 0);
  assert.equal(r.exitCode, 0);
});

test('--schreiben ohne --handle oder --alle bricht ab, bevor etwas gelesen wird', () => {
  const s = shop([shopArtikel({ body: '<p>Alt</p>' })]);
  assert.throws(() => lauf({ quelle: quelle(meta()), admin: s.admin, optionen: argumente(['--schreiben']) }), /--handle .* oder --alle/);
  assert.equal(s.aufrufe.length, 0);
});

test('--schreiben --handle: nur der genannte Artikel, Rollback vor dem Schreiben, Gegenprobe danach', () => {
  const s = shop([
    shopArtikel({ body: '<p>Alt</p>', seoTitel: null, tags: ['Alt'] }),
    shopArtikel({ id: 'gid://shopify/Article/2', handle: 'b', body: '<p>Auch alt</p>' }),
  ]);
  const ablauf = [];
  const r = lauf({
    quelle: quelle(meta(), meta({ handle: 'b' })), admin: (...a) => { if (a[2]?.mutation) ablauf.push('schreiben'); return s.admin(...a); },
    optionen: argumente(['--schreiben', '--handle', 'a']),
    sichere: rollback => { ablauf.push('rollback'); r0 = rollback; return '/tmp/rollback.json'; },
  });
  assert.equal(ablauf[0], 'rollback');
  assert.deepEqual(r0.artikel, [{ id: 'gid://shopify/Article/1', handle: 'a', blog: 'ratgeber-teppichboden', vorher: { body: '<p>Alt</p>', tags: ['Alt'], seoTitel: null } }]);
  assert.ok(s.mutationen().every(m => (m.variablen.id || m.variablen.metafields[0].ownerId) === 'gid://shopify/Article/1'));
  assert.deepEqual(r.geschrieben.map(g => [g.handle, g.ok]), [['a', true]]);
  assert.deepEqual(r.abweichend.map(a => a.handle), ['b']);
  assert.equal(r.exitCode, 1); // b ist weiter offen
});
let r0;

test('--schreiben --alle schreibt alle Abweichungen; danach Exit 0', () => {
  const s = shop([shopArtikel({ cta: null }), shopArtikel({ id: 'gid://shopify/Article/2', handle: 'b', tags: [] })]);
  const r = lauf({ quelle: quelle(meta(), meta({ handle: 'b' })), admin: s.admin, optionen: argumente(['--schreiben', '--alle']), sichere: () => 'x' });
  assert.equal(r.geschrieben.length, 2);
  assert.equal(r.exitCode, 0);
  const satz = s.mutationen().find(m => /metafieldsSet/.test(m.query)).variablen.metafields[0];
  assert.deepEqual([satz.namespace, satz.key, satz.type, satz.value], ['ratgeber', 'cta', 'list.single_line_text_field', '["rechner","muster"]']);
});

test('Gegenprobe zaehlt, nicht userErrors: kommt der Body nicht an, ist der Lauf FEHL', () => {
  const s = shop([shopArtikel({ body: '<p>Alt</p>' })], { schluckeBody: true });
  const r = lauf({ quelle: quelle(meta()), admin: s.admin, optionen: argumente(['--schreiben', '--handle', 'a']), sichere: () => 'x' });
  assert.deepEqual(r.geschrieben.map(g => [g.ok, g.offen]), [[false, ['body']]]);
  assert.equal(r.exitCode, 1);
});

test('Genannter Handle, der gesperrt oder unbekannt ist, bricht ab statt still zu fehlen', () => {
  const s = shop([shopArtikel()]);
  const q = waehleQuelle([{ meta: meta({ status: 'entwurf' }), html: HTML }]);
  assert.throws(() => lauf({ quelle: q, admin: s.admin, optionen: argumente(['--schreiben', '--handle', 'a']), sichere: () => 'x' }), /a: .*entwurf/);
  assert.throws(() => lauf({ quelle: quelle(meta()), admin: s.admin, optionen: argumente(['--handle', 'gibtsnicht']) }), /gibtsnicht/);
  assert.equal(s.mutationen().length, 0);
});

test('Rueckweg: alter Wert wird gesetzt, vorher leeres Metafeld geloescht', () => {
  const p = planeRueckweg({ id: 'gid://shopify/Article/1', vorher: { body: '<p>Alt</p>', tags: ['Alt'], seoTitel: null, cta: ['muster'] } });
  assert.deepEqual(p.artikel, { body: '<p>Alt</p>', tags: ['Alt'] });
  assert.deepEqual(p.setzen.map(m => [m.key, m.value]), [['cta', '["muster"]']]);
  assert.deepEqual(p.loeschen, [{ ownerId: 'gid://shopify/Article/1', namespace: 'global', key: 'title_tag' }]);
});

test('Export aus dem MCP: mit/ohne data, mehrere Seiten; Fremdes bricht ab', () => {
  const seite = n => ({ data: { articles: { nodes: [shopArtikel({ id: n })], pageInfo: {} } } });
  assert.deepEqual(artikelAusExport([seite('1'), seite('2').data]).map(a => a.id), ['1', '2']);
  assert.throws(() => artikelAusExport({ data: { products: { nodes: [{ title: 'x' }] } } }), /--abfrage/);
});

test('Export-Weg: --schreiben sendet nichts, sammelt Mutationen, legt Rollback ab und meldet nichts als geschrieben', () => {
  const z = dateiZugang({ data: { articles: { nodes: [shopArtikel({ body: '<p>Alt</p>', cta: null })] } } });
  let rollback;
  const r = lauf({ quelle: quelle(meta()), admin: z.admin, optionen: argumente(['--schreiben', '--handle', 'a']), sichere: x => { rollback = x; return 'x'; }, gegenlesen: false });
  assert.deepEqual(rollback.artikel[0].vorher, { body: '<p>Alt</p>', cta: null });
  assert.deepEqual(r.geplant, [{ handle: 'a', felder: ['body', 'cta'] }]);
  assert.deepEqual(r.geschrieben, []);
  assert.equal(r.exitCode, 1);
  assert.equal(z.mutationen.length, 2);
  assert.deepEqual(z.mutationen[0].variables, { id: 'gid://shopify/Article/1', article: { body: '<p>Hallo</p>\n\n<p>Welt</p>' } });
});

test('Export ohne body: Artikeltext wird nicht verglichen und nie geschrieben, der Lauf zaehlt das', () => {
  const { body, ...ohne } = shopArtikel({ tags: ['Alt'] });
  const z = dateiZugang([ohne]);
  const r = lauf({ quelle: quelle(meta()), admin: z.admin, optionen: argumente([]), gegenlesen: false });
  assert.deepEqual(r.abweichend[0].unterschiede.map(u => u.feld), ['tags']);
  assert.equal(r.ohneBody, 1);
});

// ─── Überarbeitungsdatum (Issue 3530): nur auf ausdrueckliche Kennzeichnung ───

const HEUTE = '2027-01-20';
const altesDatum = { ueberarbeitetAm: { value: '2026-10-02' } };
const schreibe = (artikel, args, extra = {}) => {
  const s = shop(artikel, extra);
  let rollback;
  const r = lauf({ quelle: quelle(...artikel.map(a => meta({ handle: a.handle }))), admin: s.admin, optionen: argumente(['--schreiben', ...args]), sichere: x => { rollback = x; return 'x'; }, heute: HEUTE });
  const datum = s.mutationen().flatMap(m => m.variablen.metafields || []).filter(m => m.key === 'ueberarbeitet_am');
  return { r, s, rollback, datum };
};

test('ohne Kennzeichnung: Text wird geschrieben, Datum bleibt, die Ausgabe sagt es', () => {
  const { r, s, datum } = schreibe([shopArtikel({ body: '<p>Alt</p>', ...altesDatum })], ['--handle', 'a']);
  assert.deepEqual(r.geschrieben, [{ handle: 'a', felder: ['body'], ok: true, offen: [] }]);
  assert.deepEqual(datum, []);
  assert.equal(s.admin('articles(').articles.nodes[0].ueberarbeitetAm.value, '2026-10-02');
  assert.match(datumsZeile(r.geschrieben[0].felder, r.datum), /^Überarbeitungsdatum unverändert/);
});

test('--gross-ueberarbeitet: Datum heute nur beim genannten Artikel, alter Wert im Rollback', () => {
  const { r, rollback, datum } = schreibe([
    shopArtikel({ body: '<p>Alt</p>', ...altesDatum }),
    shopArtikel({ id: 'gid://shopify/Article/2', handle: 'b', body: '<p>Alt</p>', ueberarbeitetAm: null }),
  ], ['--alle', '--gross-ueberarbeitet', 'a']);
  assert.deepEqual(datum, [{ ownerId: 'gid://shopify/Article/1', namespace: 'ratgeber', key: 'ueberarbeitet_am', type: 'date', value: HEUTE }]);
  assert.deepEqual(rollback.artikel.map(a => a.vorher), [{ body: '<p>Alt</p>', ueberarbeitetAm: '2026-10-02' }, { body: '<p>Alt</p>' }]);
  assert.ok(r.geschrieben.every(g => g.ok));
  assert.equal(datumsZeile(r.geschrieben[0].felder, r.datum), `Überarbeitungsdatum: ${HEUTE} (als große Überarbeitung gekennzeichnet)`);
  assert.match(datumsZeile(r.geschrieben[1].felder, r.datum), /unverändert/);
});

test('Rueckweg stellt das alte Datum wieder her oder loescht ein vorher leeres', () => {
  const plan = wert => planeRueckweg({ id: 'x', vorher: { ueberarbeitetAm: wert } });
  assert.deepEqual(plan('2026-10-02').setzen.map(m => m.value), ['2026-10-02']);
  assert.deepEqual(plan(null).loeschen.map(m => m.key), ['ueberarbeitet_am']);
});

test('--gross-ueberarbeitet ohne Textaenderung, ohne --schreiben oder ausserhalb von --handle bricht ab, ohne zu schreiben', () => {
  const s = shop([shopArtikel({ tags: ['Alt'], ueberarbeitetAm: null })]);
  const los = args => lauf({ quelle: quelle(meta(), meta({ handle: 'b' })), admin: s.admin, optionen: argumente(args), sichere: () => assert.fail('kein Rollback erwartet') });
  assert.throws(() => los(['--schreiben', '--handle', 'a', '--gross-ueberarbeitet', 'a']), /keinen Artikeltext/);
  assert.throws(() => los(['--handle', 'a', '--gross-ueberarbeitet', 'a']), /nur zusammen mit --schreiben/);
  assert.throws(() => los(['--schreiben', '--handle', 'a', '--gross-ueberarbeitet', 'b']), /nicht unter --handle/);
  assert.throws(() => argumente(['--gross-ueberarbeitet', '--schreiben']), /mindestens einen Handle/);
  assert.equal(s.mutationen().length, 0);
});

test('Gegenprobe prueft auch das Datum', () => {
  const s = shop([shopArtikel({ body: '<p>Alt</p>', ueberarbeitetAm: null })]);
  const admin = (q, v, o) => (/metafieldsSet/.test(q) ? { metafieldsSet: { userErrors: [] } } : s.admin(q, v, o));
  const r = lauf({ quelle: quelle(meta()), admin, optionen: argumente(['--schreiben', '--handle', 'a', '--gross-ueberarbeitet', 'a']), sichere: () => 'x', heute: HEUTE });
  assert.deepEqual(r.geschrieben.map(g => [g.ok, g.offen]), [[false, ['ueberarbeitetAm']]]);
  assert.equal(r.exitCode, 1);
});

test('Datum im Shop ist keine Abweichung; alter Export ohne das Feld bricht nur bei Kennzeichnung ab', () => {
  assert.deepEqual(unterschiede(sollFelder(meta(), HTML), istFelder(shopArtikel(altesDatum))), []);
  assert.match(ABFRAGE, /ueberarbeitetAm: metafield\(namespace: "ratgeber", key: "ueberarbeitet_am"\)/);
  assert.throws(() => schreibe([shopArtikel({ body: '<p>Alt</p>' })], ['--handle', 'a', '--gross-ueberarbeitet', 'a']), /neu exportieren/);
});

test('Export-Weg: Kennzeichnung landet als eigene Mutation in der Datei', () => {
  const z = dateiZugang([shopArtikel({ body: '<p>Alt</p>', ueberarbeitetAm: null })]);
  const r = lauf({ quelle: quelle(meta()), admin: z.admin, optionen: argumente(['--schreiben', '--handle', 'a', '--gross-ueberarbeitet', 'a']), sichere: () => 'x', gegenlesen: false, heute: HEUTE });
  assert.deepEqual(r.geplant, [{ handle: 'a', felder: ['body', 'ueberarbeitetAm'] }]);
  assert.equal(z.mutationen.at(-1).variables.metafields[0].value, HEUTE);
});

test('Abbruch zwischen Text und Datum: Meldung nennt den Ausweg, auch beim zweiten Aufruf; der Rueckweg macht ihn wieder moeglich', () => {
  const s = shop([shopArtikel({ body: '<p>Alt</p>', ueberarbeitetAm: null })]);
  let kaputt = true;
  let rollback;
  const admin = (q, v, o) => { if (kaputt && /metafieldsSet/.test(q)) throw new Error('503'); return s.admin(q, v, o); };
  const los = () => lauf({ quelle: quelle(meta()), admin, optionen: argumente(['--schreiben', '--handle', 'a', '--gross-ueberarbeitet', 'a']), sichere: x => { rollback = x; return '/privat/rollback-1.json'; }, heute: HEUTE });

  assert.throws(los, e => /a: Schreiben abgebrochen - 503/.test(e.message) && /--zurueck \/privat\/rollback-1\.json/.test(e.message) && /ueberarbeitet_am/.test(e.message));
  kaputt = false;
  const vorher = s.mutationen().length;
  assert.throws(los, e => /keinen Artikeltext/.test(e.message) && /--zurueck <rollback-Datei/.test(e.message) && /Shopify-Admin/.test(e.message));
  assert.equal(s.mutationen().length, vorher, 'der zweite Aufruf schreibt nichts');

  s.admin('articleUpdate', { id: rollback.artikel[0].id, article: planeRueckweg(rollback.artikel[0]).artikel }, { mutation: true });
  const r = los();
  assert.deepEqual(r.geschrieben, [{ handle: 'a', felder: ['body', 'ueberarbeitetAm'], ok: true, offen: [] }]);
});
