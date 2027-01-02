// Nur Fixtures und temporaere Ordner: kein plutil, kein launchctl, kein Zugriff auf echte Dienste oder Aufgaben.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseLaunchctl, taktAusPlist, statusJeLabel, baueDienste, leseDienste, datumImNamen, kopfAus, leseAufgaben,
  sammleUebersicht, rendere, auffaellig, leseVorpruefungen, PREFIX, PREFIX_EXTERN,
} from '../lib/automationen-uebersicht.mjs';
import { main } from '../scripts/automationen-uebersicht.mjs';
import { schreibStatus } from '../lib/routinen.mjs';

const JETZT = new Date('2026-12-03T12:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tp-auto-'));
const L = n => `${PREFIX}${n}`;

test('parseLaunchctl: Kopfzeile, laufende, beendete und negative Exit-Codes', () => {
  const k = parseLaunchctl('PID\tStatus\tLabel\n-\t0\tnet.teppich-paradies.a\n123\t-15\tnet.teppich-paradies.b\n-\t78\tcom.fremd.x\n');
  assert.deepEqual(k.get('net.teppich-paradies.a'), { pid: null, exit: 0 });
  assert.deepEqual(k.get('net.teppich-paradies.b'), { pid: 123, exit: -15 });
  assert.equal(k.size, 3);
  assert.equal(parseLaunchctl('').size, 0);
});

test('taktAusPlist: Intervall, Kalender (Luecke, Wochentage, Monat), KeepAlive, nur Start', () => {
  assert.deepEqual(taktAusPlist({ StartInterval: 300 }), { art: 'intervall', text: 'alle 5 Min', lueckeMin: 5 });
  assert.equal(taktAusPlist({ StartInterval: 3600 }).text, 'stündlich');
  assert.deepEqual(taktAusPlist({ StartCalendarInterval: { Hour: 22, Minute: 30 } }), { art: 'kalender', text: 'täglich 22:30', lueckeMin: 1440 });
  assert.deepEqual(taktAusPlist({ StartCalendarInterval: { Minute: 20 } }), { art: 'kalender', text: 'stündlich :20', lueckeMin: 60 });
  const woechentlich = taktAusPlist({ StartCalendarInterval: { Weekday: 0, Hour: 4, Minute: 30 } });
  assert.deepEqual(woechentlich, { art: 'kalender', text: 'So 04:30', lueckeMin: 7 * 1440 });
  // Dienstag und Montag: laengste Luecke Dienstag bis Montag = 6 Tage
  assert.equal(taktAusPlist({ StartCalendarInterval: [{ Weekday: 2, Hour: 9, Minute: 30 }, { Weekday: 1, Hour: 9, Minute: 30 }] }).lueckeMin, 6 * 1440);
  // Weekday 7 ist wie 0 Sonntag
  assert.equal(taktAusPlist({ StartCalendarInterval: { Weekday: 7, Hour: 1, Minute: 0 } }).text, 'So 01:00');
  const monat = taktAusPlist({ StartCalendarInterval: [1, 2, 3].map(Day => ({ Day, Hour: 6, Minute: 40 })) });
  assert.equal(monat.text, 'monatlich am 1., 2., 3. 06:40');
  assert.equal(monat.lueckeMin, 31 * 1440);
  const viele = taktAusPlist({ StartCalendarInterval: [6, 7, 8, 9].map(Hour => ({ Hour, Minute: 0 })) });
  assert.match(viele.text, /… \(4 Zeiten\)$/);
  assert.deepEqual(taktAusPlist({ KeepAlive: true }), { art: 'dauerhaft', text: 'dauerhaft (KeepAlive)', lueckeMin: null });
  assert.equal(taktAusPlist({ RunAtLoad: true }).art, 'start');
  assert.equal(taktAusPlist({}).lueckeMin, null);
});

test('statusJeLabel: bündelt mehrere Statusdateien eines Dienstes, juengster Erfolg gewinnt, Stoerung und Fenster bleiben', () => {
  const defs = [{ id: 'x1', label: L('x'), fenster: null }, { id: 'x2', label: L('x'), fenster: { von: 7 } }, { id: 'y', label: L('y'), fenster: null }];
  const k = statusJeLabel([
    { id: 'x1', titel: 'A', ok: true, stumm: false, letzterErfolg: '2026-12-01T10:00:00Z' },
    { id: 'x2', titel: 'B', ok: false, stumm: false, letzterErfolg: '2026-12-02T10:00:00Z' },
    { id: 'unbekannt', titel: 'C', ok: true },
  ], defs);
  assert.deepEqual([...k.keys()], [L('x')]);
  const x = k.get(L('x'));
  assert.equal(x.ok, false);
  assert.equal(x.letzterErfolg, '2026-12-02T10:00:00Z');
  assert.equal(x.fenster, true);
});

test('baueDienste: Exit, nicht geladen, gestoert, stumm, mehr als zwei Takte ohne Erfolg', () => {
  const dienste = [
    { label: L('ok'), plist: { StartInterval: 3600 } },
    { label: L('exit'), plist: { StartInterval: 3600 } },
    { label: L('laeuft'), plist: { KeepAlive: true } },
    { label: L('fehlt'), plist: { StartInterval: 3600 } },
    { label: L('alt'), plist: { StartCalendarInterval: { Hour: 8, Minute: 0 } } },
    { label: L('knapp'), plist: { StartCalendarInterval: { Hour: 8, Minute: 0 } } },
    { label: L('gestoert'), plist: { StartInterval: 3600 } },
    { label: L('stumm'), plist: { StartInterval: 3600 } },
    { label: L('fenster'), plist: { StartInterval: 3600 } },
  ];
  const geladen = parseLaunchctl(['ok', 'exit', 'laeuft', 'alt', 'knapp', 'gestoert', 'stumm', 'fenster'].map(n => {
    const [pid, ex] = n === 'exit' ? ['-', 1] : n === 'laeuft' ? ['77', -15] : ['-', 0];
    return `${pid}\t${ex}\t${L(n)}`;
  }).join('\n'));
  const vor = h => new Date(JETZT.getTime() - h * 3_600_000).toISOString();
  const status = new Map([
    [L('ok'), { ok: true, stumm: false, fenster: false, letzterErfolg: vor(1) }],
    [L('alt'), { ok: true, stumm: false, fenster: false, letzterErfolg: vor(24 * 3) }],
    [L('knapp'), { ok: true, stumm: false, fenster: false, letzterErfolg: vor(40) }],
    [L('gestoert'), { ok: false, stumm: false, fenster: false, letzterErfolg: vor(1) }],
    [L('stumm'), { ok: true, stumm: true, fenster: false, letzterErfolg: vor(1) }],
    [L('fenster'), { ok: true, stumm: false, fenster: true, letzterErfolg: vor(30) }],
  ]);
  const z = Object.fromEntries(baueDienste(dienste, geladen, status, JETZT).map(d => [d.name, d]));
  assert.deepEqual(z.ok.gruende, []);
  assert.deepEqual(z.exit.gruende, ['Exit 1']);
  assert.deepEqual(z.laeuft.gruende, [], 'laufender Dienst mit altem Exit -15 ist kein Befund');
  assert.deepEqual(z.fehlt.gruende, ['nicht geladen']);
  assert.deepEqual(z.alt.gruende, ['kein Erfolg seit 3 Tagen']);
  assert.deepEqual(z.knapp.gruende, [], '40 Stunden bei taeglichem Takt sind weniger als zwei Takte');
  assert.deepEqual(z.gestoert.gruende, ['Status gestört']);
  assert.deepEqual(z.stumm.gruende, ['Status stumm']);
  assert.deepEqual(z.fenster.gruende, [], 'mit Zeitfenster entscheidet nur stumm');
  assert.equal(z.ok.letzterErfolg, '2026-12-03 12:00');
  assert.equal(z.exit.letzterErfolg, null);
  assert.equal(z.exit.statusQuelle, false);
});

test('Dienste mit dem aelteren Praefix de.teppichparadies. erscheinen, ihr Ausfall ist auffaellig (#3752)', () => {
  const dir = tmp();
  const label = `${PREFIX_EXTERN}bildpruefung`;
  fs.writeFileSync(path.join(dir, `${label}.plist`), '');
  const r = leseDienste({ agentsDir: dir, plutil: () => ({ StartCalendarInterval: { Hour: 3, Minute: 15 } }), launchctl: () => `-\t1\t${label}\n-\t0\t${PREFIX_EXTERN}nurgeladen\n` });
  assert.deepEqual(r.dienste.map(d => d.label), [label, `${PREFIX_EXTERN}nurgeladen`]);
  const [z] = baueDienste(r.dienste, r.geladen, new Map());
  assert.equal(z.name, 'bildpruefung');
  assert.deepEqual(z.gruende, ['Exit 1']);
});

test('leseDienste: nur genaue .plist-Dateien, unlesbare Plist bleibt sichtbar, nur geladene ohne Plist kommen dazu', () => {
  const dir = tmp();
  for (const n of ['a.plist', 'b.plist', 'c.plist.sicherung-20260925', 'd.txt']) fs.writeFileSync(path.join(dir, `${PREFIX}${n}`), '');
  fs.writeFileSync(path.join(dir, 'com.fremd.plist'), '');
  const gelesen = [];
  const r = leseDienste({
    agentsDir: dir,
    plutil: datei => { gelesen.push(path.basename(datei)); if (datei.endsWith('b.plist')) throw new Error('kaputt'); return { StartInterval: 60 }; },
    launchctl: () => `PID\tStatus\tLabel\n-\t0\t${L('a')}\n-\t0\t${L('nurgeladen')}\n-\t0\tcom.apple.x\n`,
  });
  assert.deepEqual(gelesen, [`${PREFIX}a.plist`, `${PREFIX}b.plist`]);
  assert.deepEqual(r.dienste.map(d => [d.label, d.plist !== null]), [[L('a'), true], [L('b'), false], [L('nurgeladen'), false]]);
  assert.equal(r.geladen.size, 3);
  // fehlender Ordner und launchctl-Fehler werfen nicht
  const leer = leseDienste({ agentsDir: path.join(dir, 'gibtsnicht'), launchctl: () => { throw new Error('kein launchctl'); } });
  assert.deepEqual(leer.dienste, []);
});

test('Aufgaben: Datum im Namen, Kopf der SKILL.md, abgelaufene Einmal-Aufgaben als Archivkandidat', () => {
  assert.equal(datumImNamen('black-week-rueckbau-2026-12-01'), '2026-12-01');
  assert.equal(datumImNamen('lieferant-a-masspreise-2027'), null);
  assert.equal(datumImNamen('x-2026-13-45'), null, 'kein gueltiges Datum');
  assert.equal(datumImNamen('11880-nachhaken'), null);
  assert.deepEqual(kopfAus('---\nname: a\ndescription: "Montags: etwas, mit: Doppelpunkt"\n---\nText'), { name: 'a', beschreibung: 'Montags: etwas, mit: Doppelpunkt' });
  assert.deepEqual(kopfAus('kein Kopf'), { name: '', beschreibung: '' });

  const dir = tmp();
  const lege = (id, text) => { fs.mkdirSync(path.join(dir, id)); if (text != null) fs.writeFileSync(path.join(dir, id, 'SKILL.md'), text); };
  lege('wochen', '---\nname: wochen\ndescription: Jeden Montag\n---\n');
  lege('vorbei-2026-12-02', '---\nname: v\ndescription: Einmalig\n---\n');
  lege('heute-2026-12-03', '---\nname: h\ndescription: Einmalig heute\n---\n');
  lege('spaeter-2026-12-23', '---\nname: s\ndescription: Einmalig spaeter\n---\n');
  lege('ohne-datei', null);
  fs.writeFileSync(path.join(dir, 'lose-datei.txt'), 'x');
  const a = leseAufgaben(dir, JETZT);
  assert.deepEqual(a.map(x => [x.id, x.archivkandidat]), [['heute-2026-12-03', false], ['ohne-datei', false], ['spaeter-2026-12-23', false], ['vorbei-2026-12-02', true], ['wochen', false]]);
  assert.equal(a.find(x => x.id === 'wochen').beschreibung, 'Jeden Montag');
  assert.deepEqual(leseAufgaben(path.join(dir, 'gibtsnicht'), JETZT), []);
});

test('sammleUebersicht und Ausgabe: echte Statusdatei, Auffaellig-Zeile, Tabelle und JSON', () => {
  const privat = tmp();
  const agents = tmp();
  fs.writeFileSync(path.join(agents, `${L('stand-datei')}.plist`), '<plist/>');
  fs.writeFileSync(path.join(agents, `${L('shopwache')}.plist`), '<plist/>');
  schreibStatus(privat, 'stand-datei', { ok: true, meldung: 'Version 3' }, new Date(JETZT.getTime() - 3_600_000));
  const tasks = tmp();
  fs.mkdirSync(path.join(tasks, 'alt-2026-11-01'));
  fs.writeFileSync(path.join(tasks, 'alt-2026-11-01', 'SKILL.md'), '---\nname: alt\ndescription: Einmalig am 01.11.\n---\n');
  const plists = { [`${L('stand-datei')}`]: { StartCalendarInterval: { Minute: 40 } }, [`${L('shopwache')}`]: { StartCalendarInterval: { Hour: 8, Minute: 0 } } };
  const quellen = {
    agentsDir: agents,
    dienste: () => leseDienste({ agentsDir: agents, plutil: d => plists[path.basename(d, '.plist')], launchctl: () => `-\t0\t${L('stand-datei')}\n-\t1\t${L('shopwache')}\n` }),
    aufgaben: () => leseAufgaben(tasks, JETZT),
  };
  const u = sammleUebersicht({ jetzt: JETZT, env: { TP_PRIVAT_DIR: privat }, home: tmp() }, quellen);
  const sd = u.dienste.find(d => d.name === 'stand-datei');
  assert.equal(sd.statusQuelle, true);
  assert.equal(sd.letzterErfolg, '2026-12-03 12:00', 'Europe/Berlin: eine Stunde vor 13:00');
  assert.deepEqual(sd.gruende, []);
  assert.deepEqual(u.dienste.find(d => d.name === 'shopwache').gruende, ['Exit 1']);
  assert.equal(u.auffaellig.zeile, 'Auffällig: shopwache (Exit 1); abgelaufene Einmal-Aufgaben, Archivkandidaten: alt-2026-11-01');
  const text = rendere(u);
  assert.match(text, /launchd-Dienste \(2\)/);
  assert.match(text, /Geplante App-Aufgaben \(1; Zeitplan steht nicht in SKILL\.md\)/);
  assert.match(text, /Cloud-Aufgaben: von hier nicht lesbar\./);
  assert.match(text, /alt-2026-11-01 .*einmalig, 2026-11-01 vorbei: Archivkandidat/);
  assert.match(text, /shopwache .*keine Statusdatei/);

  const ausgaben = [];
  assert.equal(main(['--json'], { aus: t => ausgaben.push(t), env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, quellen }), 0);
  const json = JSON.parse(ausgaben[0]);
  assert.equal(json.dienste.length, 2);
  assert.equal(json.auffaellig.archivkandidaten[0], 'alt-2026-11-01');
  assert.equal(main(['--tabelle'], { aus: () => {}, fehler: () => {} }), 2);
});

test('auffaellig: ohne Befund steht "nichts"', () => {
  assert.equal(auffaellig([{ name: 'a', gruende: [] }], [{ id: 'x', archivkandidat: false }]).zeile, 'Auffällig: nichts');
});

test('launchctl nicht lesbar: kein Dienst gilt als "nicht geladen", der Quellenfehler steht in der Auffaellig-Zeile', () => {
  const dienste = () => ({ dienste: [{ label: 'net.teppich-paradies.a', plist: null }], geladen: new Map(), launchctlFehler: true });
  const u = sammleUebersicht({ jetzt: new Date('2026-12-03T12:00:00Z') }, { dienste, status: () => [], aufgaben: () => [], vorpruefungen: () => [] });
  assert.deepEqual(u.dienste[0].gruende, []);
  assert.match(u.auffaellig.zeile, /launchctl list nicht lesbar/);
  assert.match(rendere(u), /\?/);
  const ok = sammleUebersicht({ jetzt: new Date('2026-12-03T12:00:00Z') }, { dienste: () => ({ dienste: [{ label: 'net.teppich-paradies.a', plist: null }], geladen: new Map() }), status: () => [], aufgaben: () => [], vorpruefungen: () => [] });
  assert.deepEqual(ok.dienste[0].gruende, ['nicht geladen']);
  assert.equal(leseDienste({ agentsDir: '/gibt/es/nicht', launchctl: () => { throw new Error('x'); } }).launchctlFehler, true);
});

test('Vorpruefungen: Merkzettel lesen, nicht eingerichtete zeigen, Chat-Waechter einbeziehen, Fehler sind auffaellig', () => {
  const privat = tmp();
  const leer = leseVorpruefungen(privat, JETZT);
  assert.deepEqual(leer.map(v => v.id), ['ki-lernen-youtube', 'auslauf-sammlungen', 'gmail-aufraeumen']);
  assert.ok(leer.every(v => v.eingerichtet === false && v.gespart === 0 && !v.fehler), 'ohne Merkzettel: noch nicht eingerichtet, kein Fehler');

  const ordner = path.join(privat, 'routinen', 'vorpruefung');
  fs.mkdirSync(ordner, { recursive: true });
  fs.writeFileSync(path.join(ordner, 'gmail-aufraeumen.json'), JSON.stringify({ letztePruefung: '2026-12-03T11:00:00Z', letztesErgebnis: 'NICHTS', grund: 'keine neue Mail im Posteingang', gestartet: 2, gespart: 5 }));
  fs.writeFileSync(path.join(ordner, 'ki-lernen-youtube.json'), JSON.stringify({ letztePruefung: '2026-12-03T19:00:00Z', letztesErgebnis: 'START', grund: 'Vorprüfung nicht möglich (abruf.sh fehlt)', fehler: true, gestartet: 1, gespart: 0 }));
  fs.writeFileSync(path.join(ordner, 'auslauf-sammlungen.json'), '{kaputt');
  fs.mkdirSync(path.join(privat, 'chat-waechter'));
  fs.writeFileSync(path.join(privat, 'chat-waechter', 'stand.json'), JSON.stringify({ vorpruefung: { letzteVorpruefung: '2026-12-03T11:30:00Z', letzterStart: '2026-12-03T09:00:00Z', grund: 'kein Chat bewegt', gespart: 40 } }));
  const v = leseVorpruefungen(privat, JETZT);
  const nach = id => v.find(x => x.id === id);
  assert.equal(nach('gmail-aufraeumen').gespart, 5);
  assert.equal(nach('gmail-aufraeumen').ergebnis, 'NICHTS');
  assert.equal(nach('ki-lernen-youtube').fehler, true);
  assert.equal(nach('auslauf-sammlungen').fehler, true, 'kaputter Merkzettel ist ein Befund, nie still leer');
  assert.equal(nach('auslauf-sammlungen').grund, 'Merkzettel unlesbar');
  assert.equal(nach('chat-waechter').gespart, 40);
  assert.equal(nach('chat-waechter').ergebnis, 'NICHTS');
  assert.equal(nach('chat-waechter').gestartet, null);

  const u = sammleUebersicht({ jetzt: JETZT, env: { TP_PRIVAT_DIR: privat }, home: tmp() }, { dienste: () => ({ dienste: [], geladen: new Map() }), status: () => [], aufgaben: () => [] });
  assert.equal(u.vorpruefungen.length, 4);
  assert.match(u.auffaellig.zeile, /Vorprüfung ohne Befund, KI startet wie bisher: ki-lernen-youtube \(Vorprüfung nicht möglich \(abruf\.sh fehlt\)\), auslauf-sammlungen \(Merkzettel unlesbar\)/);
  const text = rendere(u);
  assert.match(text, /Vorprüfungen ohne KI \(4;/);
  assert.match(text, /gmail-aufraeumen\s+gmail-aufraeumen\s+stündlich 7–19 Uhr/);
  assert.match(text, /chat-waechter\s+chat-waechter\s+stündlich Mo–Sa\s+.*\s\?\s+40/, 'Chat-Wächter kennt keine Startzahl: Fragezeichen');
  // Ohne Befund: keine Vorpruefungs-Meldung, Abschnitt nur mit Eintraegen
  assert.equal(auffaellig([], [], [{ id: 'x', fehler: false }]).zeile, 'Auffällig: nichts');
  assert.doesNotMatch(rendere({ ...u, vorpruefungen: [] }), /Vorprüfungen ohne KI/);
});

test('Mitlaeufer mit laengerer Frist: stuendlicher Dienst mit woechentlicher Statusdatei ist nach 5 Tagen nicht auffaellig', () => {
  // Fall 23.12.2026: sammeldatei (stuendlich) traegt nur den GLS-Abgleich (versand-istkosten, Frist 10 Tage) -
  // vorher meldete die Uebersicht "kein Erfolg seit 5 Tagen".
  const defs = [{ id: 'gls', label: L('sammel'), fenster: null, stummNachMin: 14_400 }];
  const vor = h => new Date(JETZT.getTime() - h * 3_600_000).toISOString();
  const status = statusJeLabel([{ id: 'gls', titel: 'GLS', ok: true, stumm: false, letzterErfolg: vor(24 * 5) }], defs);
  assert.equal(status.get(L('sammel')).stummNachMin, 14_400);
  const geladen = parseLaunchctl(`-\t0\t${L('sammel')}`);
  const [d] = baueDienste([{ label: L('sammel'), plist: { StartCalendarInterval: { Minute: 0 } } }], geladen, status, JETZT);
  assert.deepEqual(d.gruende, []);
  // Ueber der Frist meldet sie weiter.
  const alt = statusJeLabel([{ id: 'gls', titel: 'GLS', ok: true, stumm: false, letzterErfolg: vor(24 * 11) }], defs);
  const [d2] = baueDienste([{ label: L('sammel'), plist: { StartCalendarInterval: { Minute: 0 } } }], geladen, alt, JETZT);
  assert.deepEqual(d2.gruende, ['kein Erfolg seit 11 Tagen']);
});
