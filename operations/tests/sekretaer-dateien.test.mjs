import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { endung, speichereEingang, ablegen, indexPfad } from '../lib/sekretaer-dateien.mjs';
import { auszugAbholen } from '../lib/auszug-telegram.mjs';
import { offeneFragen } from '../lib/sekretaer-fragen.mjs';
import { frageLesbar } from '../lib/routine-wache.mjs';
import { main as antwortMain } from '../scripts/sekretaer-antwort.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dateien-'));

test('endung: Foto, PDF, Bild; sonst null', () => {
  assert.equal(endung({ foto: true }), 'jpg');
  assert.equal(endung({ dateiname: 'Rechnung.PDF' }), 'pdf');
  assert.equal(endung({ dateiname: 'x', mime: 'image/png' }), 'png');
  assert.equal(endung({ dateiname: 'a.docx', mime: 'application/msword' }), null);
});

test('ablegen: kopiert ins Archiv, traegt ein, zweimal = kein Duplikat, fremde Pfade abgelehnt', () => {
  const privat = temp();
  const rel = speichereEingang(privat, { bytes: Buffer.from('bild'), ext: 'jpg', nachricht: 55 });
  assert.equal(rel, 'sekretaer/dateien/55.jpg');
  const jetzt = new Date('2026-12-07T10:00:00Z');
  const r = ablegen(privat, { datei: rel, art: 'rechnung', bezug: '#1268 Testhandel', notiz: 'Rechnung', jetzt });
  assert.equal(r.ziel, 'belege-archiv/sekretaer/2026-12/2026-12-07_rechnung_1268-Testhandel_55.jpg');
  assert.equal(fs.readFileSync(path.join(privat, r.ziel), 'utf8'), 'bild');
  assert.equal(ablegen(privat, { datei: rel, art: 'rechnung', jetzt }).neu, false);
  assert.equal(JSON.parse(fs.readFileSync(indexPfad(privat), 'utf8')).length, 1);
  assert.ok(fs.existsSync(path.join(privat, rel)), 'Eingang bleibt');
  assert.throws(() => ablegen(privat, { datei: '../zahlungen/konfiguration.json', art: 'rechnung' }), /nur Eingang/);
  assert.throws(() => ablegen(privat, { datei: rel, art: 'quatsch' }), /--art/);
});

test('Wache: Eingangsdateien und Verzeichnis lesbar, sonst nichts Neues', () => {
  const privat = '/p';
  assert.equal(frageLesbar('/p/sekretaer/dateien/55.jpg', privat), true);
  assert.equal(frageLesbar('/p/belege-archiv/sekretaer/index.json', privat), true);
  assert.equal(frageLesbar('/p/sekretaer/dateien/../telegram.json', privat), false);
  assert.equal(frageLesbar('/p/belege-archiv/2026/x.pdf', privat), false);
});

test('Abholer: Foto wird abgelegt, als Frage eingereiht und quittiert', async () => {
  const privat = temp();
  const gesendet = [];
  const holen = async url => {
    if (url.includes('/file/')) return { ok: true, arrayBuffer: async () => new TextEncoder().encode('jpeg').buffer };
    const methode = url.split('/').pop();
    const result = methode === 'getUpdates'
      ? [{ update_id: 1, message: { message_id: 77, chat: { id: 42 }, caption: 'Rechnung Testhandel', photo: [{ file_id: 'klein', file_size: 10 }, { file_id: 'gross', file_size: 4 }] } }]
      : methode === 'getFile' ? { file_path: 'p.jpg', file_size: 4 } : true;
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
  };
  const r = await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' }, lernTakt: async () => ({}), bestell: null });
  assert.equal(r.dateien, 1);
  assert.match(gesendet[0], /^Angekommen/);
  const [f] = offeneFragen(privat);
  assert.equal(f.datei, 'sekretaer/dateien/77.jpg');
  assert.match(f.text, /Rechnung Testhandel/);
  assert.equal(fs.readFileSync(path.join(privat, f.datei), 'utf8'), 'jpeg');

  const aus = [];
  const code = await antwortMain(['ablegen', '--id', f.id, '--art', 'rechnung', '--bezug', '#1268'], { privat, aus: t => aus.push(t), fehler: t => aus.push(t), jetzt: () => new Date('2026-12-07T10:00:00Z') });
  assert.equal(code, 0, aus.join('\n'));
  assert.match(aus[0], /2026-12-07_rechnung_1268_77\.jpg/);
});

test('Abholer: Word-Datei abgelehnt, CSV bleibt Kontoauszug-Weg', async () => {
  const privat = temp();
  const gesendet = [];
  const holen = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: [{ update_id: 2, message: { message_id: 78, chat: { id: 42 }, document: { file_id: 'd', file_name: 'a.docx', mime_type: 'application/msword', file_size: 9 } } }] }) });
  await auszugAbholen({ privat, iban: 'DE00', holen, senden: async x => gesendet.push(x.text), telegram: { ok: true, token: 't', chatId: '42' }, lernTakt: async () => ({}), bestell: null });
  assert.match(gesendet[0], /Dateiart/);
  assert.equal(offeneFragen(privat).length, 0);
});
