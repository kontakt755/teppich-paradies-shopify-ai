import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pruefe, seitenBefunde, preisBefunde, PFLICHTSEITEN, LANGSAM_MS, stoerungSeit, stoerungErhalten, verlaufEintrag } from '../lib/shopwache.mjs';
import { ergebnisAblegen } from '../scripts/shopwache.mjs';
import { mitZeitstempel } from '../lib/zeitstempel.mjs';

const JETZT = new Date('2026-09-24T12:00:00Z');

/** Ersatz fuer fetch: liefert je URL einen Status und einen Text. */
function holerMit(antworten) {
  return async (url) => {
    const eintrag = Object.entries(antworten).find(([teil]) => url.includes(teil))?.[1];
    if (!eintrag) return { status: 200, text: async () => '' };
    if (eintrag.wirft) throw new Error(eintrag.wirft);
    return { status: eintrag.status ?? 200, text: async () => eintrag.text ?? '' };
  };
}

test('sauberer Shop: Ampel gruen, keine Befunde', async () => {
  const r = await pruefe(holerMit({}), { basis: 'https://shop.example', jetzt: JETZT });
  assert.equal(r.ampel, 'gruen');
  assert.equal(r.kritisch, 0);
  assert.equal(r.seiten.length, PFLICHTSEITEN.length);
});

test('nicht erreichbare Startseite ist kritisch', async () => {
  const r = await pruefe(holerMit({ 'shop.example/': { wirft: 'connect ECONNREFUSED' } }), { basis: 'https://shop.example', jetzt: JETZT });
  assert.equal(r.ampel, 'rot');
  assert.ok(r.befunde.some(b => b.art === 'kritisch' && /nicht erreichbar/.test(b.titel)));
});

test('fehlendes Impressum ist kritisch, langsame Suche nur eine Warnung', () => {
  const impressum = PFLICHTSEITEN.find(s => s.name === 'Impressum');
  const b1 = seitenBefunde({ url: 'x', status: 404, dauerMs: 100, fehler: null }, impressum);
  assert.equal(b1[0].art, 'kritisch');

  const suche = PFLICHTSEITEN.find(s => s.name === 'Suche');
  const b2 = seitenBefunde({ url: 'x', status: 200, dauerMs: LANGSAM_MS + 1, fehler: null }, suche);
  assert.equal(b2[0].art, 'warnung');
  assert.match(b2[0].titel, /langsam/);
});

test('abweichender Preis wird gemeldet, gleicher Preis nicht', () => {
  const json = { variants: [{ price: 5590 }] };
  assert.deepEqual(preisBefunde(json, { handle: 'teppich', preis: 55.9 }), []);
  const abweichend = preisBefunde(json, { handle: 'teppich', preis: 49.9 });
  assert.equal(abweichend[0].art, 'kritisch');
  assert.match(abweichend[0].text, /55\.90 €.*49\.90 €/);
});

test('Produktseite ohne Varianten meldet einen Hinweis statt zu rechnen', () => {
  const b = preisBefunde({ variants: [] }, { handle: 'weg', preis: 10 });
  assert.equal(b[0].art, 'warnung');
  assert.match(b[0].text, /keine Varianten/);
});

test('Preisstichprobe laeuft ueber die .js-Antwort des Shops', async () => {
  const holen = holerMit({ '/products/teppich.js': { status: 200, text: JSON.stringify({ variants: [{ price: 4990 }] }) } });
  const r = await pruefe(holen, { basis: 'https://shop.example', stichproben: [{ handle: 'teppich', preis: 49.9 }], jetzt: JETZT });
  assert.equal(r.preise[0].inOrdnung, true);
  assert.equal(r.preise[0].imShop, 49.9);
});

test('ohne basis wirft pruefe - ein leerer Lauf waere schlimmer als ein Fehler', async () => {
  await assert.rejects(() => pruefe(holerMit({}), {}), /basis/);
});

// -- Stoerungsverlauf (Rundgang 26.10.2026: 13 rote Laeufe ohne Datum) -----------

const lauf = (zeit, ampel, kaputt = []) => ({
  geprueftAm: zeit, ampel,
  seiten: PFLICHTSEITEN.map(p => ({ name: p.name, status: kaputt.includes(p.name) ? 503 : 200, fehler: null })),
  befunde: kaputt.map(n => ({ art: 'kritisch', titel: `${n} antwortet mit 503` })),
});

test('Verlauf: Beginn mit Seiten, Wechsel, Ende mit Dauer; gleiche Ampel schreibt nichts', () => {
  const a = lauf('2026-10-26T08:05:00.000Z', 'gruen');
  assert.equal(verlaufEintrag(null, a), null, 'erster Lauf, alles gruen: nichts zu melden');
  const b = lauf('2026-10-26T09:05:00.000Z', 'rot', ['Impressum', 'AGB']);
  b.stoerungSeit = stoerungSeit(a, b);
  assert.equal(b.stoerungSeit, '2026-10-26T09:05:00.000Z');
  assert.deepEqual(verlaufEintrag(a, b), {
    zeit: '2026-10-26T09:05:00.000Z', von: 'gruen', nach: 'rot', art: 'beginn', beginn: '2026-10-26T09:05:00.000Z',
    seiten: ['Impressum', 'AGB'], befunde: ['kritisch: Impressum antwortet mit 503', 'kritisch: AGB antwortet mit 503'],
  });
  const c = lauf('2026-10-26T10:05:00.000Z', 'rot', ['Impressum']);
  c.stoerungSeit = stoerungSeit(b, c);
  assert.equal(c.stoerungSeit, '2026-10-26T09:05:00.000Z', 'der Beginn bleibt');
  assert.equal(verlaufEintrag(b, c), null, 'rot bleibt rot');
  const d = lauf('2026-10-26T11:05:00.000Z', 'gelb');
  d.stoerungSeit = stoerungSeit(c, d);
  assert.equal(verlaufEintrag(c, d).art, 'wechsel');
  const e = lauf('2026-10-26T12:05:00.000Z', 'gruen');
  e.stoerungSeit = stoerungSeit(d, e);
  assert.equal(e.stoerungSeit, null);
  const ende = verlaufEintrag(d, e);
  assert.equal(ende.art, 'ende');
  assert.equal(ende.beginn, '2026-10-26T09:05:00.000Z');
  assert.equal(ende.dauerMinuten, 180);
});

test('ergebnisAblegen: status.json mit stoerungSeit, verlauf.jsonl nur bei Wechsel', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-shopwache-'));
  const ziel = path.join(dir, 'shopwache', 'status.json');
  const verlauf = path.join(dir, 'shopwache', 'verlauf.jsonl');
  assert.equal(ergebnisAblegen(ziel, lauf('2026-10-26T08:05:00.000Z', 'gruen')), null);
  assert.ok(!fs.existsSync(verlauf));
  assert.equal(ergebnisAblegen(ziel, lauf('2026-10-26T09:05:00.000Z', 'rot', ['Startseite'])).art, 'beginn');
  assert.equal(ergebnisAblegen(ziel, lauf('2026-10-26T10:05:00.000Z', 'rot', ['Startseite'])), null);
  assert.equal(JSON.parse(fs.readFileSync(ziel, 'utf8')).stoerungSeit, '2026-10-26T09:05:00.000Z');
  assert.equal(ergebnisAblegen(ziel, lauf('2026-10-26T11:05:00.000Z', 'gruen')).dauerMinuten, 120);
  const zeilen = fs.readFileSync(verlauf, 'utf8').trim().split('\n').map(z => JSON.parse(z));
  assert.deepEqual(zeilen.map(z => z.art), ['beginn', 'ende']);
  assert.deepEqual(zeilen[0].seiten, ['Startseite']);
  // Kaputter Vorstand: neu anfangen statt abzustuerzen.
  fs.writeFileSync(ziel, '{kaputt');
  assert.equal(ergebnisAblegen(ziel, lauf('2026-10-26T12:05:00.000Z', 'gelb')).art, 'beginn');
});

test('ergebnisAblegen: bricht das Schreiben ab (Platte voll), bleibt der alte Stand samt stoerungSeit lesbar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-shopwache-'));
  const ziel = path.join(dir, 'shopwache', 'status.json');
  ergebnisAblegen(ziel, lauf('2026-10-26T09:05:00.000Z', 'rot', ['Startseite']));
  const vorher = fs.readFileSync(ziel, 'utf8');
  const original = fs.writeFileSync;
  // Wie ENOSPC: die Datei ist schon geoeffnet (und damit geleert), dann bricht das Schreiben ab.
  fs.writeFileSync = (p, ...rest) => {
    if (String(p).includes('status.json')) { original(p, ''); throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); }
    return original(p, ...rest);
  };
  try {
    assert.throws(() => ergebnisAblegen(ziel, lauf('2026-10-26T10:05:00.000Z', 'rot', ['Startseite'])), /ENOSPC/);
  } finally {
    fs.writeFileSync = original;
  }
  assert.equal(fs.readFileSync(ziel, 'utf8'), vorher);
  assert.deepEqual(fs.readdirSync(path.dirname(ziel)).filter(n => n.endsWith('.tmp')), []);
});

test('Logzeilen der Wache beginnen mit der Uhrzeit (ISO, UTC)', () => {
  const zeilen = [];
  const p = mitZeitstempel({ log: z => zeilen.push(z), error: z => zeilen.push(z) }, () => new Date('2026-10-26T12:05:00.000Z'));
  p.log('Shop-Wache: GRUEN');
  p.error('Fehler: x');
  assert.deepEqual(zeilen, ['2026-10-26T12:05:00.000Z Shop-Wache: GRUEN', '2026-10-26T12:05:00.000Z Fehler: x']);
});

test('langsamer erster Abruf (kalter Cache) wird einmal nachgemessen, nur zweimal langsam ist eine Warnung', async (t) => {
  let uhr = 0;
  t.mock.method(Date, 'now', () => uhr);
  const abrufe = {};
  const lauf = (dauern) => async (url) => {
    const pfad = new URL(url).pathname;
    abrufe[pfad] = (abrufe[pfad] || 0) + 1;
    uhr += pfad === '/' ? dauern[abrufe[pfad] - 1] : 100;
    return { status: 200, text: async () => '<title>Teppich Paradies</title> Impressum AGB Widerruf Datenschutz Warenkorb' };
  };
  const kalt = await pruefe(lauf([LANGSAM_MS + 1000, 200]), { basis: 'https://shop.test' });
  assert.equal(abrufe['/'], 2);
  assert.ok(!kalt.befunde.some((b) => /Startseite laedt langsam/.test(b.titel)));
  for (const k of Object.keys(abrufe)) delete abrufe[k];
  const langsam = await pruefe(lauf([LANGSAM_MS + 1000, LANGSAM_MS + 500]), { basis: 'https://shop.test' });
  assert.ok(langsam.befunde.some((b) => /Startseite laedt langsam/.test(b.titel)));
});

test('Status 500 wird nicht nachgemessen und bleibt kritisch', async () => {
  const abrufe = {};
  const holen = async (url) => {
    const pfad = new URL(url).pathname;
    abrufe[pfad] = (abrufe[pfad] || 0) + 1;
    return { status: pfad === '/' ? 500 : 200, text: async () => '' };
  };
  const r = await pruefe(holen, { basis: 'https://shop.test' });
  assert.equal(abrufe['/'], 1);
  assert.ok(r.befunde.some((b) => b.art === 'kritisch' && /Startseite antwortet mit 500/.test(b.titel)));
});

// --- Bot-Pruefung von Shopify (w-614) -------------------------------------------
const BOT_HTML = '<!DOCTYPE html><html><head><title>Verifying your connection</title></head>';

test('Bot-Pruefung (403 mit Kopf): Ampel gesperrt, nicht rot; weitere Abrufe unterbleiben', async () => {
  const urls = [];
  const holen = async (url) => { urls.push(url); return { status: 403, headers: new Headers({ 'cf-mitigated': 'challenge' }), text: async () => BOT_HTML }; };
  const r = await pruefe(holen, { basis: 'https://shop.example', stichproben: [{ handle: 'x', preis: 1 }], jetzt: JETZT });
  assert.equal(r.ampel, 'gesperrt');
  assert.equal(r.kritisch, 0);
  assert.equal(r.warnungen, 0);
  assert.equal(r.gesperrt, 1);
  assert.equal(urls.length, 1);
  assert.equal(r.seiten[0].botSperre, true);
  assert.match(r.befunde[0].titel, /Bot-Prüfung von Shopify, später nochmal/);
});

test('Bot-Pruefung als HTTP 200 mit Titel wird erkannt, Produktstichprobe ebenso', async () => {
  const r = await pruefe(holerMit({ 'shop.example/products/': { status: 200, text: BOT_HTML } }), { basis: 'https://shop.example', stichproben: [{ handle: 'x', preis: 1 }], jetzt: JETZT });
  assert.equal(r.ampel, 'gesperrt');
  assert.equal(r.seiten.length, PFLICHTSEITEN.length);
  assert.equal(r.preise.length, 0);
  const r2 = await pruefe(holerMit({ shop: { status: 200, text: BOT_HTML } }), { basis: 'https://shop.example', jetzt: JETZT });
  assert.equal(r2.ampel, 'gesperrt');
});

test('Bot-Pruefung beginnt keine Stoerung und beendet keine; echte Befunde bleiben rot', () => {
  const gruen = { ampel: 'gruen', geprueftAm: 'T1', befunde: [] };
  const gesperrt = { ampel: 'gesperrt', geprueftAm: 'T2', befunde: [] };
  assert.equal(stoerungSeit(gruen, gesperrt), null);
  assert.equal(verlaufEintrag(gruen, gesperrt), null);
  // gesperrt -> gruen ohne vorherige Stoerung: kein "Ende"
  assert.equal(verlaufEintrag({ ...gesperrt, stoerungSeit: null }, { ampel: 'gruen', geprueftAm: 'T3', befunde: [] }), null);
  // laufende Stoerung ueberlebt eine gesperrte Stunde und endet danach ordentlich
  const rot = { ampel: 'rot', geprueftAm: 'T1', stoerungSeit: 'T1', befunde: [{ titel: 'x' }] };
  assert.equal(stoerungSeit(rot, gesperrt), 'T1');
  const dazwischen = { ...gesperrt, stoerungSeit: 'T1' };
  assert.equal(verlaufEintrag(rot, dazwischen), null);
  const ende = verlaufEintrag(dazwischen, { ampel: 'gruen', geprueftAm: '2026-09-24T14:00:00Z', befunde: [] });
  assert.equal(ende.art, 'ende');
  // gesperrt -> rot: Stoerung beginnt jetzt
  assert.equal(stoerungSeit(gesperrt, { ampel: 'rot', geprueftAm: 'T3' }), 'T3');
});

test('Bot-Antwort nach langsamem Abruf: kein zweiter Abruf, keine Nachmessung', async (t) => {
  let uhr = 0;
  t.mock.method(Date, 'now', () => uhr);
  const urls = [];
  const holen = async (url) => { urls.push(url); uhr += LANGSAM_MS + 2000; return { status: 403, headers: new Headers({ 'cf-mitigated': 'challenge' }), text: async () => BOT_HTML }; };
  const r = await pruefe(holen, { basis: 'https://shop.example', jetzt: JETZT });
  assert.equal(urls.length, 1);
  assert.equal(r.ampel, 'gesperrt');
  assert.ok(!r.befunde.some((b) => /laedt langsam/.test(b.titel)));
});

test('rot -> gesperrt: letzter bestaetigter Befund samt Schweregrad bleibt, Nachpruefung separat', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wache-'));
  const ziel = path.join(dir, 'status.json');
  const rot = { ampel: 'rot', geprueftAm: 'T1', kritisch: 1, warnungen: 0, gesperrt: 0, seiten: [], befunde: [{ art: 'kritisch', titel: 'Warenkorb nicht erreichbar', text: 'x' }] };
  ergebnisAblegen(ziel, rot);
  const sperre = () => ({ ampel: 'gesperrt', geprueftAm: 'T2', kritisch: 0, warnungen: 0, gesperrt: 1, seiten: [], befunde: [{ art: 'gesperrt', titel: 'Startseite: Bot-Prüfung von Shopify, später nochmal', text: 'y' }] });
  ergebnisAblegen(ziel, sperre());
  let stand = JSON.parse(fs.readFileSync(ziel, 'utf8'));
  assert.equal(stand.nachpruefungBlockiert, true);
  assert.equal(stand.stoerungSeit, 'T1');
  assert.deepEqual(stand.befunde.map((b) => [b.art, !!b.unbestaetigt]), [['kritisch', true], ['gesperrt', false]]);
  assert.equal(stand.befunde[0].bestaetigtAm, 'T1');
  // zweite gesperrte Stunde: Befund bleibt, urspruenglicher Stand bleibt
  ergebnisAblegen(ziel, { ...sperre(), geprueftAm: 'T3' });
  stand = JSON.parse(fs.readFileSync(ziel, 'utf8'));
  assert.equal(stand.befunde.filter((b) => b.art === 'kritisch').length, 1);
  assert.equal(stand.befunde[0].bestaetigtAm, 'T1');
  // gruen beendet die Stoerung
  const wechsel = ergebnisAblegen(ziel, { ampel: 'gruen', geprueftAm: 'T4', kritisch: 0, warnungen: 0, gesperrt: 0, seiten: [], befunde: [] });
  assert.equal(wechsel.art, 'ende');
  assert.equal(stoerungErhalten(null, { ampel: 'gruen', befunde: [] }).befunde.length, 0);
});
