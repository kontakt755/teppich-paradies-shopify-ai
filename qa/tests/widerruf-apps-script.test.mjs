import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Widerrufsformular (domains/widerruf/apps-script/Code.js) in einer VM mit nachgebauten
// Google-Diensten: Missbrauchsbremse, Sammelhinweis, Tagesgrenze, Kontingent-Reserve
// (Rundgang 2026-10-26, #59). Nur erfundene Daten unter example.invalid; nichts wird gesendet.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE = readFileSync(join(root, 'domains', 'widerruf', 'apps-script', 'Code.js'), 'utf8');

function teile(datum) {
  const f = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(f.formatToParts(datum).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
}

function umgebung({ kontingent = 1500, start = '2026-10-26T08:05:00Z' } = {}) {
  const uhr = { jetzt: new Date(start) };
  const cache = new Map();
  const props = new Map([['PROTOKOLL_ID', 'test-protokoll']]);
  const zeilen = [];
  const mails = [];
  const quota = { rest: kontingent };
  const stoerung = { sheet: false, mailAn: '' };
  // Eingriffe fuer Gleichzeitigkeit: Haken nach appendRow, beim Senden und beim Warten (sleep);
  // der Lock merkt sich, ob er gehalten wird, und laesst Wartende erst bei der Freigabe ran.
  const haken = { nachAppend: null, beimSenden: null, beimSchlafen: null };
  const sperre = { gehalten: false, nachFreigabe: [] };
  const schlaf = { n: 0 };
  class Uhr extends Date {
    constructor(...a) { if (a.length) super(...a); else super(uhr.jetzt.getTime()); }
    static now() { return uhr.jetzt.getTime(); }
  }
  const blatt = {
    appendRow: (r) => {
      zeilen.push([...r]);
      if (haken.nachAppend) { const f = haken.nachAppend; haken.nachAppend = null; f(); }
    },
    getLastRow: () => zeilen.length,
    getRange: (zeile) => ({
      getCell: (_r, c) => ({ setValue: (v) => { zeilen[zeile - 1][c - 1] = v; } }),
      getSheet: () => blatt,
      getRow: () => zeile,
    }),
    getParent: () => ({ getUrl: () => 'https://docs.google.example.invalid/protokoll' }),
    deleteRow: () => {},
    setFrozenRows: () => {},
  };
  const ctx = {
    Date: Uhr,
    console: { log: () => {}, error: () => {} },
    JSON, Math, String, Number, Object,
    CacheService: { getScriptCache: () => ({ get: (k) => (cache.has(k) ? cache.get(k) : null), put: (k, v) => { cache.set(k, String(v)); }, remove: (k) => { cache.delete(k); } }) },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { sperre.gehalten = true; },
        releaseLock: () => {
          sperre.gehalten = false;
          const warten = sperre.nachFreigabe.splice(0);
          warten.forEach(f => f());
        },
      }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => { props.set(k, String(v)); } }) },
    SpreadsheetApp: {
      openById: () => { if (stoerung.sheet) throw new Error('Tabelle nicht erreichbar'); return { getSheets: () => [blatt], getId: () => 'test-protokoll' }; },
      create: () => { throw new Error('nicht erwartet'); },
      flush: () => {},
    },
    MailApp: {
      sendEmail: (m) => {
        if (quota.rest <= 0) throw new Error('Kontingent erschoepft');
        if (stoerung.mailAn && m.to === stoerung.mailAn) throw new Error('Adresse ungueltig');
        quota.rest -= 1;
        mails.push(m);
        if (haken.beimSenden) { const f = haken.beimSenden; haken.beimSenden = null; f(m); }
      },
      getRemainingDailyQuota: () => quota.rest,
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ inhalt: s, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      sleep: () => { schlaf.n += 1; if (haken.beimSchlafen) haken.beimSchlafen(); },
      computeDigest: (_a, s) => [...crypto.createHash('sha256').update(s).digest()],
      base64EncodeWebSafe: (b) => Buffer.from(b).toString('base64url'),
      formatDate: (d, _tz, fmt) => {
        const t = teile(d);
        return fmt.replace('yyyy', t.year).replace('MM', t.month).replace('dd', t.day).replace('HH', t.hour).replace('mm', t.minute).replace('ss', t.second);
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  let lfd = 0;
  const senden = (extra = {}) => {
    lfd += 1;
    const antwort = ctx.doPost({ parameter: { bestaetigt: 'ja', name: 'Testkunde ' + lfd, bestellnummer: '#T' + lfd, email: `kunde${lfd}@example.invalid`, ...extra } });
    return JSON.parse(antwort.inhalt);
  };
  const an = (adr) => mails.filter(m => m.to === adr);
  return { uhr, mails, zeilen, quota, props, stoerung, senden, an, cache, haken, sperre, schlaf, KOPIE: 'kontakt@teppich-paradies.net' };
}

test('#59 normale Einsendung: Bestaetigung an den Kunden, Kopie an uns, Zeile im Protokoll', () => {
  const u = umgebung();
  const r = u.senden();
  assert.equal(r.ok, true);
  assert.equal(r.mail, true);
  assert.equal(u.an('kunde1@example.invalid').length, 1);
  assert.equal(u.an(u.KOPIE).length, 1);
  assert.match(u.an(u.KOPIE)[0].subject, /^Widerruf eingegangen: Bestellung #T1/);
  assert.equal(u.zeilen.length, 1);
  assert.equal(u.zeilen[0][8], 'gesendet');
});

test('#59 ueber der Stundengrenze: keine Einzelkopien mehr, genau ein Sammelhinweis je Stunde, alles protokolliert', () => {
  const u = umgebung();
  for (let i = 0; i < 40; i += 1) assert.equal(u.senden().mail, true);
  assert.equal(u.an(u.KOPIE).length, 40);
  for (let i = 0; i < 25; i += 1) {
    const r = u.senden();
    assert.equal(r.ok, true, 'angenommen - der Widerruf zaehlt');
    assert.equal(r.mail, false);
  }
  const kopien = u.an(u.KOPIE);
  assert.equal(kopien.length, 41, '40 Einzelkopien + 1 Sammelhinweis statt 25 weiterer Kopien');
  assert.match(kopien[40].subject, /Stundengrenze erreicht/);
  assert.match(kopien[40].body, /höchstens einmal je Stunde/);
  assert.match(kopien[40].body, /docs\.google\.example\.invalid\/protokoll/);
  assert.equal(u.mails.filter(m => m.to !== u.KOPIE).length, 40, 'keine Kundenmail ueber der Grenze');
  assert.equal(u.zeilen.length, 65, 'jede Einsendung steht im Protokoll');
  assert.match(u.zeilen[64][8], /^NICHT GESENDET: Stundengrenze erreicht/);

  u.uhr.jetzt = new Date('2026-10-26T09:10:00Z');   // neue Stunde: Grenze frei, Einzelmails wieder normal
  assert.equal(u.senden().mail, true);
  assert.equal(u.an(u.KOPIE).length, 42);
});

test('#59 Tagesgrenze: ueber alle Stunden hoechstens 100 Einsendungen mit Einzelmails, danach Sammelhinweis je Stunde', () => {
  const u = umgebung({ start: '2026-10-26T00:30:00Z' });
  let gesendet = 0;
  for (let h = 0; h < 4; h += 1) {
    u.uhr.jetzt = new Date(Date.parse('2026-10-26T00:30:00Z') + h * 3600000);
    for (let i = 0; i < 30; i += 1) if (u.senden().mail) gesendet += 1;
  }
  assert.equal(gesendet, 100);
  assert.equal(u.mails.filter(m => /Tagesgrenze erreicht/.test(m.subject)).length, 1, 'die vierte Stunde: ein Sammelhinweis');
  assert.match(u.mails.find(m => /Tagesgrenze erreicht/.test(m.subject)).body, /Weitere Einsendungen von heute werden nur noch im Protokoll erfasst/);
  assert.match(u.zeilen.at(-1)[8], /Tagesgrenze erreicht/);
  assert.equal(JSON.parse(u.props.get('TAGESZAEHLER')).n, 100, 'ueber der Grenze wird nicht mehr geschrieben');

  u.uhr.jetzt = new Date('2026-10-27T07:00:00Z');   // naechster Tag
  assert.equal(u.senden().mail, true);
});

test('#59 Kontingent-Reserve: bei 200 verbleibenden Mails sendet das Formular nichts mehr, protokolliert aber', () => {
  const u = umgebung({ kontingent: 201 });
  assert.equal(u.senden().mail, true, '201 -> Kundenmail geht noch (danach 200)');
  assert.equal(u.an(u.KOPIE).length, 0, 'die Kopie haette die Reserve angegriffen');
  const r = u.senden();
  assert.equal(r.ok, true);
  assert.equal(r.mail, false);
  assert.equal(u.mails.length, 1);
  assert.equal(u.quota.rest, 200, 'Reserve unangetastet');
  assert.match(u.zeilen.at(-1)[8], /Mail-Kontingent des Kontos fast aufgebraucht/);
});

test('#59 je Adresse hoechstens 3 pro Stunde (abgewiesen), Honigtopf: keine Kundenmail, Kopie innerhalb der Grenzen', () => {
  const u = umgebung();
  for (let i = 0; i < 3; i += 1) assert.equal(u.senden({ email: 'gleich@example.invalid' }).ok, true);
  const vierte = u.senden({ email: 'gleich@example.invalid' });
  assert.equal(vierte.ok, false);
  assert.equal(vierte.fehler, 'zu_viele');
  assert.equal(u.zeilen.length, 3);

  const v = umgebung();
  const r = v.senden({ website: 'http://spam.example.invalid' });
  assert.equal(r.ok, true);
  assert.equal(r.mail, false);
  assert.equal(v.an('kunde1@example.invalid').length, 0);
  assert.equal(v.an(v.KOPIE).length, 1);
  assert.match(v.an(v.KOPIE)[0].subject, /OHNE BESTÄTIGUNG AN KUNDEN/);
});

// Codex-Review Runde 1 (P1): ohne dauerhafte Speicherung kein ok:true
test('#59 Sheet-Ausfall ueber der Grenze: Fehler statt ok:true, Antwort nicht zwischengespeichert', () => {
  const u = umgebung();
  for (let i = 0; i < 40; i += 1) assert.equal(u.senden().ok, true);
  u.stoerung.sheet = true;
  const r = u.senden({ id: 'wiederholung-0042' });
  assert.equal(r.ok, false, 'weder Protokoll noch Einzelmail - der Widerruf waere verloren');
  assert.equal(r.fehler, 'server');
  assert.match(r.meldung, /erneut|kontakt@teppich-paradies\.net/);
  assert.equal(u.zeilen.length, 40);
  assert.equal(u.mails.filter(m => m.to !== u.KOPIE).length, 40, 'keine Kundenmail ueber der Grenze');
  assert.equal(u.mails.filter(m => /Stundengrenze erreicht/.test(m.subject)).length, 1, 'der Sammelhinweis geht trotzdem raus');
  u.stoerung.sheet = false;
  const wieder = u.senden({ id: 'wiederholung-0042' });
  assert.equal(wieder.ok, true, 'gleiche id nach Behebung: wird jetzt verarbeitet');
  assert.equal(u.zeilen.length, 41);
});

test('#59 Sheet-Ausfall innerhalb der Grenzen: Kopie an uns ist der Nachweis, ohne Kopie Fehler', () => {
  const u = umgebung();
  u.stoerung.sheet = true;
  const r = u.senden();
  assert.equal(r.ok, true);
  const kopie = u.an(u.KOPIE);
  assert.equal(kopie.length, 1);
  assert.match(kopie[0].body, /Bestellnummer: #T1/);
  assert.match(kopie[0].body, /NICHT im Protokoll/);
  assert.match(kopie[0].htmlBody, /NICHT im Protokoll/);

  const v = umgebung({ kontingent: 200 });
  v.stoerung.sheet = true;
  const f = v.senden();
  assert.equal(f.ok, false, 'kein Protokoll und keine Kopie (Reserve) - Fehler');
  assert.equal(f.fehler, 'server');
  assert.equal(v.mails.length, 0);
});

// U18#0: die interne Kopie darf im angezeigten HTML-Teil keine Kundenbestaetigung behaupten
test('U18#0 Kopie ohne Kundenmail: HTML-Teil sagt KEINE Bestaetigung, mit Grund und ACHTUNG', () => {
  const u = umgebung();
  u.senden({ website: 'http://spam.example.invalid' });
  const kopie = u.an(u.KOPIE)[0];
  assert.match(kopie.htmlBody, /Der Kunde hat KEINE Eingangsbestätigung erhalten\./);
  assert.doesNotMatch(kopie.htmlBody, /automatische Eingangsbestätigung erhalten/);
  assert.match(kopie.htmlBody, /<strong>ACHTUNG:<\/strong> Verdacht auf Bot \(Honigtopffeld gefüllt\)[^<]*Bitte prüfen und den Kunden ggf\. anders erreichen\./);
  assert.match(kopie.body, /Der Kunde hat KEINE Eingangsbestätigung erhalten\./);
  assert.doesNotMatch(kopie.body, /automatische Eingangsbestätigung erhalten/);
  assert.equal(kopie.body.match(/ACHTUNG: Verdacht auf Bot/g).length, 1, 'Hinweis im Textteil genau einmal');

  // Kundenmail scheitert: der Grund enthaelt die eingegebene Adresse und wird escaped
  const v = umgebung();
  v.stoerung.mailAn = 'a<b>@example.invalid';
  v.senden({ email: 'a<b>@example.invalid' });
  const k2 = v.an(v.KOPIE)[0];
  assert.match(k2.subject, /OHNE BESTÄTIGUNG AN KUNDEN/);
  assert.match(k2.htmlBody, /KEINE Eingangsbestätigung/);
  assert.match(k2.htmlBody, /an a&lt;b&gt;@example\.invalid konnte nicht verschickt werden/);
  assert.doesNotMatch(k2.htmlBody, /a<b>@/);

  // Normalfall unveraendert: Bestaetigung erwaehnt, kein ACHTUNG
  const w = umgebung();
  w.senden();
  const k3 = w.an(w.KOPIE)[0];
  assert.match(k3.htmlBody, /Der Kunde hat eine automatische Eingangsbestätigung erhalten\./);
  assert.match(k3.body, /Der Kunde hat eine automatische Eingangsbestätigung erhalten\./);
  assert.doesNotMatch(k3.htmlBody + k3.body, /ACHTUNG|KEINE/);
});

// U18#1: kommt zwischen appendRow und getLastRow eine andere Einsendung dazwischen,
// muss der Status trotzdem in der eigenen Zeile landen
test('U18#1 gleichzeitige Einsendung: Mailstatus in der eigenen Protokollzeile', () => {
  const u = umgebung();
  u.haken.nachAppend = () => {
    const fremd = () => u.zeilen.push([new Date(), 'W-FREMD', 'x', 'x', 'x', '', '', u.KOPIE, 'offen']);
    // Haelt die erste Ausfuehrung den Lock, kommt die andere erst nach der Freigabe dran
    if (u.sperre.gehalten) u.sperre.nachFreigabe.push(fremd); else fremd();
  };
  const r = u.senden();
  assert.equal(r.ok, true);
  assert.equal(u.zeilen.length, 2);
  assert.equal(u.zeilen[0][1], r.ref);
  assert.equal(u.zeilen[0][8], 'gesendet', 'eigene Zeile traegt den Status');
  assert.equal(u.zeilen[1][1], 'W-FREMD');
  assert.equal(u.zeilen[1][8], 'offen', 'fremde Zeile bleibt unberuehrt');
});

// U18#2: gleiche id, waehrend die erste Verarbeitung noch laeuft
test('U18#2 erneuter Klick waehrend der Verarbeitung: kein zweiter Widerruf, gleiche Antwort', () => {
  const u = umgebung();
  let zweite = null;
  u.haken.beimSenden = () => {
    // Die Kundenmail der ersten Anfrage laeuft noch, der Kunde klickt erneut
    u.haken.beimSchlafen = () => {
      // Waehrend die zweite wartet, wird die erste fertig und legt ihre Antwort ab
      u.haken.beimSchlafen = null;
      u.cache.set('id:doppelt-0001', JSON.stringify({ ok: true, ref: u.zeilen[0][1], datum: 'd', uhrzeit: 'u', mail: true }));
    };
    zweite = u.senden({ id: 'doppelt-0001', email: 'kunde1@example.invalid' });
  };
  const erste = u.senden({ id: 'doppelt-0001' });
  assert.equal(erste.ok, true);
  assert.equal(zweite.ok, true);
  assert.equal(zweite.ref, erste.ref, 'gleiche Vorgangsnummer');
  assert.equal(u.zeilen.length, 1, 'nur eine Protokollzeile');
  assert.equal(u.an('kunde1@example.invalid').length, 1, 'nur eine Eingangsbestaetigung');
  assert.equal(u.an(u.KOPIE).length, 1, 'nur eine Kopie');
  assert.ok(u.schlaf.n >= 1);
  assert.equal(JSON.parse(u.cache.get('id:doppelt-0001')).ref, erste.ref);
});

test('U18#2 Platzhalter: bleibt die erste haengen, verarbeitet die zweite nach der Wartezeit selbst', () => {
  const u = umgebung();
  u.cache.set('id:haengt-0001', 'laeuft');
  const r = u.senden({ id: 'haengt-0001' });
  assert.equal(r.ok, true);
  assert.equal(u.schlaf.n, 40);
  assert.equal(u.zeilen.length, 1);
  assert.equal(JSON.parse(u.cache.get('id:haengt-0001')).ref, r.ref);
});

test('U18#2 Platzhalter wird bei ok:false freigegeben, echte Wiederholung wartet nicht', () => {
  const u = umgebung();
  for (let i = 0; i < 3; i += 1) assert.equal(u.senden({ email: 'gleich@example.invalid' }).ok, true);
  const abgewiesen = u.senden({ email: 'gleich@example.invalid', id: 'adresse-0001' });
  assert.equal(abgewiesen.fehler, 'zu_viele');
  assert.equal(u.cache.has('id:adresse-0001'), false);

  const v = umgebung({ kontingent: 200 });
  v.stoerung.sheet = true;
  assert.equal(v.senden({ id: 'server-0001' }).fehler, 'server');
  assert.equal(v.cache.has('id:server-0001'), false);
  v.stoerung.sheet = false;
  assert.equal(v.senden({ id: 'server-0001' }).ok, true);
  assert.equal(v.schlaf.n, 0, 'kein Warten auf einen liegengebliebenen Platzhalter');
  assert.equal(v.zeilen.length, 1);
});
