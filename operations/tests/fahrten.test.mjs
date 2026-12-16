// Nur erfundene Koordinaten (mitten im Atlantik) und erfundene Antworten; kein Netz, kein Schluesselbund.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abstandM, auswerten, bereinige, dieselMittel, spritkosten, tagesgrenzen } from '../lib/fahrten.mjs';
import { abrufer, ausSchluesselbund, main, offeneTage, pajAnmelden, raeumeAuf } from '../../scripts/paj-fahrten.mjs';
import { liesStatus, STATUS_DATEIEN } from '../lib/routinen.mjs';

const TAG = '2026-12-14';
const GRENZEN = tagesgrenzen(TAG);
const START = GRENZEN.von + 8 * 3600;
const KM_GRAD = 1 / 111.195; // 1 km nach Norden in Grad
const punkt = (sek, km, speed) => ({ lat: 30 + km * KM_GRAD, lng: -40, dateunix: START + sek, speed });
/** `n` Schritte a 30 s mit 60 km/h (0,5 km je Schritt). */
const strecke = (abSek, abKm, n) => Array.from({ length: n + 1 }, (_, i) => punkt(abSek + i * 30, abKm + i * 0.5, i === n ? 0 : 60));

test('tagesgrenzen: Berliner Tag, auch bei Zeitumstellung', () => {
  assert.equal(GRENZEN.von, Date.parse('2026-12-13T23:00:00Z') / 1000);
  const stunden = t => { const g = tagesgrenzen(t); return (g.bis - g.von) / 3600; };
  assert.deepEqual([stunden(TAG), stunden('2026-03-29'), stunden('2026-10-25')], [24, 23, 25]);
  assert.throws(() => tagesgrenzen('2026-02-30'));
});

test('auswerten: zwei Fahrten, Standzeit ab 10 Minuten, kurzer Halt bleibt in der Fahrt', () => {
  const r = auswerten([
    ...strecke(0, 0, 20),            // 10 km, 10 Min.
    ...strecke(600 + 240, 10, 10),   // 4 Min. Halt, dann 5 km
    ...strecke(1140 + 3600, 15, 4),  // 60 Min. Stand, dann 2 km
  ], GRENZEN);
  assert.deepEqual(r.fahrten.map(f => f.km), [15, 2]);
  assert.equal(r.fahrten[0].fahrzeitMin, 15);
  assert.equal(r.fahrten[0].dauerMin, 19);
  assert.deepEqual(r.standzeiten.map(s => s.dauerMin), [60]);
  assert.equal(r.km, 17);
  assert.equal(r.fahrzeitMin, 17);
  assert.deepEqual(r.luecken, []);
});

test('auswerten: Grenze der Standzeit liegt bei genau 10 Minuten', () => {
  const mitHalt = sek => auswerten([...strecke(0, 0, 4), ...strecke(120 + sek, 2, 4)], GRENZEN);
  assert.equal(mitHalt(599).fahrten.length, 1);
  assert.equal(mitHalt(600).fahrten.length, 2);
});

test('auswerten: GPS-Zittern im Stand ergibt keine Kilometer', () => {
  const r = auswerten(Array.from({ length: 60 }, (_, i) => punkt(i * 30, (i % 2) * 0.03, i % 2 ? 4 : 0)), GRENZEN);
  assert.equal(r.km, 0);
  assert.equal(r.fahrten.length, 0);
  assert.equal(r.standzeiten.length, 1);
});

test('bereinige: Sprung, Nullpunkt, Doppeltes, Unlesbares und Nachbartag fallen weg', () => {
  const gut = strecke(0, 0, 10);
  const r = bereinige([...gut].reverse().concat([
    punkt(45, 300, 60), { lat: 0, lng: 0, dateunix: START + 50, speed: 0 }, punkt(30, 0.5, 60),
    { lat: null, lng: -40, dateunix: START + 55 }, { ...punkt(0, 0, 60), dateunix: GRENZEN.bis },
  ]), GRENZEN);
  assert.equal(r.punkte.length, gut.length);
  assert.equal(r.verworfen, 5);
  assert.equal(auswerten([...gut, punkt(45, 300, 60)], GRENZEN).km, 5);
});

test('bereinige: falscher erster Punkt kippt nicht den ganzen Tag', () => {
  const r = auswerten([punkt(-30, 900, 0), ...strecke(0, 0, 10)], GRENZEN);
  assert.equal(r.km, 5);
  assert.equal(r.luecken.length, 0);
});

test('auswerten: Ortswechsel ohne Aufzeichnung ist Luecke, weder Fahrt noch Stand noch Kilometer', () => {
  const r = auswerten([...strecke(0, 0, 4), ...strecke(120 + 1800, 12, 4)], GRENZEN);
  assert.equal(r.km, 4);
  assert.equal(r.fahrten.length, 2);
  assert.equal(r.standzeiten.length, 0);
  assert.equal(r.luecken[0].luftlinieKm, 10);
  // Dasselbe nach einem Sprung, den drei stimmige Punkte bestaetigen.
  const s = auswerten([...strecke(0, 0, 4), ...strecke(150, 500, 4)], GRENZEN);
  assert.equal(s.km, 4);
  assert.equal(s.luecken.length, 1);
});

test('auswerten: ohne Punkte unbekannt statt 0 km', () => {
  const r = auswerten([], GRENZEN);
  assert.deepEqual([r.km, r.fahrzeitMin, r.bewegung], [null, null, 'keine-meldung']);
  // Im Stand meldet sich der Tracker: das ist "nicht gefahren", nicht "keine Meldung".
  const stand = auswerten([punkt(0, 0, 0), punkt(3600, 0, 0)], GRENZEN);
  assert.deepEqual([stand.km, stand.bewegung], [0, 'nicht-gefahren']);
  assert.equal(auswerten([punkt(0, 0, 0), punkt(3600, 20, 0)], GRENZEN).bewegung, 'unklar');
});

test('auswerten: Rangieren unter 200 m ist keine eigene Fahrt, bleibt aber in den Summen', () => {
  const r = auswerten([...strecke(0, 0, 4), punkt(1800, 2, 0), punkt(1830, 2.1, 8), punkt(1860, 2.1, 0), punkt(3600, 2.1, 0)], GRENZEN);
  assert.deepEqual([r.fahrten.length, r.rangiert, r.km, r.bewegung], [1, 1, 2.1, 'gefahren']);
});

test('main: Tag ohne Meldung des Trackers steht im Status, ohne Fahrzeugnamen', async () => {
  const a = aufbau({ daten: () => json({ success: [] }) });
  assert.equal(await main([], a.deps), 0);
  assert.equal(JSON.parse(fs.readFileSync(a.datei, 'utf8')).fahrzeuge[0].bewegung, 'keine-meldung');
  assert.match(liesStatus(a.privat, 'fahrten').meldung, /1× keine Meldung vom Tracker$/);
});

test('abstandM: ein Breitengrad sind rund 111,2 km', () => assert.ok(Math.abs(abstandM({ lat: 30, lng: -40 }, { lat: 31, lng: -40 }) - 111_195) < 5));

test('Diesel: nur offene Tankstellen mit Preis; Kosten bleiben leer, wenn etwas fehlt', () => {
  const stations = [{ isOpen: true, price: 1.6 }, { isOpen: true, price: 1.7 }, { isOpen: false, price: 9 }, { isOpen: true, price: null }, { isOpen: true, price: false }];
  assert.deepEqual(dieselMittel({ ok: true, stations }), { eurJeLiter: 1.65, tankstellen: 2 });
  assert.throws(() => dieselMittel({ ok: false, message: 'x' }));
  assert.throws(() => dieselMittel({ ok: true, stations: [] }));
  assert.equal(spritkosten(100, 8, 1.65), 13.2);
  assert.deepEqual([spritkosten(null, 8, 1.65), spritkosten(100, null, 1.65), spritkosten(100, 8, null), spritkosten(100, 0, 1.65)], [null, null, null, null]);
});

test('offeneTage: erster Lauf nur gestern, danach Luecken nachholen, hoechstens sieben', () => {
  assert.deepEqual(offeneTage([], '2026-12-16'), ['2026-12-15']);
  assert.deepEqual(offeneTage(['2026-12-15'], '2026-12-16'), []);
  assert.deepEqual(offeneTage(['2026-12-12'], '2026-12-16'), ['2026-12-13', '2026-12-14', '2026-12-15']);
  assert.equal(offeneTage(['2026-11-01'], '2026-12-16').length, 7);
});

test('Schluesselbund: fehlender Eintrag ergibt null, nie einen Fehlertext', () => {
  assert.equal(ausSchluesselbund('x', () => { throw new Error('geheim'); }), null);
  assert.deepEqual(ausSchluesselbund('x', args => (args.includes('-w') ? 'pw\n' : '    "acct"<blob>="konto"\n')), { konto: 'konto', geheim: 'pw' });
});

const JETZT = new Date('2026-12-15T08:20:00Z');
const json = (daten, status = 200) => new Response(JSON.stringify(daten), { status });
/** Erfundenes Portal; `antworten` ersetzt einzelne Antworten. */
function aufbau(antworten = {}) {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-fahrten-'));
  const abrufe = []; const zeilen = []; const gemeldet = [];
  const fetchImpl = async (url, o = {}) => {
    abrufe.push(`${o.method || 'GET'} ${new URL(url).host}${new URL(url).pathname}`);
    if (url.includes('tankerkoenig')) return (antworten.diesel || (() => json({ ok: true, stations: [{ isOpen: true, price: 1.6 }] })))(url);
    if (url.endsWith('/login')) return (antworten.login || (() => json({ success: { token: 'tok' } })))();
    if (url.endsWith('/device')) return (antworten.device || (() => json({ success: [{ id: 7, name: 'Testwagen' }] })))();
    return (antworten.daten || (() => json({ success: strecke(0, 0, 20) })))();
  };
  const deps = {
    env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, fetchImpl, pauseMs: 0, aus: t => zeilen.push(t), fehler: t => zeilen.push(t), melde: (...m) => gemeldet.push(m),
    geheimnis: d => (d === 'tp-paj-gps' ? { konto: 'k@example.org', geheim: 'streng-geheim' } : null),
  };
  return { privat, abrufe, zeilen, gemeldet, deps, datei: path.join(privat, 'fahrten', `${TAG}.json`) };
}

test('main: legt den Vortag ab, Kosten leer ohne Schluessel, Protokoll ohne Orte und Geheimnisse', async () => {
  const a = aufbau();
  assert.equal(await main([], a.deps), 0);
  const d = JSON.parse(fs.readFileSync(a.datei, 'utf8'));
  assert.equal(d.fahrzeuge[0].km, 10);
  assert.deepEqual([d.dieselpreis, d.fahrzeuge[0].spritkostenEur], [null, null]);
  assert.equal(fs.statSync(a.datei).mode & 0o777, 0o600);
  const s = liesStatus(a.privat, 'fahrten');
  assert.equal(s.ok, true);
  assert.match(s.hinweis, /Tankerkönig-Schlüssel/);
  assert.doesNotMatch(a.zeilen.join('\n') + JSON.stringify(s), /streng-geheim|example\.org|Testwagen|-40/);
  assert.deepEqual(a.abrufe.filter(x => !x.startsWith('GET')), ['POST connect.paj-gps.de/api/v1/login']);
  // Zweiter Lauf am selben Tag: nichts offen, keine Anmeldung.
  const vorher = a.abrufe.length;
  assert.equal(await main([], a.deps), 0);
  assert.equal(a.abrufe.length, vorher);
});

test('main: mit Schluessel, Umkreis und Verbrauch entstehen Kosten', async () => {
  const a = aufbau();
  fs.mkdirSync(path.dirname(a.datei));
  fs.writeFileSync(path.join(a.privat, 'fahrten', 'einstellungen.json'), JSON.stringify({ umkreis: { lat: 30, lng: -40, radiusKm: 5 }, verbrauchL100km: { Testwagen: 10 } }));
  a.deps.geheimnis = () => ({ konto: 'k', geheim: 'g' });
  assert.equal(await main([], a.deps), 0);
  const d = JSON.parse(fs.readFileSync(a.datei, 'utf8'));
  assert.equal(d.dieselpreis.eurJeLiter, 1.6);
  assert.equal(d.fahrzeuge[0].spritkostenEur, 1.6);
  // Preisabruf scheitert: Fahrten bleiben, Kosten leer, Stoerung sichtbar.
  fs.rmSync(a.datei);
  a.deps.fetchImpl = (f => async (u, o) => (u.includes('tankerkoenig') ? json({ ok: false }) : f(u, o)))(a.deps.fetchImpl);
  assert.equal(await main([], a.deps), 1);
  assert.equal(JSON.parse(fs.readFileSync(a.datei, 'utf8')).fahrzeuge[0].spritkostenEur, null);
  assert.equal(liesStatus(a.privat, 'fahrten').art, 'dieselpreis');
});

test('main: abgelehnte Anmeldung wird nie wiederholt und ist eine Stoerung ohne Datei', async () => {
  for (const code of [400, 401, 403, 422]) {
    const a = aufbau({ login: () => json({ error: 'k@example.org' }, code) });
    assert.equal(await main([], a.deps), 1);
    assert.equal(a.abrufe.length, 1, `HTTP ${code}`);
    assert.equal(fs.existsSync(a.datei), false);
    assert.equal(liesStatus(a.privat, 'fahrten').ok, false);
    assert.equal(a.gemeldet.length, 1);
    assert.doesNotMatch(a.zeilen.join(), /example/);
  }
});

test('main: hoechstens ein zweiter Versuch je Lauf', async () => {
  const einmal = aufbau({ login: (n => () => (n++ ? json({ success: { token: 't' } }) : json({}, 503)))(0) });
  assert.equal(await main([], einmal.deps), 0);
  const dauer = aufbau({ daten: () => json({}, 503) });
  assert.equal(await main([], dauer.deps), 1);
  assert.equal(dauer.abrufe.filter(x => x.includes('trackerdata')).length, 2);
  assert.equal(fs.existsSync(dauer.datei), false);
});

test('main: unbekanntes Format ist Stoerung, nie 0 km', async () => {
  for (const antworten of [{ device: () => json({ success: [] }) }, { daten: () => json({ data: [] }) }, { daten: () => json({ success: [{ breite: 1 }] }) }]) {
    const a = aufbau(antworten);
    assert.equal(await main([], a.deps), 1);
    assert.equal(fs.existsSync(a.datei), false);
  }
});

test('main: Probelauf schreibt nichts; heutiger Tag und Unbekanntes abgelehnt', async () => {
  const a = aufbau();
  assert.equal(await main(['--tag', TAG, '--trocken'], a.deps), 0);
  assert.deepEqual(fs.readdirSync(a.privat), []);
  assert.equal(await main(['--tag', '2026-12-15'], a.deps), 2);
  assert.equal(await main(['--foo'], a.deps), 2);
});

test('Nur lesende Endpunkte sind erreichbar', async () => {
  const a = aufbau();
  const lies = await pajAnmelden(abrufer(a.deps), { konto: 'k', geheim: 'g' });
  for (const p of ['device/7', 'customer', 'trackerdata/7/date_range?dateStart=1&dateEnd=2&gps=1/../x']) await assert.rejects(lies(p), /Nur lesende/);
});

test('Loeschfrist: Tagesdateien aelter als 90 Tage fallen weg, anderes bleibt', () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-fahrten-alt-'));
  for (const n of ['2026-09-15.json', '2026-09-16.json', '2026-12-15.json', 'einstellungen.json']) fs.writeFileSync(path.join(ordner, n), '{}');
  assert.equal(raeumeAuf(ordner, '2026-12-15'), 1);
  assert.deepEqual(fs.readdirSync(ordner).sort(), ['2026-09-16.json', '2026-12-15.json', 'einstellungen.json']);
});

test('Dienst: Statusliste, Plist-Vorlage und Einrichtungsskript passen zusammen', () => {
  const def = STATUS_DATEIEN.find(d => d.id === 'fahrten');
  const wurzel = fileURLToPath(new URL('../..', import.meta.url));
  const vorlage = fs.readFileSync(path.join(wurzel, `operations/launchagents/${def.label}.plist.vorlage`), 'utf8');
  assert.match(vorlage, /scripts\/paj-fahrten\.mjs/);
  assert.match(vorlage, /<key>RunAtLoad<\/key><false\/>/);
  const skript = fs.readFileSync(path.join(wurzel, 'operations/scripts/dienste-einrichten.sh'), 'utf8');
  assert.match(skript, /"\$1" != "--fahrten"/);
  assert.match(skript, /\[\[ "\$\{1:-\}" == "--fahrten" \]\]/);
});
