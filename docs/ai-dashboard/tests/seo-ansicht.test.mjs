import { PRIVAT_DIR } from './_testumgebung.mjs'; // muss zuerst stehen: TP_PRIVAT_DIR auf einen Testordner
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { auswerten } from '../../../operations/lib/seo-monitor.mjs';

// Ausgedachte Suchanfragen, Seiten und Zahlen - echte Suchdaten gehoeren nie ins Repository.

const HEUTE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const tagVor = n => new Date(Date.parse(`${HEUTE}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

function ablage(dateien) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-seo-api-'));
  fs.mkdirSync(path.join(privat, 'seo-monitor'));
  for (const [name, inhalt] of Object.entries(dateien)) fs.writeFileSync(path.join(privat, 'seo-monitor', name), typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt));
  return privat;
}

test('API: Alter und Ruhezeiten gelten am Tag des Ansehens, kaputte Dateien sind kein Leerzustand', async () => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const hole = dateien => createApi({ privatDirPath: ablage(dateien) }).seoMonitor();
  const leer = hole({});
  assert.deepEqual([leer.verfuegbar, leer.ruhezeiten.eintraege, leer.ruhezeiten.fehler, leer.abrufBereit], [false, [], null, false]);
  const alt = hole({ 'auswertung.json': { stand: { bis: tagVor(36) } }, 'ruhezeiten.json': { ruhezeiten: [{ adresse: '/a', bis: HEUTE, grund: 'Titeltest' }, { adresse: '/b', bis: tagVor(1), grund: 'Titeltest' }] } });
  assert.deepEqual([alt.verfuegbar, alt.alter, alt.ruhezeiten.eintraege.map(x => x.adresse)], [true, { tage: 36, veraltet: true }, ['/a']]);
  assert.match(hole({ 'ruhezeiten.json': '{kaputt' }).ruhezeiten.fehler, /beschädigt/);
  assert.throws(() => hole({ 'auswertung.json': '{kaputt' }), /beschädigt/);
});

test('API: der Google-Zugang verlaesst den Server nicht', async () => {
  const { createApi } = await import('../../../scripts/dashboard-api.mjs');
  const r = createApi({ privatDirPath: ablage({ 'zugang.json': { clientId: 'platzhalter-kennung', refreshToken: 'platzhalter-wert' } }) }).seoMonitor();
  assert.equal(r.abrufBereit, true);
  assert.doesNotMatch(JSON.stringify(r), /platzhalter/);
});

test('Server: Suchdaten nur fuer den Inhaber, andere Rollen bekommen 403', async () => {
  const { schreibeBenutzer, benutzerAnlegen } = await import('../../../operations/lib/benutzer.mjs');
  const privat = ablage({ 'auswertung.json': { stand: { bis: HEUTE }, geheim: true } });
  const konten = [['lena', 'platzhalter-lesen-1', 'lesen'], ['mona', 'platzhalter-mitarbeiter-1', 'mitarbeiter'], ['ina', 'platzhalter-inhaber-1', 'inhaber']];
  schreibeBenutzer(konten.reduce((l, [kuerzel, passwort, rolle]) => benutzerAnlegen(l, { name: `Test ${kuerzel}`, kuerzel, passwort, rolle }), []), path.join(privat, 'benutzer.json'));
  process.env.TP_PRIVAT_DIR = privat;
  process.env.TP_DASHBOARD_PASSWORT = 'notzugang-testpasswort';
  const mod = await import('../../../scripts/serve-dashboard.mjs?case=seo-rollen');
  delete process.env.TP_DASHBOARD_PASSWORT;
  const server = http.createServer(mod.requestHandler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const basis = `http://127.0.0.1:${server.address().port}`;
  try {
    const status = { ohne: (await fetch(`${basis}/api/seo/monitor`, { redirect: 'manual' })).status };
    for (const [name, passwort] of konten) {
      const r = await fetch(`${basis}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passwort }) });
      const a = await fetch(`${basis}/api/seo/monitor`, { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } });
      status[name] = [a.status, 'geheim' in await a.json()];
    }
    assert.deepEqual(status, { ohne: 401, lena: [403, false], mona: [403, false], ina: [200, true] });
  } finally {
    await new Promise(r => server.close(r));
    process.env.TP_PRIVAT_DIR = PRIVAT_DIR;
  }
});

/* ---- Ansicht (ohne Browser: Modul mit Platzhaltern im vm) ---------------------------------- */

const quelltext = fs.readFileSync(new URL('../ansichten/seo.mjs', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export\s/gm, '');
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function ansicht(daten, params = '', werkbank = null) {
  const api = vm.runInNewContext(`${quelltext}\n({ seo, viewSeo })`, {
    esc, fmtDateTime: v => v, render() {}, fetchEinkauf: async () => daten, dashboardZiel: () => werkbank,
    state: { route: { view: 'seo', params: new URLSearchParams(params) } },
    emptyState: (t, h) => `<div class="empty">${esc(t)} ${esc(h)}</div>`, stoerungState: () => '<div class="notice crit">Störung</div>',
  });
  api.seo.daten = daten;
  api.seo.geladenAm = Date.now();
  return api.viewSeo();
}

const zeile = (name, klicks, impressionen, position) => ({ name, klicks, impressionen, position });
const tage = Array.from({ length: 56 }, (_, i) => ({ tag: new Date(Date.UTC(2099, 0, 1 + i)).toISOString().slice(0, 10), klicks: i < 28 ? 1 : 2, impressionen: 100, position: i < 28 ? 9 : 7 }));
const EINE = 'https://beispiel.test/collections/a';
const ZWEITE = 'https://beispiel.test/collections/b';
const DATEN = {
  ...auswerten({
    tage: { zeilen: tage },
    suchanfragen: { zeilen: [zeile('spitze ganz oben hier', 30, 100, 1), zeile('mitte <b> kaufen', 5, 100, 3), zeile('kaufen mitte <b>', 0, 10, 3), ...Array.from({ length: 30 }, (_, i) => zeile(`testware nummer ${i}`, 0, 100 + i, 8))] },
    seiten: { zeilen: [zeile(EINE, 9, 300, 7)] },
    vergleichSeiten: { zeitraum: null, zeilen: [{ name: EINE, neu: zeile('', 5, 400, 6), alt: zeile('', 1, 100, 9) }, { name: ZWEITE, neu: zeile('', 0, 50, 12), alt: zeile('', 2, 150, 8) }] },
    jeSeite: [EINE, ZWEITE].map((seite, i) => ({ seite, suchanfrage: 'mitte <b> kaufen', klicks: 1, impressionen: 60 - 20 * i, position: 3 + i })),
  }),
  verfuegbar: true, alter: { tage: 3, veraltet: false }, abrufBereit: false,
  ruhezeiten: { eintraege: [{ adresse: '/collections/a', bis: '2099-03-01', grund: 'Titeltest' }, { adresse: '/collections/b', bis: '2099-03-01', grund: 'Titeltest' }, { adresse: '/products/*', bis: '2099-04-01', grund: 'Farbseiten' }], unvollstaendig: 0, fehler: null },
};

test('Überblick: Kennzahlen mit Vergleich, Zusammenfassung, Verweis statt Aufgaben', () => {
  const html = ansicht(DATEN, '', { href: 'https://werkbank.test/', text: 'Ideen & Fragen' });
  assert.match(html, /Daten bis 25\.02\.2099/);
  assert.match(html, /<span class="n">56<\/span><span class="l">Klicks<\/span><span class="l">davor 28, \+100 %/);
  assert.match(html, /<span class="n">7<\/span><span class="l">Platz im Schnitt<\/span><span class="l">davor 9, besser/);
  assert.match(html, /Ruhezeiten: 3 Seiten oder Seitengruppen gerade nicht ändern/);
  assert.match(html, /href="https:\/\/werkbank\.test\/"[^>]*>Ideen &amp; Fragen/);
  assert.match(html, /href="#\/arbeit"/);
  for (const teil of ['', 'chancen', 'doppelt', 'verlauf', 'ruhe']) assert.doesNotMatch(ansicht(DATEN, `teil=${teil}`), /type="checkbox"|undefined|NaN|\bnull\b|\[object/, teil);
});

test('Rankingchancen: Filter nach Band, 25 je Seite, Zaehler gleich Liste, escaped', () => {
  const alle = ansicht(DATEN, 'teil=chancen');
  assert.match(alle, /data-value="4-10">Platz 4–10<span class="chip-zahl">30</);
  assert.equal(alle.match(/<tr>\s*<td/g).length, 25);
  assert.match(alle, /Seite 1 von 2/);
  assert.equal(ansicht(DATEN, 'teil=chancen&seite=99').match(/<tr>\s*<td/g).length, 7, 'zu hohe Seitenzahl zeigt die letzte Seite');
  const vorn = ansicht(DATEN, 'teil=chancen&g=1-3');
  assert.equal(vorn.match(/<tr>\s*<td/g).length, 2);
  assert.match(vorn, /mitte &lt;b&gt; kaufen/);
  assert.match(vorn, /auch „kaufen mitte &lt;b&gt;“ \(10\)/, 'zusammengelegte Schreibweise steht dabei');
  assert.match(alle, /Reihenfolgehilfe, keine Prognose/);
  assert.match(vorn, /Titel und Beschreibung klickstärker/);
  assert.match(ansicht(DATEN, 'teil=chancen&g=11-20'), /Keine Suchanfragen in diesem Bereich/);
});

test('Doppelungen, Verlauf und Ruhezeiten', () => {
  assert.match(ansicht(DATEN, 'teil=doppelt'), /\/collections\/a<span class="muted"> gegen <\/span>\/collections\/b/);
  assert.match(ansicht(DATEN, 'teil=doppelt'), /data-l="Lesart">Konkurrenz möglich</);
  assert.match(ansicht(DATEN, 'teil=doppelt'), /1 Suchanfrage · 100 Einblendungen · Konkurrenz möglich</);
  const verlauf = ansicht(DATEN, 'teil=verlauf');
  assert.match(verlauf, /<b>−100<\/b>/);
  assert.match(verlauf, /<b>\+300<\/b>/);
  assert.match(verlauf, /Daten erst ab 24\.09\.2026/);
  const ruhe = ansicht(DATEN, 'teil=ruhe');
  assert.match(ruhe, /href="https:\/\/www\.teppich-paradies\.net\/collections\/a"/);
  assert.match(ruhe, /<li>\/products\/\*<\/li>/, 'eine Gruppe von Seiten ist kein Link');
  assert.equal(ruhe.match(/seo-ruhe/g).length, 2, 'gleiche Messung = ein Block');
  assert.match(ansicht({ ...DATEN, ruhezeiten: { fehler: 'Die Datei ist beschädigt.' } }, 'teil=ruhe'), /können nicht gelesen werden/);
});

test('Leerer Zustand nennt beide Wege, veraltete Daten warnen, Störung bleibt Störung', () => {
  const leer = ansicht({ verfuegbar: false, ruhezeiten: { eintraege: [] } });
  assert.match(leer, /Exportieren/);
  assert.match(leer, /--anmelden/);
  assert.doesNotMatch(leer, /role="tablist"/);
  assert.match(ansicht({ ...DATEN, alter: { tage: 40, veraltet: true } }), /Die Daten sind 40 Tage alt/);
  assert.doesNotMatch(ansicht(DATEN), /Tage alt/);
  assert.match(ansicht({ fehler: true }), /Störung/);
  for (const teil of ['', 'chancen', 'doppelt', 'verlauf', 'ruhe']) assert.match(ansicht({ ...auswerten({}), verfuegbar: true, ruhezeiten: { eintraege: [] } }, `teil=${teil}`), /class="empty"/, `leer: ${teil}`);
});

test('Oeffentliche Fassung: die Ansicht holt Zahlen nur ueber /api, unter docs/ liegt keine Datendatei', () => {
  const roh = fs.readFileSync(new URL('../ansichten/seo.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...roh.matchAll(/fetch\w*\('([^']+)'/g)].map(m => m[1]), ['/api/seo/monitor']);
  const dateien = fs.readdirSync(new URL('..', import.meta.url), { recursive: true }).filter(n => /seo|auswertung|ruhezeiten/i.test(n) && !/^tests\//.test(n)).sort();
  assert.deepEqual(dateien, ['ansichten/seo.mjs', 'stile/seo.css']);
});
