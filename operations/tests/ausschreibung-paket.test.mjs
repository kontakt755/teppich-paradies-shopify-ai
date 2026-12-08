import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fuehreZusammen, parseKopfblock } from '../../docs/ai-dashboard/lib/ausschreibungen.mjs';
import {
  slug, kennung, kurzname, fristenPlan, legePaketeAn, paketNachSuchlauf, checklisteText, kalkulationText, ANFANGSSTATUS, MAX_NAME,
} from '../lib/ausschreibung-paket.mjs';
import { main as paketMain } from '../scripts/ausschreibung-paket.mjs';

// Nur erfundene Daten.
const JETZT = new Date('2026-12-03T10:00:00Z');
const treffer = (extra = {}) => ({
  quelle: 'TED', id: '900001-2026', titel: 'Musterstadt, Bodenbelagsarbeiten Schule', auftraggeber: 'Stadt Musterstadt',
  ort: 'Musterstadt', frist: '2026-12-29', link: 'https://ted.example/notice/900001-2026', verfahren: 'Offenes Verfahren (EU)', wert: 42000, ...extra,
});

function privat(status) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-paket-'));
  fs.mkdirSync(path.join(dir, 'ausschreibungen'));
  if (status) fs.writeFileSync(path.join(dir, 'ausschreibungen', 'status.json'), JSON.stringify(status));
  return dir;
}
const lauf = (dir, extra = {}) => legePaketeAn({ privat: dir, deps: { jetzt: () => JETZT }, ...extra });
const ordnerIn = dir => fs.readdirSync(path.join(dir, 'ausschreibungen')).filter(n => fs.statSync(path.join(dir, 'ausschreibungen', n)).isDirectory()).sort();

test('neuer Treffer: Ordner (700) mit CHECKLISTE.md und KALKULATION.md, Kopfblock stimmt', () => {
  const dir = privat({ treffer: [treffer()], neu: [treffer()] });
  const r = lauf(dir);
  assert.deepEqual(r.angelegt.map(a => a.ordner), ['musterstadt-900001']);
  const ord = path.join(dir, 'ausschreibungen', 'musterstadt-900001');
  assert.equal(fs.statSync(ord).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(ord).sort(), ['CHECKLISTE.md', 'KALKULATION.md']);
  const { gefunden, felder } = parseKopfblock(fs.readFileSync(path.join(ord, 'CHECKLISTE.md'), 'utf8'));
  assert.ok(gefunden);
  assert.equal(felder.status, ANFANGSSTATUS);
  assert.equal(felder.titel, 'Musterstadt, Bodenbelagsarbeiten Schule');
  assert.equal(felder.auftraggeber, 'Stadt Musterstadt');
  assert.equal(felder.frist, '2026-12-29');
  assert.equal(felder.portal, 'https://ted.example/notice/900001-2026');
  assert.equal(felder.treffer, '900001-2026');
  assert.match(felder.nebenfrist, /Bieterfragen bis 22\.12\.2026/);
  const md = fs.readFileSync(path.join(ord, 'CHECKLISTE.md'), 'utf8');
  for (const h of ['## Eignung prüfen (zuerst)', '## Fristen (Vorlauf)', '## Unterlagen', '## Nachweise aus der Bietermappe', '## Entscheidung', '## Abgabe', '## Nachlauf']) assert.ok(md.includes(h), h);
  assert.match(fs.readFileSync(path.join(ord, 'KALKULATION.md'), 'utf8'), /Pos\. \| Leistung \| Menge \| Einheit \| Material EK \| Lohn \| Zuschläge \| EP \| GP/);
});

test('zweiter Lauf legt nichts doppelt an', () => {
  const dir = privat({ treffer: [treffer()], neu: [] });
  assert.equal(lauf(dir).angelegt.length, 1);
  assert.equal(lauf(dir).angelegt.length, 0);
  assert.deepEqual(ordnerIn(dir), ['musterstadt-900001']);
});

test('vorhandener Ordner und vorhandene Dateien werden nie ueberschrieben', () => {
  const dir = privat({ treffer: [treffer()] });
  // fremder Ordner mit dem Namen, den das Paket waehlen wuerde (ohne treffer:-Zuordnung)
  const fremd = path.join(dir, 'ausschreibungen', 'musterstadt-900001');
  fs.mkdirSync(fremd);
  fs.writeFileSync(path.join(fremd, 'CHECKLISTE.md'), 'EIGENE NOTIZ, kein Kopfblock\n');
  const r = lauf(dir);
  assert.deepEqual(r.angelegt.map(a => a.ordner), ['musterstadt-900001-2']);
  assert.equal(fs.readFileSync(path.join(fremd, 'CHECKLISTE.md'), 'utf8'), 'EIGENE NOTIZ, kein Kopfblock\n');
  assert.deepEqual(fs.readdirSync(fremd), ['CHECKLISTE.md']);
});

test('Treffer mit Ordner (treffer: in einem Kopfblock) bekommt kein Paket', () => {
  const dir = privat({ treffer: [treffer()] });
  fs.mkdirSync(path.join(dir, 'ausschreibungen', 'eigener-name'));
  fs.writeFileSync(path.join(dir, 'ausschreibungen', 'eigener-name', 'CHECKLISTE.md'), '<!-- uebersicht\nstatus: bieten\ntreffer: 900001-2026\n-->\n');
  assert.equal(lauf(dir).angelegt.length, 0);
});

test('abgelaufene Frist: kein Paket; Frist heute und fehlende Frist: Paket', () => {
  const dir = privat({ treffer: [
    treffer({ id: '900002-2026', frist: '2026-12-02' }),
    treffer({ id: '900003-2026', frist: '2026-12-03' }),
    treffer({ id: '900004-2026', frist: null }),
  ] });
  const r = lauf(dir);
  assert.deepEqual(r.angelegt.map(a => a.id).sort(), ['900003-2026', '900004-2026']);
  const ohne = fs.readFileSync(path.join(dir, 'ausschreibungen', 'musterstadt-900004', 'CHECKLISTE.md'), 'utf8');
  assert.match(ohne, /Frist unbekannt – im Portal nachsehen/);
  assert.equal(parseKopfblock(ohne).felder.frist, undefined);
});

test('Fristenrechnung: Vorlauf, Wochenende auf Freitag, ueberfaellig', () => {
  // Frist Di 29.12.2026: -10 = Sa 19.12. -> Fr 18.12.; -7 = Di 22.12.; -4 = Fr 25.12.; Vortag = Mo 28.12.
  const p = fristenPlan('2026-12-29', '2026-12-03');
  const tag = k => p.termine.find(x => x.schluessel === k).tag;
  assert.equal(tag('holen'), '2026-12-03');
  assert.equal(tag('eignung'), '2026-12-18');
  assert.equal(tag('bieterfragen'), '2026-12-22');
  assert.equal(tag('preisanfragen'), '2026-12-22');
  assert.equal(tag('kalkulation'), '2026-12-25');
  assert.equal(tag('abgabe'), '2026-12-28');
  assert.ok(p.termine.every(x => !x.ueberfaellig));
  // Frist Mo 14.12.: Vortag So 13.12. -> Fr 11.12.
  assert.equal(fristenPlan('2026-12-14', '2026-12-03').termine.find(x => x.schluessel === 'abgabe').tag, '2026-12-11');
  // Frist in 5 Tagen: Eignung (-10) und Bieterfragen (-7) sind vorbei
  const eng = fristenPlan('2026-12-08', '2026-12-03');
  assert.deepEqual(eng.termine.filter(x => x.ueberfaellig).map(x => x.schluessel), ['eignung', 'bieterfragen', 'preisanfragen']);
  assert.equal(fristenPlan(null, '2026-12-03').fristBekannt, false);
  assert.equal(fristenPlan('Quatsch', '2026-12-03').fristBekannt, false);
  const md = checklisteText(treffer({ frist: '2026-12-08' }), '900001-2026', { heute: '2026-12-03', jetzt: JETZT });
  assert.match(md, /Eignung entschieden[^\n]*\*\*überfällig\*\*/);
  assert.doesNotMatch(md, /Unterlagen im Portal holen[^\n]*überfällig/);
});

test('Kurzname: Umlaute, Zeichen, Laenge, Kennung', () => {
  assert.equal(slug('Bürgermeister-Müller-Straße Größe'), 'buergermeister-mueller-strasse-groesse');
  assert.equal(kurzname(treffer({ ort: '16515 Oranienburg', id: '812001-2026' })), 'oranienburg-812001');
  assert.equal(kurzname(treffer({ ort: '', auftraggeber: 'Gemeinde Schönefeld (Ä/Ö)' })), 'gemeinde-schoenefeld-ae-oe-900001');
  const lang = kurzname(treffer({ ort: 'Sehr '.repeat(40) + 'Lang' }), '-12');
  assert.ok(lang.length <= MAX_NAME, lang);
  assert.match(lang, /^[a-z0-9-]+$/);
  assert.match(lang, /-900001-12$/);
  assert.match(kurzname({ id: '###', ort: '!!!' }), /^ausschreibung-[a-f0-9]{8}$/);
  assert.equal(kennung({ link: 'https://x.example/VMPSatellite/notice/CXP9YB5HUDU/documents' }), 'cxp9yb5hudu');
  assert.equal(kennung({ id: 'https://www.dtvp.de/Center/secured/company/projectForwarding.do?pid=2641264' }), '2641264');
  assert.equal(kurzname(treffer()), kurzname(treffer()), 'stabil');
});

test('Kopfblock: fremde Zeichen im Titel brechen den Kommentar nicht', () => {
  const t = treffer({ titel: 'Boden --> <script>x</script>\nzweite Zeile', id: 'x-1' });
  const md = checklisteText(t, 'x-1', { heute: '2026-12-03', jetzt: JETZT });
  const { gefunden, felder } = parseKopfblock(md);
  assert.ok(gefunden);
  assert.equal(felder.titel, 'Boden <script>x</script> zweite Zeile');
  assert.equal(md.split('-->').length, 2, 'genau ein Kommentarende');
  assert.equal(felder.treffer, 'x-1');
});

test('trocken: schreibt nichts, nennt aber die Ordner (auch ohne Status-Datei)', () => {
  const dir = privat({ treffer: [treffer(), treffer({ id: '900005-2026', ort: 'Musterdorf' })] });
  const vorher = fs.readdirSync(path.join(dir, 'ausschreibungen')).sort();
  const r = lauf(dir, { trocken: true });
  assert.deepEqual(r.angelegt.map(a => a.ordner).sort(), ['musterdorf-900005', 'musterstadt-900001']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'ausschreibungen')).sort(), vorher);
  const w = paketNachSuchlauf({ privat: dir, trocken: true, deps: { jetzt: () => JETZT, log: () => {} } });
  assert.ok(w.ok);
  assert.ok(!fs.existsSync(path.join(dir, 'ausschreibung-paket')), 'kein Status im Trockenlauf');
  assert.equal(lauf(privat(null)).hinweis.startsWith('status.json fehlt'), true);
});

test('nach dem Anlegen ordnet fuehreZusammen Treffer und Ordner zu (nicht mehr "ohne Ordner")', () => {
  const dir = privat({ treffer: [treffer(), treffer({ id: 'https://www.dtvp.de/Center/secured/company/projectForwarding.do?pid=77', link: 'https://www.dtvp.de/Center/secured/company/projectForwarding.do?pid=77', ort: '' })] });
  const status = JSON.parse(fs.readFileSync(path.join(dir, 'ausschreibungen', 'status.json'), 'utf8'));
  const einlesen = () => ordnerIn(dir).map(name => ({ name, text: fs.readFileSync(path.join(dir, 'ausschreibungen', name, 'CHECKLISTE.md'), 'utf8') }));
  assert.equal(fuehreZusammen({ ordner: einlesen(), status, heute: '2026-12-03' }).ungeprueft.length, 2);
  lauf(dir);
  const z = fuehreZusammen({ ordner: einlesen(), status, heute: '2026-12-03' });
  assert.equal(z.ungeprueft.length, 0);
  assert.equal(z.offen.length, 2);
  assert.ok(z.offen.every(e => e.status === ANFANGSSTATUS));
});

test('Treffer mit Komma im Schluessel wird uebersprungen statt jedes Mal neu angelegt', () => {
  const dir = privat({ treffer: [treffer({ id: 'a,b', link: 'https://x.example/a,b' })] });
  const r = lauf(dir);
  assert.equal(r.angelegt.length, 0);
  assert.equal(r.uebersprungen.length, 1);
  assert.deepEqual(ordnerIn(dir), []);
});

test('Paket-Fehler: Suchlauf-Aufruf wirft nie, Fehler steht im Protokoll und im eigenen Status; Abschalter wirkt', () => {
  const dir = privat({ treffer: [treffer()] });
  const logs = [], fehler = [];
  const deps = { jetzt: () => JETZT, log: m => logs.push(m), fehler: m => fehler.push(m) };
  const r = paketNachSuchlauf({ privat: dir, deps: { ...deps, legeAn: () => { throw new Error('Platte voll'); } } });
  assert.equal(r.ok, false);
  assert.match(fehler.join('\n'), /Platte voll/);
  const st = JSON.parse(fs.readFileSync(path.join(dir, 'ausschreibung-paket', 'status.json'), 'utf8'));
  assert.equal(st.ok, false);
  assert.equal(st.art, 'fehler');
  assert.match(st.meldung, /Platte voll/);
  // Erfolg danach
  assert.equal(paketNachSuchlauf({ privat: dir, deps }).ok, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'ausschreibung-paket', 'status.json'), 'utf8')).ok, true);
  // kaputte status.json: Fehler, aber kein Wurf
  fs.writeFileSync(path.join(dir, 'ausschreibungen', 'status.json'), '{kaputt');
  assert.equal(paketNachSuchlauf({ privat: dir, deps }).ok, false);
  // Abschalter
  const dir2 = privat({ treffer: [treffer()] });
  const aus = paketNachSuchlauf({ privat: dir2, deps: { ...deps, env: { TP_AUSSCHREIBUNG_PAKET: 'aus' } } });
  assert.equal(aus.abgeschaltet, true);
  assert.deepEqual(ordnerIn(dir2), []);
});

test('Suchlauf-Skript ruft den Paketschritt nach dem Schreiben von status.json auf, ohne den Exit zu beruehren', () => {
  const quelle = fs.readFileSync(new URL('../scripts/ausschreibungen-pruefen.mjs', import.meta.url), 'utf8');
  // status.json steht erst nach dem rename der tmp-Datei an ihrem Platz.
  const schreiben = quelle.indexOf('fs.renameSync(tmpZiel, ziel)');
  const aufruf = quelle.indexOf('paketNachSuchlauf({');
  assert.ok(schreiben > 0 && aufruf > schreiben, 'Aufruf nach dem Schreiben');
  assert.doesNotMatch(quelle.slice(aufruf, aufruf + 120), /process\.exit|throw/);
});

test('Skript: Argumente und Trockenlauf ueber main()', () => {
  const dir = privat({ treffer: [treffer()] });
  assert.throws(() => paketMain(['--unsinn'], { privat: dir }), /Unbekanntes Argument/);
  const r = paketMain(['--trocken'], { privat: dir, jetzt: () => JETZT, log: () => {} });
  assert.equal(r.ergebnis.trocken, true);
  assert.deepEqual(ordnerIn(dir), []);
});

test('Kalkulationsgeruest traegt keine Werte', () => {
  const md = kalkulationText(treffer());
  for (const h of ['Aufmaß / Mengen', 'Untergrund', 'Belag', 'Sockel / Profile', 'Nebenleistungen', 'An- und Abfahrt', 'Nachunternehmer', 'Risiken / Annahmen', 'Summe']) assert.ok(md.includes(h), h);
  assert.match(md, /Preise trägt ein Mensch ein bzw\. gibt sie frei/);
  assert.doesNotMatch(md, /\d+[,.]\d+ ?€|EUR/);
});
