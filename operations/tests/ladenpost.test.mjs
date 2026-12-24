// Ladenpost: Laden-Postfach nur lesend, ohne Netz (gefaelschter Mailserver), nur erfundene Kunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { angemeldet, anhangLesen, durchsuchbar, gegenueber, idBauen, person, kundenVerlauf, ladenpostFehlerText, mailLesen, mailListe, mailsMit, nurLesend, ordnerArt, ordnerListe, ordnerName, ImapFehler } from '../lib/ladenpost.mjs';

const ZUGANG = { host: 'imap.example.invalid', port: 993, benutzer: 'laden@example.invalid', passwort: 'test-passwort' };
const istEigen = a => a.endsWith('@example.invalid');

const BOESE = '"Rechnung UID 99 FLAGS (\\\\Seen).pdf"';
const ORDNER = {
  INBOX: { 1: { am: '10-Nov-2026 09:00:00 +0100', kopf: 'From: Kunde A <kunde.a@example.com>\r\nTo: laden@example.invalid\r\nSubject: Frage zum Teppich\r\n', flaggen: '' } },
  'Gesendete Objekte': { 4: { am: '11-Nov-2026 09:00:00 +0100', kopf: 'From: Laden <laden@example.invalid>\r\nTo: kunde.a@example.com\r\nSubject: AW: Frage zum Teppich\r\n', flaggen: '\\Seen' } },
  // UID 3 ist aelter als UID 2: von Hand einsortiert.
  '03 Auftr&AOQ-ge': {
    2: { am: '12-Nov-2026 09:00:00 +0100', kopf: 'From: b@example.org\r\nTo: laden@example.invalid\r\nSubject: neu\r\n', flaggen: '\\Seen \\Answered', anhang: true },
    3: { am: '01-Nov-2026 09:00:00 +0100', kopf: 'From: b@example.org\r\nTo: laden@example.invalid\r\nSubject: alt\r\n', flaggen: '\\Seen' },
  },
  Formular: { 6: { am: '10-Nov-2026 10:00:00 +0100', kopf: 'From: "Laden (Shopify)" <mailer@shopify.com>\r\nTo: laden@example.invalid\r\nReply-To: c@example.org\r\nSubject: Neue Kundennachricht\r\n', flaggen: '' } },
  Papierkorb: { 9: { am: '13-Nov-2026 09:00:00 +0100', kopf: 'From: kunde.a@example.com\r\nTo: laden@example.invalid\r\nSubject: weg\r\n', flaggen: '' } },
};
const TEXT = '("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" 20 1 NIL NIL NIL NIL)';
const PDF = `("APPLICATION" "PDF" ("NAME" ${BOESE}) NIL NIL "BASE64" 12 NIL ("ATTACHMENT" ("FILENAME" ${BOESE})) NIL NIL)`;

function server({ readOnly = true, haengt = false } = {}) {
  const befehle = [];
  const verbinden = () => {
    const sock = new EventEmitter();
    let box = null;
    let wartet = null;
    const senden = t => setImmediate(() => sock.emit('data', Buffer.from(t)));
    sock.write = (roh) => {
      if (wartet) {
        if (String(roh) === '\r\n') return true;
        const w = wartet; wartet = null;
        senden(`* SEARCH ${Object.keys(ORDNER[box]).filter(u => ORDNER[box][u].kopf.includes(String(roh))).join(' ')}\r\n${w} OK\r\n`);
        return true;
      }
      const [marke, ...rest] = String(roh).trim().split(' ');
      const cmd = rest.join(' ');
      befehle.push(cmd);
      if (cmd.startsWith('LOGIN')) senden(`${marke} OK\r\n`);
      else if (cmd.startsWith('LIST')) senden(`${Object.keys(ORDNER).map(n => `* LIST (\\HasNoChildren) "/" "${n}"\r\n`).join('')}${marke} OK\r\n`);
      else if (cmd.startsWith('STATUS')) senden(`* STATUS "x" (MESSAGES 5 UNSEEN 2)\r\n${marke} OK\r\n`);
      else if (cmd.startsWith('EXAMINE')) { box = /"(.*)"/.exec(cmd)[1]; senden(`* OK [UIDVALIDITY 77] gut\r\n${marke} OK ${readOnly ? '[READ-ONLY]' : '[READ-WRITE]'} offen\r\n`); }
      else if (/^UID SEARCH CHARSET/.test(cmd)) { wartet = marke; senden('+ weiter\r\n'); }
      else if (haengt && cmd.startsWith('UID SEARCH')) { /* antwortet nie */ }
      else if (cmd.startsWith('UID SEARCH')) {
        const adr = /FROM "([^"]+)"/.exec(cmd)?.[1];
        senden(`* SEARCH ${Object.keys(ORDNER[box]).filter(u => !adr || ORDNER[box][u].kopf.includes(adr)).join(' ')}\r\n${marke} OK\r\n`);
      } else if (cmd.startsWith('UID FETCH')) {
        const uids = cmd.split(' ')[2].split(',').filter(u => ORDNER[box][u]);
        const teil = u => {
          const m = ORDNER[box][u];
          if (cmd.includes('BODYSTRUCTURE')) return `(UID ${u} BODYSTRUCTURE ${m.anhang ? `(${TEXT}${PDF} "MIXED" NIL NIL NIL NIL)` : TEXT})`;
          if (cmd.includes('HEADER')) return `(BODY[HEADER.FIELDS (FROM)] {${Buffer.byteLength(m.kopf)}}\r\n${m.kopf} INTERNALDATE "${m.am}" FLAGS (${m.flaggen}) UID ${u})`;
          if (cmd.includes('INTERNALDATE')) return `(UID ${u} INTERNALDATE "${m.am}")`;
          const inhalt = cmd.includes('[2]') ? Buffer.from('%PDF-1').toString('base64') : 'Grüße aus dem Test';
          return `(UID ${u} BODY[1] {${Buffer.byteLength(inhalt)}}\r\n${inhalt})`;
        };
        senden(`${uids.map((u, i) => `* ${i + 1} FETCH ${teil(u)}\r\n`).join('')}${marke} OK\r\n`);
      } else if (cmd.startsWith('LOGOUT')) senden(`* BYE\r\n${marke} OK\r\n`);
      else senden(`${marke} BAD\r\n`);
      return true;
    };
    sock.destroy = () => {}; sock.end = () => {};
    senden('* OK bereit\r\n');
    return sock;
  };
  return { befehle, verbinden };
}

test('nur lesende Befehle kommen durch', () => {
  for (const b of ['UID STORE 1 +FLAGS (\\Seen)', 'UID MOVE 1 "x"', 'EXPUNGE', 'SELECT "INBOX"', 'APPEND "x"', 'UID FETCH 1 (BODY[1])', 'EXAMINE "a" "b"', 'UID SEARCH SINCE 1-Nov-2026 OR OR OR FROM "a" TO "a" CC "a" HEADER REPLY-TO "a" DELETED']) assert.equal(nurLesend(b), false, b);
  for (const b of ['EXAMINE "03 Auftr&AOQ-ge"', 'UID FETCH 1,2 (UID INTERNALDATE)', 'UID FETCH 1 (BODY.PEEK[1.2]<0.400000>)', 'UID SEARCH SINCE 1-Nov-2026 OR OR OR FROM "a@example.com" TO "a@example.com" CC "a@example.com" HEADER REPLY-TO "a@example.com"']) assert.equal(nurLesend(b), true, b);
});

test('Ordner: Umlaute lesbar, Posteingang zuerst, Sonderordner hinten', async () => {
  assert.equal(ordnerName('03 Auftr&AOQ-ge'), '03 Aufträge');
  assert.equal(ordnerArt('Ablage', ['\\Sent']), 'gesendet');
  const o = await ordnerListe(ZUGANG, server());
  assert.deepEqual(o.map(x => x.name), ['Posteingang', '03 Aufträge', 'Formular', 'Gesendete Objekte', 'Papierkorb']);
  assert.equal(o[0].ungelesen, 2);
});

test('Liste: nach Eingang sortiert, nicht nach UID; Dateiname kann Flaggen und UID nicht vortaeuschen', async () => {
  const s = server();
  const [, auftraege] = await ordnerListe(ZUGANG, s);
  const l = await mailListe(ZUGANG, { ordner: auftraege.schluessel }, s);
  assert.deepEqual(l.mails.map(m => m.betreff), ['neu', 'alt']);
  assert.ok(l.mails.every(m => m.gelesen));
  assert.deepEqual([l.gesamt, l.weiter, l.mails[0].beantwortet, l.mails[0].anhaenge, l.mails[1].anhaenge], [2, null, true, 1, 0]);
  assert.ok(s.befehle.every(b => b === 'LOGOUT' || nurLesend(b)));
});

test('Suche ueber alle Ordner laesst den Papierkorb aus', async () => {
  const l = await mailListe(ZUGANG, { q: 'kunde.a' }, server());
  assert.deepEqual(l.mails.map(m => m.betreff), ['AW: Frage zum Teppich', 'Frage zum Teppich']);
});

test('Mail und Anhang lesen; veraltete oder fremde Kennung gibt einen klaren Satz', async () => {
  const s = server();
  const id = idBauen('03 Auftr&AOQ-ge', 77, 2);
  const m = await mailLesen(ZUGANG, { id }, { istEigen, ...s });
  assert.equal(m.text, 'Grüße aus dem Test');
  assert.equal(m.gegenueber.adresse, 'b@example.org');
  const a = await anhangLesen(ZUGANG, { id, teil: m.dateien[0].teil }, s);
  assert.equal(a.inhalt.toString(), '%PDF-1');
  await assert.rejects(anhangLesen(ZUGANG, { id, teil: '1' }, s), /Diesen Anhang gibt es nicht/, 'der Mailtext ist kein Anhang');
  await assert.rejects(mailLesen(ZUGANG, { id: idBauen('INBOX', 5, 1) }, s), /liegt nicht mehr hier/);
  await assert.rejects(mailLesen(ZUGANG, { id: idBauen('Fremd', 77, 1) }, s), /Ordner gibt es nicht mehr/);
  await assert.rejects(mailLesen(ZUGANG, { id: '../x' }, s), /Diese Mail gibt es nicht/);
});

test('oeffnet der Server nicht schreibgeschuetzt, wird abgebrochen', async () => {
  const s = server({ readOnly: false });
  await assert.rejects(mailListe(ZUGANG, {}, s), /schreibgeschützt/);
  assert.ok(!s.befehle.some(b => b.startsWith('UID')));
});

test('Mails mit einem Kunden: beide Richtungen, ohne Papierkorb; Sonderzeichen fragen gar nicht erst', async () => {
  const s = server();
  const l = await mailsMit(ZUGANG, 'kunde.a@example.com', { jetzt: new Date('2026-11-14T10:00:00Z'), ...s });
  assert.deepEqual(l.map(m => [m.betreff, m.vonUns]), [['AW: Frage zum Teppich', true], ['Frage zum Teppich', false]]);
  const leer = server();
  assert.deepEqual(await mailsMit(ZUGANG, 'a" DELETED "@example.com', leer), []);
  assert.equal(leer.befehle.length, 0);
});

test('Gegenueber: Antwortadresse bei Formular-Mails, Empfaenger bei eigenen Mails', () => {
  assert.equal(gegenueber({ von: 'Shop <shop@example.invalid>', antwortAn: 'Kunde <K@Example.com>', an: 'laden@example.invalid', kopie: '' }, istEigen).adresse, 'k@example.com');
  assert.equal(gegenueber({ von: 'laden@example.invalid', antwortAn: '', an: 'laden@example.invalid, x@example.com', kopie: '' }, istEigen).adresse, 'x@example.com');
  assert.equal(gegenueber({ von: 'laden@example.invalid', antwortAn: '', an: '', kopie: '' }, istEigen), null);
});

test('Kontaktformular: in der Liste steht der Kunde, nicht der Shop', async () => {
  const s = server();
  const o = (await ordnerListe(ZUGANG, s)).find(x => x.name === 'Formular');
  assert.equal((await mailListe(ZUGANG, { ordner: o.schluessel }, s)).mails[0].name, 'c@example.org');
});

test('Name ohne Anfuehrungszeichen', () => {
  assert.deepEqual(person('"Laden (Shop)" <A@Example.com>'), { name: 'Laden (Shop)', adresse: 'a@example.com' });
  assert.deepEqual(person('a@example.com'), { name: '', adresse: 'a@example.com' });
});

test('Verlauf: neueste zuerst; Fehlertext nennt nie den Serverwortlaut', () => {
  const v = kundenVerlauf({ mails: [{ id: 'a', am: '2026-11-02T10:00:00Z', betreff: 'Frage', vonUns: false }], bestellungen: [{ name: '#1000', schritte: [{ label: 'Kunde hat bestellt', am: '2026-11-01T10:00:00Z' }] }], hauptAntworten: ['2026-11-03T10:00:00Z'] });
  assert.deepEqual(v.map(x => x.art), ['haupt', 'ein', 'schritt']);
  assert.ok(!('id' in v[0]), 'aus dem Hauptpostfach nur der Zeitpunkt');
  assert.deepEqual(Object.keys(v[0]).sort(), ['am', 'art', 'text'], 'auch kein gelesen, kein Betreff, kein Empfaenger');
  // Kundenmails des Laden-Postfachs tragen, ob sie schon geoeffnet wurden; unsere eigenen und unbekannte nicht.
  const g = kundenVerlauf({ mails: [{ id: 'a', am: '2026-11-02T10:00:00Z', betreff: 'Frage', vonUns: false, gelesen: false }, { id: 'b', am: '2026-11-03T10:00:00Z', betreff: 'AW', vonUns: true, gelesen: true }, { id: 'c', am: '2026-11-01T10:00:00Z', betreff: 'Formular', vonUns: false }] });
  assert.deepEqual(g.map(x => [x.id, x.gelesen]), [['b', undefined], ['a', false], ['c', undefined]]);
  assert.doesNotMatch(ladenpostFehlerText(new ImapFehler('IMAP LOGIN: NO geheim')), /geheim/);
});

test('Suche mit Frist: nach Ablauf sind alle Verbindungen getrennt, keine wartende verbindet noch, der Platz ist frei', async () => {
  const h = server({ haengt: true });
  const start = Date.now();
  const anmeldungen = () => h.befehle.filter(b => b.startsWith('LOGIN')).length;
  // Zwei haengende Suchen zugleich: mehr Verbindungen, als Plaetze da sind (fuenf), einige warten in der Schlange.
  const zwei = [mailsMit(ZUGANG, 'kunde.a@example.com', { fristMs: 150, ...h }), mailsMit(ZUGANG, 'b@example.org', { fristMs: 150, ...h })];
  const frist = Date.now() + 150;
  for (const r of await Promise.allSettled(zwei)) assert.equal(r.status, 'rejected');
  assert.ok(Date.now() - start < 2_000, `nach der Frist beendet, nicht erst nach dem Zeitlimit (${Date.now() - start} ms)`);
  // Gezaehlt wird erst, wenn beide Fristen sicher vorbei sind: vorher darf eine Anmeldung noch unterwegs sein.
  await new Promise(r => { setTimeout(r, Math.max(0, frist + 50 - Date.now())); });
  const danach = anmeldungen();
  // Zwei Ordnerabfragen und fuenf Plaetze: keine wartende Abfrage meldet sich an, auch nicht kurz vor ihrer Frist.
  assert.equal(danach, 7, 'nur die fuenf Plaetze und die zwei Ordnerabfragen haben sich angemeldet');
  await new Promise(r => { setTimeout(r, 100); });
  assert.equal(anmeldungen(), danach, 'nach der Frist meldet sich keine wartende Abfrage mehr an');
  // Alle fuenf Plaetze sind wieder frei: fuenf Abfragen gleichzeitig laufen sofort.
  const t = Date.now();
  const o = await Promise.all(Array.from({ length: 5 }, () => ordnerListe(ZUGANG, server())));
  assert.equal(o.length, 5);
  assert.ok(Date.now() - t < 1_000);
});

test('Restfrist 30 ms: keine Verbindung mehr, mit genug Restfrist eine (fest, ohne Last; Pruefung PR 3549)', async () => {
  const h = server();
  let verbindungen = 0;
  const verbinden = (...a) => { verbindungen += 1; return h.verbinden(...a); };
  await assert.rejects(angemeldet(ZUGANG, 5_000, nurLesend, async () => 'fertig', { verbinden, bis: Date.now() + 30 }), /Frist abgelaufen/);
  assert.equal(verbindungen, 0, 'unter der Mindest-Restfrist wird nicht mehr verbunden');
  assert.equal(h.befehle.filter(b => b.startsWith('LOGIN')).length, 0);
  // Gegenprobe: mit zwei Sekunden Restfrist meldet sie sich an und arbeitet.
  assert.equal(await angemeldet(ZUGANG, 5_000, nurLesend, async () => 'fertig', { verbinden, bis: Date.now() + 2_000 }), 'fertig');
  assert.equal(verbindungen, 1);
});

test('Adressen mit Sonderzeichen gehen nicht in die Suche; durchsuchbar sagt es vorher', () => {
  assert.equal(durchsuchbar('kunde.a@example.com'), true);
  assert.equal(durchsuchbar('a" DELETED "@example.com'), false);
  assert.equal(durchsuchbar("o'neil@example.com"), false);
});
