import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  sammle, baueAbschnitte, rendereInhalt, rendereDatei, inhaltAusDatei, inhaltsHash, pruefeSperre, sperreMeldung,
  leseVersion, naechsteVersion, schreibeVersion, versionPfad, ziele, zweitZiel, waehleVaultDatei, istEigeneDatei,
  vergleicheSkills, zeitText, kurzTitel, MARKE, MAX_TITEL, entprelleDienste,
} from '../lib/stand-datei.mjs';
import { fuehreZusammen as fuehreAusschreibungenZusammen } from '../../docs/ai-dashboard/lib/ausschreibungen.mjs';
import { main, holeEingang } from '../scripts/stand-datei.mjs';
import { STATUS_DATEIEN, liesStatus } from '../lib/routinen.mjs';

// Nur synthetische Daten. Donnerstag, 03.12.2026, 14:40 Uhr Berlin (UTC+1).
const JETZT = new Date('2026-12-03T13:40:00Z');
const vorMin = min => new Date(JETZT.getTime() - min * 60_000).toISOString();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-stand-'));
const GEHEIM = ['Erika Mustermann', 'Geheimweg 7', 'erika@example.net', 'Geheim-Teppich', 'Auftraggeber-Geheim'];

const mf = (namespace, key, value) => ({ namespace, key, value });
const zeile = (id, einkauf = [], lieferant = [], custom = []) => ({
  id: `gid://shopify/LineItem/${id}`, sku: `S-${id}`, title: 'Geheim-Teppich', variantTitle: 'Grau', quantity: 3, currentQuantity: 3, unfulfilledQuantity: 3,
  customAttributes: [],
  variant: {
    id: `gid://shopify/ProductVariant/${id}`, sku: `S-${id}`, title: 'Grau',
    metafields: { nodes: einkauf.map(([k, v]) => mf('einkauf', k, v)) }, lieferant: { nodes: lieferant.map(([k, v]) => mf('lieferant', k, v)) },
    product: { id: `gid://shopify/Product/${id}`, handle: 'testprodukt', title: 'Geheim-Teppich', metafields: { nodes: custom.map(([k, v]) => mf('custom', k, v)) }, grosshandel: { nodes: [] } },
  },
});
const bestellung = (nr, zeilen) => ({
  id: `gid://shopify/Order/9000${nr}`, name: `#${nr}`, createdAt: vorMin(60), cancelledAt: null, closedAt: null,
  displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [], tags: [],
  shippingAddress: { name: 'Erika Mustermann', address1: 'Geheimweg 7' }, email: 'erika@example.net',
  lineItems: { nodes: zeilen },
});
const klar = id => zeile(id, [['lieferant', 'B'], ['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], [['lieferant_b_artikelnummer', 'B-4711']], [['qm_pro_paket', '2,2']]);

const quellen = (extra = {}) => ({
  dienste: () => [
    { id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: false, art: 'netz', meldung: 'Erika Mustermann erika@example.net', letzterErfolg: vorMin(300), zeit: vorMin(20), stumm: false },
    { id: 'lieferbelege', titel: 'Lieferbelege aus dem Postfach', ok: true, art: null, meldung: 'Geheimweg 7', letzterErfolg: vorMin(600), stumm: true },
    { id: 'sekretaer', titel: 'Sekretär-Bericht', ok: true, art: null, letzterErfolg: vorMin(20), stumm: false },
    { id: 'stand-datei', titel: 'Stand-Datei für alle KIs', ok: true, art: null, letzterErfolg: vorMin(20), stumm: false },
  ],
  bestellungen: () => ({ orders: [bestellung(1066, [klar(1)]), bestellung(1067, [zeile(2)])] }),
  ausschreibungen: () => ({
    ordner: [{ name: 'verfahren-1', text: '<!-- uebersicht\nstatus: in-arbeit\ntitel: Eigenes Verfahren\nfrist: 2026-12-18\ntreffer: e\n-->\n' }],
    status: {
      geprueftAm: vorMin(100), neu: [{ id: 'a' }],
      treffer: [
        { id: 'a', titel: 'Bodenbelagsarbeiten Schule', frist: '2026-12-16', auftraggeber: 'Auftraggeber-Geheim' },
        { id: 'b', titel: 'Abgelaufen', frist: '2026-12-02' },
        { id: 'c', titel: `Lang ${'x '.repeat(100)}`, frist: '2026-12-20 10:00' },
        { id: 'd', titel: 'Ohne Frist', frist: null },
        { id: 'e', titel: 'Hat schon einen Ordner', frist: '2026-12-18' },
      ],
    },
  }),
  freigaben: () => null,
  skills: () => [{ name: 'beispiel-skill', fehlt: [], abweichend: [] }],
  ...extra,
});

async function abschnitte(extra) {
  return baueAbschnitte(await sammle({ privat: '/nicht/benutzt', jetzt: JETZT, home: '/nicht/benutzt' }, quellen(extra)), { jetzt: JETZT });
}
const text = a => rendereInhalt(a);

// --- Hilfen -----------------------------------------------------------------------

test('Zeit in Berlin, ungueltig ist null; Titel eine Zeile und gekuerzt', () => {
  assert.equal(zeitText(JETZT), '2026-12-03 14:40');
  assert.equal(zeitText('kein Datum'), null);
  assert.equal(zeitText(null), null);
  assert.equal(kurzTitel('a\n\tb   c'), 'a b c');
  assert.equal(kurzTitel('x'.repeat(300)).length, MAX_TITEL);
  assert.equal(kurzTitel(''), 'Ohne Titel');
});

// --- Positivliste -----------------------------------------------------------------

test('Dienste: Titel, ok/gestoert, feste Art, veraltet, Erfolgszeit; nie die freie Meldung; eigener Lauf fehlt', async () => {
  const t = text(await abschnitte());
  assert.match(t, /- GEL-Dieselzuschlag: gestört, Art: netz, letzter Erfolg: 2026-12-03 09:40/);
  assert.match(t, /- Lieferbelege aus dem Postfach: ok, veraltet, letzter Erfolg: 2026-12-03 04:40/);
  assert.match(t, /- Sekretär-Bericht: ok, letzter Erfolg: 2026-12-03 14:20/);
  assert.ok(!t.includes('Stand-Datei für alle KIs'), 'der eigene Lauf steht nicht in der Liste');
  for (const g of GEHEIM) assert.ok(!t.includes(g), `"${g}" darf nicht im Text stehen`);
});

test('Werkbank-Fassung: Zeit nur bei gestoert/veraltet, gesunde Dienste nur "ok"; Vault behaelt die Zeiten', async () => {
  const q = await sammle({ privat: '/nicht/benutzt', jetzt: JETZT, home: '/nicht/benutzt' }, quellen({ dienste: () => [
    { id: 'a', titel: 'Dienst A', ok: true, letzterErfolg: vorMin(5), stumm: false },
    { id: 'b', titel: 'Dienst B', ok: false, art: 'netz', letzterErfolg: vorMin(300) },
    { id: 'c', titel: 'Dienst C', ok: true, letzterErfolg: vorMin(900), stumm: true },
  ] }));
  const w = rendereInhalt(baueAbschnitte(q, { jetzt: JETZT, zeiten: false }));
  assert.match(w, /^- Dienst A: ok$/m);
  assert.match(w, /^- Dienst B: gestört, Art: netz, letzter Erfolg: 2026-12-03 09:40$/m);
  assert.match(w, /^- Dienst C: ok, veraltet, letzter Erfolg: /m);
  assert.match(rendereInhalt(baueAbschnitte(q, { jetzt: JETZT })), /^- Dienst A: ok, letzter Erfolg: 2026-12-03 14:35$/m);
});

test('Dienste: eine Art, die nicht dem festen Muster entspricht, wird "unbekannt"', async () => {
  const t = text(await abschnitte({ dienste: () => [{ id: 'x', titel: 'Dienst X', ok: false, art: 'Erika Mustermann!', letzterErfolg: null }] }));
  assert.match(t, /- Dienst X: gestört, Art: unbekannt, letzter Erfolg: unbekannt/);
  assert.ok(!t.includes('Erika'));
});

test('Bestellungen: nur Nummern der Bestellungen mit ungeklaertem Einkauf', async () => {
  const t = text(await abschnitte());
  assert.match(t, /## Offene Bestellungen mit ungeklärtem Einkauf\n\n1 Bestellung\(en\): #1067\n/);
  assert.ok(!t.includes('#1066'));
  assert.ok(!t.includes('Geheim-Teppich'));
});

test('Ausschreibungen wie im Control Center: Abgelaufenes und Treffer mit Ordner fallen weg, Fristen sortiert, Titel gekuerzt, kein Auftraggeber', async () => {
  const t = text(await abschnitte());
  assert.match(t, /Offene Treffer: 3, davon neu: 1\. Zuletzt geprüft: 2026-12-03 13:00\./);
  const fristen = t.split('\n').filter(z => z.startsWith('- Frist '));
  assert.deepEqual(fristen.map(z => z.slice(8, 18)), ['2026-12-16', '2026-12-20']);
  assert.ok(fristen.every(z => z.length <= 'Frist 2026-12-16: '.length + MAX_TITEL + 3));
  assert.ok(!t.includes('Abgelaufen'));
  assert.ok(!t.includes('Hat schon einen Ordner'));
  assert.ok(!t.includes('Auftraggeber-Geheim'));
});

test('Ausschreibungen: dieselbe Zusammenfuehrung wie das Control Center (fuehreZusammen, "ungeprueft")', async () => {
  const q = quellen().ausschreibungen();
  const z = fuehreAusschreibungenZusammen({ ordner: q.ordner, status: q.status, heute: '2026-12-03' });
  const t = text(await abschnitte());
  assert.match(t, new RegExp(`Offene Treffer: ${z.ungeprueft.length},`));
  for (const e of z.ungeprueft.filter(x => x.frist)) assert.ok(t.includes(`- Frist ${e.frist.tag}: `));
});

test('Freigaben: ohne die Datei fehlt der Abschnitt, mit ihr stehen Anzahl und Nummern (nur gueltige)', async () => {
  assert.ok(!text(await abschnitte()).includes('## Offene Freigaben'));
  const t = text(await abschnitte({ freigaben: () => ({ offen: [{ nummer: 'F-0a1b2c', text: 'Erika Mustermann' }, { nummer: 'Erika Mustermann' }, { nummer: 'F-ffffff' }] }) }));
  assert.match(t, /## Offene Freigaben\n\n2 offen: F-0a1b2c, F-ffffff\n/);
  assert.ok(!t.includes('Erika'));
  assert.match(text(await abschnitte({ freigaben: () => { throw new Error('kaputt'); } })), /## Offene Freigaben\n\nQuelle nicht lesbar\./);
});

test('Skill-Kopien: gleich, abweichend und nicht vorhanden', async () => {
  const t = text(await abschnitte({ skills: () => [
    { name: 'a', fehlt: [], abweichend: [] },
    { name: 'b', fehlt: [], abweichend: ['SKILL.md', 'x/y.md'] },
    { name: 'c', fehlt: ['Codex'], abweichend: [] },
  ] }));
  assert.match(t, /- a: gleich\n- b: abweichend: SKILL.md, x\/y.md\n- c: nicht vorhanden \(Codex\)/);
});

test('Eine ausgefallene Quelle meldet nur "Quelle nicht lesbar", der Rest laeuft weiter', async () => {
  const t = text(await abschnitte({ bestellungen: () => { throw Object.assign(new Error('Erika Mustermann'), { code: 'EACCES' }); } }));
  assert.match(t, /## Offene Bestellungen mit ungeklärtem Einkauf\n\nQuelle nicht lesbar\./);
  assert.match(t, /## Ausschreibungen/);
  assert.ok(!t.includes('Erika'));
});

test('Verweise am Ende nennen nur Namen', async () => {
  const t = text(await abschnitte());
  assert.match(t, /- Regeln: AGENTS\.md im Shop-Repository\./);
  assert.match(t, /- Aufgaben: Werkbank\./);
  assert.match(t, /`eingang\/`/);
});

// --- Skill-Vergleich --------------------------------------------------------------

test('vergleicheSkills: gleich, abweichend, einseitig, nicht vorhanden (rekursiv per sha256)', () => {
  const home = tmp();
  const paar = [{ name: 'p', a: { name: 'Claude', ordner: 'a' }, b: { name: 'Codex', ordner: 'b' } }];
  const schreibe = (o, rel, inhalt) => { const d = path.join(home, o, rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, inhalt); };
  assert.deepEqual(vergleicheSkills(home, paar), [{ name: 'p', fehlt: ['Claude', 'Codex'], abweichend: [] }]);
  schreibe('a', 'SKILL.md', 'eins'); schreibe('a', 'ref/x.md', 'zwei'); schreibe('a', '.DS_Store', 'egal');
  assert.deepEqual(vergleicheSkills(home, paar)[0].fehlt, ['Codex']);
  schreibe('b', 'SKILL.md', 'eins'); schreibe('b', 'ref/x.md', 'zwei');
  assert.deepEqual(vergleicheSkills(home, paar)[0], { name: 'p', fehlt: [], abweichend: [] });
  schreibe('b', 'ref/x.md', 'anders'); schreibe('b', 'nur-b.md', 'b');
  assert.deepEqual(vergleicheSkills(home, paar)[0].abweichend, ['nur-b.md (fehlt in Claude)', 'ref/x.md']);
  fs.rmSync(path.join(home, 'a', 'SKILL.md'));
  assert.ok(vergleicheSkills(home, paar)[0].abweichend.includes('SKILL.md (fehlt in Claude)'));
});

// --- Schutz -----------------------------------------------------------------------

const sperre = zeilen => pruefeSperre([{ name: 'Test', zeilen }]);

test('Schutz: sauberer Text geht durch (Nummern, Daten, Dateinamen, Fristen)', async () => {
  assert.deepEqual(sperre(['5 Bestellung(en): #1119, #1191', '- Frist 2026-12-16: Bodenbelagsarbeiten', 'SKILL.md, references/angebotsregeln.md', 'F-0a1b2c, 2026-12-03 14:40']), []);
  assert.deepEqual(pruefeSperre(await abschnitte()), []);
});

test('Schutz: jede Sperrart schlaegt an und nennt Art und Abschnitt, nie den Treffer', () => {
  const faelle = [
    ['E-Mail-Adresse', 'Kontakt erika@example.net bitte'],
    ['IBAN', 'DE89 3704 0044 0532 0130 00'],
    ['IBAN', 'DE89370400440532013000'],
    ['Telefonnummer', 'Tel. 03301 123456'],
    ['Telefonnummer', 'Tel. +49 3301 123 456'],
    ['Betrag', 'Summe 1.234,50'],
    ['Betrag', 'nur 12,5 mehr'],
    ['Betrag', 'ab 50 €'],
    ['Betrag', 'Wert 99 EUR'],
    ['Token-ähnliche Zeichenfolge', 'Schluessel abcdef0123456789abcdef0123456789abcdef'],
    ['Token-ähnliche Zeichenfolge', 'QWxhZGRpbjpvcGVuIHNlc2FtZVRva2VuMTIzNDU2Nzg5MA=='],
  ];
  for (const [art, zeile] of faelle) {
    const funde = sperre([zeile]);
    assert.ok(funde.some(f => f.art === art && f.abschnitt === 'Test'), `${art}: "${zeile}" muss anschlagen (gefunden: ${JSON.stringify(funde)})`);
    const meldung = sperreMeldung(funde);
    assert.ok(!meldung.includes(zeile) && !/@|\d{4}/.test(meldung), 'die Meldung enthaelt den Treffer nicht');
    assert.match(meldung, /im Abschnitt „Test“/);
  }
});

test('Schutz: ein Ausschreibungstitel mit Treffer wird ersetzt, der Rest bleibt, Zaehler steht im Abschnitt', async () => {
  const a = await abschnitte({ ausschreibungen: () => ({ ordner: [], status: { geprueftAm: vorMin(10), neu: [], treffer: [
    { id: 'x', titel: 'Parkett, Kontakt info@example.net', frist: '2026-12-10' },
    { id: 'y', titel: 'Budget 1.200,50 für Bodenbelag', frist: '2026-12-11' },
    { id: 'z', titel: 'Sauberer Titel', frist: '2026-12-12' },
  ] } }) });
  const aus = a.find(x => x.name === 'Ausschreibungen');
  assert.equal(aus.ausgelassen, 2);
  const t = rendereInhalt(a);
  assert.match(t, /- Frist 2026-12-10: \(Titel ausgelassen\)\n- Frist 2026-12-11: \(Titel ausgelassen\)\n- Frist 2026-12-12: Sauberer Titel/);
  assert.deepEqual(pruefeSperre(a), []);
});

test('Schutz: ein Ausschreibungstitel mit Treffer stoppt den Lauf nicht, Status traegt Hinweis mit Anzahl ohne Treffer', async () => {
  const u = umgebung();
  const r = await lauf(u, [], { quellen: quellen({ ausschreibungen: () => ({ ordner: [], status: { geprueftAm: vorMin(10), neu: [], treffer: [
    { id: 'x', titel: 'Parkett info@example.net', frist: '2026-12-10' },
  ] } }) }) });
  assert.equal(r.code, 0, r.fehler.join('\n'));
  for (const d of [path.join(u.vault, 'STAND.md'), path.join(u.werkbank, 'STAND.md')]) {
    const t = fs.readFileSync(d, 'utf8');
    assert.match(t, /\(Titel ausgelassen\)/);
    assert.ok(!t.includes('info@example'));
  }
  const s = liesStatus(u.privat, 'stand-datei');
  assert.equal(s.ok, true);
  assert.equal(s.hinweis, '1 Ausschreibungstitel ausgelassen (Schutz)');
  assert.ok(!JSON.stringify(s).includes('info@'));
});

test('Schutz: ein Treffer ausserhalb der Titel bleibt Vollstopp, auch wenn ein Titel ersetzt wurde', async () => {
  const u = umgebung();
  const r = await lauf(u, [], { quellen: quellen({
    dienste: () => [{ id: 'x', titel: 'Dienst erika@example.net', ok: true, letzterErfolg: vorMin(5) }],
    ausschreibungen: () => ({ ordner: [], status: { geprueftAm: vorMin(10), neu: [], treffer: [{ id: 'x', titel: 'Parkett info@example.net', frist: '2026-12-10' }] } }),
  }) });
  assert.equal(r.code, 1);
  assert.deepEqual(fs.readdirSync(u.vault), []);
  assert.match(r.fehler.join('\n'), /Quellen und Dienste/);
  assert.ok(!/Ausschreibungen/.test(r.fehler.join('\n')));
});

test('Schutz: ein einzelner Dienst-Titel mit E-Mail schlaegt im richtigen Abschnitt an', async () => {
  const a = await abschnitte({ dienste: () => [{ id: 'x', titel: 'Dienst erika@example.net', ok: true, letzterErfolg: vorMin(5) }] });
  assert.deepEqual(pruefeSperre(a), [{ art: 'E-Mail-Adresse', abschnitt: 'Quellen und Dienste' }]);
});

// --- Version und Datei ------------------------------------------------------------

test('Version zaehlt nur bei geaendertem Inhalt; kaputte Datei beginnt bei 1', () => {
  const privat = tmp();
  assert.deepEqual(leseVersion(privat), { version: 0, hash: '', gitOffen: false });
  const eins = naechsteVersion(leseVersion(privat), 'h1');
  assert.equal(eins.version, 1);
  schreibeVersion(privat, eins);
  assert.equal(naechsteVersion(leseVersion(privat), 'h1').version, 1, 'gleicher Inhalt, gleiche Version');
  assert.equal(naechsteVersion(leseVersion(privat), 'h2').version, 2);
  fs.writeFileSync(versionPfad(privat), '{kaputt');
  assert.equal(naechsteVersion(leseVersion(privat), 'h1').version, 1);
});

test('Datei: Marke, Version und Zeit stehen im Kopf, der Inhalt ohne sie ist stabil', async () => {
  const a = await abschnitte();
  const d1 = rendereDatei(a, { version: 4, jetzt: JETZT });
  const d2 = rendereDatei(a, { version: 5, jetzt: new Date(JETZT.getTime() + 3_600_000) });
  assert.equal(d1.split('\n')[0], MARKE);
  assert.match(d1, /^Stand-Version: 4$/m);
  assert.match(d1, /^Erzeugt: 2026-12-03 14:40 Uhr \(Europa\/Berlin\)$/m);
  assert.notEqual(d1, d2);
  assert.equal(inhaltAusDatei(d1), rendereInhalt(a));
  assert.equal(inhaltsHash(inhaltAusDatei(d1)), inhaltsHash(inhaltAusDatei(d2)));
  assert.ok(istEigeneDatei(d1) && !istEigeneDatei('# fremd\n'));
});

// --- Ziele ------------------------------------------------------------------------

test('Ziele: Standard, Umgebungsvariable, aus/leer = abgeschaltet', () => {
  const z = ziele({}, '/h');
  assert.equal(z.vault, '/h/.claude/projects/-Users-tristan-teppich-paradies-shopify-ai/memory/STAND.md');
  assert.equal(z.werkbank, '/h/Developer/tp-werkbank/STAND.md');
  assert.deepEqual(ziele({ TP_STAND_VAULT_DATEI: '/x/S.md', TP_STAND_WERKBANK_DATEI: 'aus' }, '/h'), { vault: '/x/S.md', werkbank: null });
  assert.equal(ziele({ TP_STAND_VAULT_DATEI: '' }, '/h').vault, null);
});

test('Vault: fremde STAND.md wird nie ueberschrieben, stattdessen STAND_BETRIEB.md', () => {
  const dir = tmp();
  const stand = path.join(dir, 'STAND.md');
  assert.deepEqual(waehleVaultDatei(stand), { pfad: stand, hinweis: null });
  fs.writeFileSync(stand, `${MARKE}\n# eigene\n`);
  assert.equal(waehleVaultDatei(stand).pfad, stand);
  fs.writeFileSync(stand, '# fremde Notiz\n');
  const w = waehleVaultDatei(stand);
  assert.equal(w.pfad, path.join(dir, 'STAND_BETRIEB.md'));
  assert.match(w.hinweis, /STAND_BETRIEB\.md/);
  fs.writeFileSync(path.join(dir, 'STAND_BETRIEB.md'), '# auch fremd\n');
  assert.equal(waehleVaultDatei(stand).pfad, null);
});

// --- Lauf -------------------------------------------------------------------------

function umgebung(extra = {}) {
  const home = tmp();
  const privat = path.join(home, 'privat');
  const vault = path.join(home, 'vault');
  const werkbank = path.join(home, 'werkbank');
  fs.mkdirSync(privat); fs.mkdirSync(vault); fs.mkdirSync(werkbank);
  const env = { HOME: home, TP_PRIVAT_DIR: privat, TP_STAND_VAULT_DATEI: path.join(vault, 'STAND.md'), TP_STAND_WERKBANK_DATEI: path.join(werkbank, 'STAND.md'), TP_STAND_WERKBANK_ZWEIT: 'aus', ...extra };
  return { home, privat, vault, werkbank, env };
}
function lauf(u, argv = [], extra = {}) {
  const ausgabe = []; const fehler = []; const gitAufrufe = [];
  const deps = {
    env: u.env, jetzt: JETZT, quellen: quellen(), aus: t => ausgabe.push(t), fehler: t => fehler.push(t),
    // `git diff --cached --quiet` endet mit Exit 1, wenn etwas vorgemerkt ist: die Attrappe wirft dann.
    git: (ordner, args) => { gitAufrufe.push([ordner, ...args]); if (args[0] === 'diff') throw new Error('Unterschiede'); return ''; },
    ...extra,
  };
  return main(argv, deps).then(code => ({ code, ausgabe, fehler, gitAufrufe }));
}

test('Trockenlauf: gibt den Text aus, schreibt nichts, kein Git, kein Status, keine Versionsdatei', async () => {
  const u = umgebung();
  const r = await lauf(u, ['--trocken']);
  assert.equal(r.code, 0);
  assert.match(r.ausgabe.join('\n'), /Stand-Version: 1/);
  assert.deepEqual(fs.readdirSync(u.vault), []);
  assert.deepEqual(fs.readdirSync(u.werkbank), []);
  assert.deepEqual(r.gitAufrufe, []);
  assert.deepEqual(fs.readdirSync(u.privat), []);
});

test('Lauf: schreibt Vault und Werkbank, committet und pusht mit festen Argumenten, merkt Version und Status', async () => {
  const u = umgebung();
  const r = await lauf(u);
  assert.equal(r.code, 0, r.fehler.join('\n'));
  for (const d of [path.join(u.vault, 'STAND.md'), path.join(u.werkbank, 'STAND.md')]) assert.match(fs.readFileSync(d, 'utf8'), /^Stand-Version: 1$/m);
  assert.deepEqual(r.gitAufrufe.map(a => a.slice(1)), [
    ['add', '--', 'STAND.md'],
    ['diff', '--cached', '--quiet', '--', 'STAND.md'],
    ['commit', '-m', 'Stand 1', '--', 'STAND.md'],
    ['pull', '--rebase', '--autostash'],
    ['push'],
  ]);
  assert.ok(r.gitAufrufe.every(a => a[0] === u.werkbank));
  assert.ok(!r.gitAufrufe.flat().some(a => /force|^-f$/.test(a)), 'kein force');
  assert.equal(leseVersion(u.privat).version, 1);
  const s = liesStatus(u.privat, 'stand-datei');
  assert.equal(s.ok, true);
});

test('Lauf: unveraenderter Inhalt zaehlt nicht hoch, Werkbank bleibt unberuehrt und ohne Git, Vault bekommt neue Zeit', async () => {
  const u = umgebung();
  await lauf(u);
  const vorher = fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8');
  const spaeter = new Date(JETZT.getTime() + 3_600_000);
  const r = await lauf(u, [], { jetzt: spaeter });
  assert.equal(r.code, 0);
  assert.deepEqual(r.gitAufrufe, []);
  assert.equal(fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8'), vorher);
  assert.match(fs.readFileSync(path.join(u.vault, 'STAND.md'), 'utf8'), /^Stand-Version: 1$/m);
  assert.match(fs.readFileSync(path.join(u.vault, 'STAND.md'), 'utf8'), /Erzeugt: 2026-12-03 15:40/);
  const r2 = await lauf(u, [], { quellen: quellen({ freigaben: () => ({ offen: [{ nummer: 'F-0a1b2c' }] }) }) });
  assert.equal(r2.code, 0);
  assert.match(fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8'), /^Stand-Version: 2$/m);
  assert.equal(r2.gitAufrufe.length, 5);
});

test('Zwei Laeufe mit nur spaeterem letzterErfolg: identischer Werkbank-Text, keine Version, kein Git-Aufruf', async () => {
  const u = umgebung();
  const dienste = min => () => [{ id: 'gel-diesel', titel: 'GEL-Dieselzuschlag', ok: true, art: null, letzterErfolg: vorMin(min), stumm: false }];
  const r1 = await lauf(u, [], { quellen: quellen({ dienste: dienste(50) }) });
  assert.equal(r1.code, 0);
  const wb1 = fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8');
  const vault1 = fs.readFileSync(path.join(u.vault, 'STAND.md'), 'utf8');
  const r2 = await lauf(u, [], { jetzt: new Date(JETZT.getTime() + 3_600_000), quellen: quellen({ dienste: dienste(-10) }) });
  assert.equal(r2.code, 0);
  assert.deepEqual(r2.gitAufrufe, []);
  assert.equal(fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8'), wb1);
  assert.match(wb1, /^- GEL-Dieselzuschlag: ok$/m);
  assert.equal(leseVersion(u.privat).version, 1);
  const vault2 = fs.readFileSync(path.join(u.vault, 'STAND.md'), 'utf8');
  assert.notEqual(vault2, vault1, 'der Vault darf die neuen Zeiten zeigen');
  assert.match(vault2, /GEL-Dieselzuschlag: ok, letzter Erfolg: /);
});

test('Schutz im Lauf: nichts geschrieben, Exit 1, Meldung ohne Treffer, Status rot, Version unveraendert', async () => {
  const u = umgebung();
  const r = await lauf(u, [], { quellen: quellen({ dienste: () => [{ id: 'x', titel: 'Dienst erika@example.net', ok: true, letzterErfolg: vorMin(5) }] }) });
  assert.equal(r.code, 1);
  assert.match(r.fehler.join('\n'), /E-Mail-Adresse im Abschnitt „Quellen und Dienste“/);
  assert.ok(!r.fehler.join('\n').includes('erika'));
  assert.deepEqual(fs.readdirSync(u.vault), []);
  assert.deepEqual(fs.readdirSync(u.werkbank), []);
  assert.deepEqual(r.gitAufrufe, []);
  assert.equal(leseVersion(u.privat).version, 0);
  const s = liesStatus(u.privat, 'stand-datei');
  assert.equal(s.ok, false);
  assert.equal(s.art, 'sperre');
  assert.ok(!JSON.stringify(s).includes('erika'));
});

test('Git scheitert: Exit 1, Datei bleibt lokal, Status rot; der naechste Lauf versucht nur Commit/Pull/Push erneut', async () => {
  const u = umgebung();
  const kaputt = (ordner, args) => { if (args[0] === 'push') throw Object.assign(new Error('x'), { stderr: 'fatal: Authentication failed for https://token123@github.com/x/y.git\nzweite Zeile' }); return ''; };
  const r = await lauf(u, [], { git: kaputt });
  assert.equal(r.code, 1);
  assert.match(r.fehler.join('\n'), /git push fehlgeschlagen: fatal: Authentication failed/);
  assert.ok(!r.fehler.join('\n').includes('token123') && !r.fehler.join('\n').includes('zweite Zeile'));
  assert.ok(fs.existsSync(path.join(u.werkbank, 'STAND.md')));
  assert.equal(liesStatus(u.privat, 'stand-datei').art, 'git');
  assert.equal(leseVersion(u.privat).gitOffen, true);
  assert.equal(leseVersion(u.privat).version, 1);
});

test('Git: Wiederholung nach Fehler holt nur nach (kein zweiter Commit, wenn nichts vorgemerkt ist)', async () => {
  const u = umgebung();
  const gitWdh = [];
  await lauf(u, [], { git: (o, a) => { if (a[0] === 'push') throw new Error('offline'); return ''; } });
  const r = await lauf(u, [], { git: (o, a) => { gitWdh.push(a[0]); return ''; } });
  assert.equal(r.code, 0);
  assert.deepEqual(gitWdh, ['add', 'diff', 'pull', 'push']);
  assert.equal(leseVersion(u.privat).gitOffen, false);
  assert.equal(liesStatus(u.privat, 'stand-datei').ok, true);
});

test('Vault: fremde STAND.md bleibt, STAND_BETRIEB.md entsteht; fehlende Ziele werden uebersprungen', async () => {
  const u = umgebung();
  fs.writeFileSync(path.join(u.vault, 'STAND.md'), '# Fremde Notiz\n');
  const r = await lauf(u);
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(path.join(u.vault, 'STAND.md'), 'utf8'), '# Fremde Notiz\n');
  assert.match(fs.readFileSync(path.join(u.vault, 'STAND_BETRIEB.md'), 'utf8'), /^Stand-Version: 1$/m);
  assert.match(r.ausgabe.join('\n'), /STAND\.md existiert schon \(fremd\), stattdessen STAND_BETRIEB\.md/);

  const v = umgebung({ TP_STAND_VAULT_DATEI: '/nicht/vorhanden/STAND.md', TP_STAND_WERKBANK_DATEI: 'aus' });
  const r2 = await lauf(v);
  // Kein Ziel erreicht und ein Ordner fehlt: kein stilles "ok" (Issue 2776).
  assert.equal(r2.code, 1);
  assert.match(r2.ausgabe.join('\n'), /Vault: Ordner fehlt, übersprungen; Werkbank: abgeschaltet/);
  assert.equal(liesStatus(v.privat, 'stand-datei').ok, false);
  assert.deepEqual(r2.gitAufrufe, []);
  // Ein erreichtes Ziel genuegt: Vault da, Werkbank abgeschaltet.
  const w = umgebung({ TP_STAND_WERKBANK_DATEI: 'aus' });
  assert.equal((await lauf(w)).code, 0);
});

test('Werkbank: fremde STAND.md wird nicht ueberschrieben und nicht committet', async () => {
  const u = umgebung();
  fs.writeFileSync(path.join(u.werkbank, 'STAND.md'), '# Fremde Notiz\n');
  const r = await lauf(u);
  assert.equal(r.code, 0);
  assert.equal(fs.readFileSync(path.join(u.werkbank, 'STAND.md'), 'utf8'), '# Fremde Notiz\n');
  assert.deepEqual(r.gitAufrufe, []);
});

test('Aufruf: unbekanntes Argument gibt Exit 2', async () => {
  const u = umgebung();
  const r = await lauf(u, ['--bar']);
  assert.equal(r.code, 2);
});

test('Ueberwachung: der Lauf steht in STATUS_DATEIEN, stuendlich rund um die Uhr', () => {
  const d = STATUS_DATEIEN.find(s => s.id === 'stand-datei');
  assert.equal(d.label, 'net.teppich-paradies.stand-datei');
  assert.equal(d.fenster, null);
  assert.equal(d.stummNachMin, 180);
});

// --- Zweitziel der Werkbank ----------------------------------------------------------

/** Git-Attrappe: `remote` listet `remotes`, `fehler` nennt Unterbefehle, die scheitern (Text mit URL, der nie erscheinen darf). */
function zweitGit(remotes, fehler = []) {
  const aufrufe = [];
  const git = (ordner, args) => {
    aufrufe.push([ordner, ...args]);
    if (args[0] === 'diff') throw new Error('Unterschiede');
    if (args[0] === 'remote') return remotes.join('\n') + '\n';
    if (fehler.includes(args[0])) throw Object.assign(new Error('x'), { stderr: 'fatal: https://token123@github.com/x/y.git abgelehnt' });
    return '';
  };
  return { git, aufrufe };
}
const zweitPush = ['push', 'firma', 'origin/main:refs/heads/main'];

test('zweitZiel: Standard firma, aus/leer = null, unzulaessiger Name = null', () => {
  assert.equal(zweitZiel({}), 'firma');
  assert.equal(zweitZiel({ TP_STAND_WERKBANK_ZWEIT: 'aus' }), null);
  assert.equal(zweitZiel({ TP_STAND_WERKBANK_ZWEIT: ' ' }), null);
  assert.equal(zweitZiel({ TP_STAND_WERKBANK_ZWEIT: 'andere' }), 'andere');
  assert.equal(zweitZiel({ TP_STAND_WERKBANK_ZWEIT: '--force' }), null);
});

test('Zweitziel: Remote fehlt, kein Push und kein Hinweis', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma' });
  const { git, aufrufe } = zweitGit(['origin']);
  const r = await lauf(u, [], { git });
  assert.equal(r.code, 0, r.fehler.join('\n'));
  assert.ok(!aufrufe.some(a => a[1] === 'push' && a[2] === 'firma'));
  assert.ok(!aufrufe.some(a => a[1] === 'fetch'));
  assert.doesNotMatch(r.ausgabe.join('\n'), /Zweitziel/);
  assert.equal(liesStatus(u.privat, 'stand-datei').hinweis ?? null, null);
});

test('Zweitziel: Remote da und Inhalt unveraendert, trotzdem Spiegelung mit genau diesen Argumenten', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma' });
  await lauf(u, [], { git: zweitGit(['origin', 'firma']).git });
  const { git, aufrufe } = zweitGit(['origin', 'firma']);
  const r = await lauf(u, [], { jetzt: new Date(JETZT.getTime() + 3_600_000), git });
  assert.equal(r.code, 0, r.fehler.join('\n'));
  assert.deepEqual(aufrufe.map(a => a.slice(1)), [['remote'], ['fetch', 'origin', 'main'], zweitPush]);
  assert.ok(aufrufe.every(a => a[0] === u.werkbank));
  assert.ok(!aufrufe.flat().some(a => /force|^-f$/.test(a)), 'kein force');
  assert.match(r.ausgabe.join('\n'), /Zweitziel aktuell/);
  const s = liesStatus(u.privat, 'stand-datei');
  assert.equal(s.ok, true);
  assert.equal(s.hinweis ?? null, null);
});

test('Zweitziel: Push scheitert, Lauf bleibt ok mit Hinweis ohne Fehlertext', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma' });
  const r = await lauf(u, [], { git: (o, a) => (a[0] === 'push' && a[1] === 'firma' ? zweitGit(['firma'], ['push']).git(o, a) : zweitGit(['origin', 'firma']).git(o, a)) });
  assert.equal(r.code, 0, r.fehler.join('\n'));
  assert.match(r.ausgabe.join('\n'), /Zweitziel firma: nicht aktualisiert/);
  const s = liesStatus(u.privat, 'stand-datei');
  assert.equal(s.ok, true);
  assert.equal(s.hinweis, 'Zweitziel firma: nicht aktualisiert');
  assert.doesNotMatch(JSON.stringify(s) + r.ausgabe.join('\n') + r.fehler.join('\n'), /token123|github\.com/);
});

test('Zweitziel: aus schaltet ab, auch ein fehlender Werkbank-Ordner ruft kein Git', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'aus' });
  const { git, aufrufe } = zweitGit(['origin', 'firma']);
  await lauf(u, [], { git });
  assert.ok(!aufrufe.some(a => a[1] === 'remote' || a[1] === 'fetch' || a[2] === 'firma'));
  const v = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma', TP_STAND_WERKBANK_DATEI: '/nicht/vorhanden/STAND.md' });
  const g2 = zweitGit(['origin', 'firma']);
  await lauf(v, [], { git: g2.git });
  assert.deepEqual(g2.aufrufe, []);
});

test('Zweitziel: fetch scheitert, Push entfaellt, Hinweis, Exit 0', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma' });
  const { git, aufrufe } = zweitGit(['origin', 'firma'], ['fetch']);
  const r = await lauf(u, [], { git });
  assert.equal(r.code, 0, r.fehler.join('\n'));
  assert.ok(!aufrufe.some(a => a[1] === 'push' && a[2] === 'firma'));
  assert.equal(liesStatus(u.privat, 'stand-datei').hinweis, 'Zweitziel firma: nicht aktualisiert');
  assert.doesNotMatch(r.ausgabe.join('\n') + r.fehler.join('\n'), /token123|github\.com/);
});

test('Zweitziel: Trockenlauf ruft kein Git', async () => {
  const u = umgebung({ TP_STAND_WERKBANK_ZWEIT: 'firma' });
  const g = zweitGit(['origin', 'firma']);
  const r = await lauf(u, ['--trocken'], { git: g.git });
  assert.equal(r.code, 0);
  assert.deepEqual(g.aufrufe, []);
});

// --- Zweitziel auseinandergelaufen: echte Repositorys -------------------------------

/** Zwei Bare-Repositorys (origin, firma) und die Arbeitskopie; `aendern` schreibt direkt nach firma. */
function echteRepos() {
  const w = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-zweitziel-'));
  const git = (ordner, args) => execFileSync('git', ['-C', ordner, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  for (const n of ['origin', 'firma']) git(w, ['init', '-q', '--bare', '-b', 'main', `${n}.git`]);
  const kopie = path.join(w, 'kopie');
  git(w, ['init', '-q', '-b', 'main', 'kopie']);
  for (const n of ['origin', 'firma']) git(kopie, ['remote', 'add', n, path.join(w, `${n}.git`)]);
  const schreibe = (ordner, datei, text) => {
    fs.mkdirSync(path.dirname(path.join(ordner, datei)), { recursive: true });
    fs.writeFileSync(path.join(ordner, datei), text);
    git(ordner, ['add', datei]);
    git(ordner, ['commit', '-qm', datei]);
  };
  schreibe(kopie, 'STAND.md', 'alt');
  for (const n of ['origin', 'firma']) git(kopie, ['push', '-q', n, 'main']);
  const aendern = (datei, text) => {
    const fremd = fs.mkdtempSync(path.join(w, 'fremd-'));
    git(w, ['clone', '-q', path.join(w, 'firma.git'), fremd]);
    schreibe(fremd, datei, text);
    git(fremd, ['push', '-q', 'origin', 'main']);
  };
  schreibe(kopie, 'STAND.md', 'neu');
  git(kopie, ['push', '-q', 'origin', 'main']);
  git(kopie, ['fetch', '-q', 'origin', 'main']);
  const kopf = n => git(path.join(w, `${n}.git`), ['rev-parse', 'main']).trim();
  const zeige = (n, datei) => git(path.join(w, `${n}.git`), ['show', `main:${datei}`]);
  return { git, kopie, aendern, kopf, zeige };
}

test('Zweitziel auseinandergelaufen: Eingang wird uebernommen, beide Seiten gleich, Arbeitsordner unberuehrt', () => {
  const r = echteRepos();
  r.aendern('eingang/2026-12-29-wunsch.md', 'Wunsch');
  const vorher = r.git(r.kopie, ['rev-parse', 'HEAD']);
  assert.throws(() => r.git(r.kopie, ['push', 'firma', 'origin/main:refs/heads/main']), 'Ausgangslage: der einfache Push scheitert');
  assert.equal(holeEingang(r.git, r.kopie, 'firma'), 1);
  assert.equal(r.kopf('origin'), r.kopf('firma'));
  assert.equal(r.zeige('origin', 'eingang/2026-12-29-wunsch.md'), 'Wunsch');
  assert.equal(r.zeige('firma', 'STAND.md'), 'neu');
  assert.equal(r.git(r.kopie, ['rev-parse', 'HEAD']), vorher);
  assert.equal(r.git(r.kopie, ['status', '--porcelain']), '');
});

test('Zweitziel auseinandergelaufen: Aenderung ausserhalb von eingang/ wird nie uebernommen', () => {
  const r = echteRepos();
  r.aendern('eingang/ok.md', 'ok');
  r.aendern('scripts/fremd.mjs', 'x');
  const vorher = [r.kopf('origin'), r.kopf('firma')];
  assert.throws(() => holeEingang(r.git, r.kopie, 'firma'), /ausserhalb von eingang/);
  assert.deepEqual([r.kopf('origin'), r.kopf('firma')], vorher);
});

test('Entprellung wie beim Sekretär: ein einzelner Fehllauf ist keine Störung, der zweite oder 3 Std. schon', () => {
  const sammlung = d => ({ dienste: { daten: [d] }, bestellungen: { fehler: 'x' }, ausschreibungen: { fehler: 'x' }, freigaben: { daten: null }, skills: { daten: [] } });
  const zeile = (d, kurz) => baueAbschnitte(sammlung(d), { jetzt: JETZT, zeiten: false, kurz })[0].zeilen[0];
  const fehl = { id: 'dienst-preisfilter', titel: 'Preisfilter Teppichboden', ok: false, art: 'exit', zeit: vorMin(31), seit: vorMin(31), letzterErfolg: vorMin(91) };
  const r1 = entprelleDienste([fehl], {}, JETZT);
  assert.equal(zeile(fehl, r1.kurz), '- Preisfilter Teppichboden: ok, ein Fehllauf (noch keine Störung)');
  const zweiter = { ...fehl, zeit: vorMin(-29) };
  const r2 = entprelleDienste([zweiter], r1.zustand, new Date(JETZT.getTime() + 60 * 60_000));
  assert.match(zeile(zweiter, r2.kurz), /: gestört, Art: exit/);
  const gut = { ...fehl, ok: true, art: null };
  assert.deepEqual(entprelleDienste([gut], r1.zustand, JETZT).zustand, {}, 'nach Erfolg beginnt der Zähler von vorn');
  const alt = { ...fehl, seit: vorMin(4 * 60) };
  assert.equal(entprelleDienste([alt], {}, JETZT).kurz.size, 0, 'seit 4 Std. gestört: sofort eine Störung');
});

test('Echter Export mit Auftragsstand und Entprellung zusammen: Bestelltes ist nicht mehr offen, ein Fehllauf keine Störung', async () => {
  const { setzeStatus, auftragsstatusPfad } = await import('../lib/auftragsstatus.mjs');
  const { bestellExportPfad } = await import('../lib/einkauf-offen.mjs');
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-stand-merge-'));
  // Nur der Lieferant fehlt (sonst alles geklaert).
  const ohneLieferant = zeile(2, [['bestelleinheit', 'paket'], ['route', 'SUPPLIER_TO_TP']], [], [['qm_pro_paket', '2,2']]);
  ohneLieferant.variant.product.grosshandel = { nodes: [mf('grosshandel', 'sku', 'GH-TEXT-1')] };
  const order = bestellung(1081, [ohneLieferant]);
  fs.mkdirSync(path.dirname(bestellExportPfad(privat)), { recursive: true });
  fs.writeFileSync(bestellExportPfad(privat), JSON.stringify({ orders: [order] }));
  const dienst = { id: 'dienst-preisfilter', titel: 'Preisfilter Teppichboden', ok: false, art: 'exit', zeit: vorMin(31), seit: vorMin(31), letzterErfolg: vorMin(91) };
  const inhalt = async () => {
    const { bestellungen, ...rest } = quellen({ dienste: () => [dienst] }); // ohne Attrappe: der echte Leseweg
    const sammlung = await sammle({ privat, jetzt: JETZT, home: privat }, rest);
    return text(baueAbschnitte(sammlung, { jetzt: JETZT, ...entprelleDienste(sammlung.dienste.daten, {}, JETZT) }));
  };
  const vorher = await inhalt();
  assert.match(vorher, /#1081/);
  assert.match(vorher, /Preisfilter Teppichboden: ok, ein Fehllauf/);
  setzeStatus(auftragsstatusPfad(privat), { orderId: order.id, lineItemId: ohneLieferant.id, status: 'bestellt', actor: 'Person Eins', jetzt: JETZT });
  assert.doesNotMatch(await inhalt(), /#1081/, 'als bestellt abgehakt');
});
