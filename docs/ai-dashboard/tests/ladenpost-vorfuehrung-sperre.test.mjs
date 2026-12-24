// Vorfuehrsystem der Ladenpost, im selben Prozess: Netzsperre, Attrappe und Beispielvorgaenge.
// Die Sperre muss der erste Import sein - danach kann dieser Testprozess nichts mehr nach aussen schicken.
import { SPERRTEXT, sperreAktiv, sperrOrdner } from '../../../scripts/ladenpost-vorfuehrung-sperre.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import dns from 'node:dns';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import { Worker } from 'node:worker_threads';
import { ladeLieferantenNamen } from '../../../scripts/masstepich/lib.mjs';
import * as echtLib from '../../../operations/lib/ladenpost.mjs';
import * as echtSchreiben from '../../../operations/lib/ladenpost-schreiben.mjs';
import { baueVorfuehrung, BEISPIELKUNDEN, PERSONEN, REIN_LIB, REIN_SCHREIBEN } from '../../../scripts/ladenpost-vorfuehrung-daten.mjs';
import { startAbschnitte, tagPlus } from '../lib/ladenpost.mjs';

const gesperrt = e => e?.code === 'TP_VORFUEHRUNG_GESPERRT' && e.message.includes(SPERRTEXT);
const ruhe = async () => { for (let i = 0; i < 30; i += 1) await new Promise(r => { setImmediate(r); }); };

test('Netzsperre: keine Verbindung, keine Namensaufloesung, kein Prozessstart', async () => {
  assert.equal(sperreAktiv(), true);
  assert.throws(() => net.connect({ host: '192.0.2.1', port: 25 }), gesperrt);
  assert.throws(() => tls.connect({ host: '192.0.2.1', port: 465 }), gesperrt);
  assert.throws(() => http.get('http://192.0.2.1/'), gesperrt);
  await assert.rejects(() => fetch('https://example.com/'), gesperrt);
  assert.throws(() => dns.lookup('smtp.example.com', () => {}), gesperrt);
  assert.throws(() => spawn('claude', ['-p', 'x']), gesperrt);
  assert.throws(() => new ChildProcess().spawn({ file: '/bin/sh', args: ['sh'], stdio: 'pipe' }), gesperrt);
  assert.throws(() => new Worker('setTimeout(() => {}, 1)', { eval: true }), gesperrt);
  assert.throws(() => dgram.createSocket('udp4'), gesperrt);
  assert.throws(() => new dns.Resolver().resolve4('example.com', () => {}), gesperrt);
  await assert.rejects(() => new dns.promises.Resolver().resolve4('example.com'), gesperrt);
  // Bibliotheken, die sonst einen festen Pfad im echten Ordner lesen, landen im Wegwerfordner.
  assert.ok(process.env.TP_MASSTEPICH_KONFIG.startsWith(sperrOrdner()));
  assert.equal(ladeLieferantenNamen(), null);
  // Der private Ordner zeigt auf einen frischen Wegwerfordner, nie auf die echten Zugangsdaten.
  assert.equal(process.env.TP_PRIVAT_DIR, sperrOrdner());
  assert.ok(!process.env.TP_PRIVAT_DIR.includes('teppich-paradies-analyse'));
});

test('Netzsperre haelt auch den echten Mailversand auf (falls die Attrappe einmal fehlte)', async () => {
  const zugang = { host: 'smtp.example.com', port: 465, benutzer: 'laden@example.com', passwort: 'test-passwort' };
  await assert.rejects(() => echtSchreiben.sendeLadenmail(zugang, { an: ['kunde@example.com'], betreff: 'Test', text: 'Test' }), gesperrt);
  await assert.rejects(() => echtLib.mailLesen(zugang, { id: echtLib.idBauen('INBOX', 1, 1) }), gesperrt);
});

test('Attrappe: jede Postfach- und Versandfunktion der Ladenpost ist ersetzt, nur reine Hilfen sind echt', async () => {
  const quelle = fs.readFileSync(new URL('../../../scripts/ladenpost-api.mjs', import.meta.url), 'utf8');
  const genutzt = (re) => [...new Set([...quelle.matchAll(re)].map(m => m[1]))];
  const dir = fs.mkdtempSync(path.join(process.env.TP_PRIVAT_DIR, 'lauf-'));
  const s = await baueVorfuehrung({ dir, kollegeMs: 10 });
  try {
    assert.ok(genutzt(/(?<![-\w/.])lib\.(\w+)\(/g).length >= 8 && genutzt(/(?<![-\w/.])schreiben\.(\w+)\(/g).length >= 4, 'Aufrufe in ladenpost-api.mjs nicht gefunden');
    for (const name of genutzt(/(?<![-\w/.])lib\.(\w+)\(/g)) {
      assert.ok(name in s.lib, `lib.${name} fehlt in der Attrappe`);
      if (s.lib[name] === echtLib[name]) assert.ok(REIN_LIB.includes(name), `lib.${name} ist die echte Funktion`);
    }
    for (const name of genutzt(/(?<![-\w/.])schreiben\.(\w+)\(/g)) {
      assert.ok(name in s.schreiben, `schreiben.${name} fehlt in der Attrappe`);
      if (s.schreiben[name] === echtSchreiben[name]) assert.ok(REIN_SCHREIBEN.includes(name), `schreiben.${name} ist die echte Funktion`);
    }
    for (const n of ['sendeLadenmail', 'verschiebe', 'markiereGelesen']) assert.notEqual(s.schreiben[n], echtSchreiben[n]);
    for (const n of ['ordnerListe', 'mailListe', 'juengsteMails', 'mailLesen', 'anhaengeLesen', 'anhangLesen', 'mailsMit']) assert.notEqual(s.lib[n], echtLib[n]);
  } finally { s.leben(); }
});

test('Beispielvorgaenge: rund 30, jede Lage kommt vor, alles erfunden', async () => {
  const dir = fs.mkdtempSync(path.join(process.env.TP_PRIVAT_DIR, 'lauf-'));
  const s = await baueVorfuehrung({ dir, kollegeMs: 10 });
  try {
    const r = await s.post.vorgaenge();
    const v = r.vorgaenge;
    assert.ok(v.length >= 28 && v.length <= 36, `${v.length} Vorgaenge`);
    assert.deepEqual(r.personen, [...PERSONEN]);
    const von = k => v.find(x => x.adresse === BEISPIELKUNDEN[k].adresse);
    assert.equal(von('frieda').stand.art, 'neu', 'neue Anfrage');
    assert.equal(von('lotte').stand.art, 'wir', 'ich uebernehme');
    assert.equal(von('karl').uebergabe?.an, 'Anna', 'uebergeben an Kollegin');
    assert.equal(von('vera').uebergabe?.an, 'Clara');
    assert.equal(von('sigrid').ohneVertretung?.wer, 'Dora', 'Vertretung bei Abwesenheit');
    assert.equal(von('theo').ohneVertretung?.wer, 'Dora');
    assert.equal(von('paula').letzte.anruf?.art, 'angerufen', 'Telefonvermerk');
    assert.equal(von('willi').letzte.anruf?.art, 'nicht-erreicht');
    assert.ok(von('lina').stand.nachfassenAm === tagPlus(new Date(), 1) && von('lina').letzte.anruf?.art === 'rueckruf', 'Rueckruf mit Tag');
    assert.ok(von('rudi').stand.wiedermelden && !von('rudi').stand.faellig, 'wieder melden am Tag');
    assert.ok(von('hanna').stand.faellig, 'Wiedervorlage heute faellig');
    assert.ok(von('egon').stand.faellig && von('egon').stand.art === 'kunde', 'Nachfassen faellig');
    assert.ok(von('ida').stand.art === 'wir' && von('ida').stand.grund, 'Kunde wartet auf uns');
    assert.equal(von('nora').stand.art, 'kunde', 'wir warten auf den Kunden');
    assert.equal(von('oskar').stand.art, 'kunde');
    assert.equal(von('ulla').stand.art, 'lieferant');
    assert.equal(von('zora').stand.art, 'erledigt');
    assert.equal(von('fritz').stand.art, 'erledigt');
    const erna = (await s.post.kunde({ id: von('erna').id })).vorgang;
    assert.ok(von('erna').stand.grund && erna.eintraege.some(e => e.art === 'erledigt'), 'erledigt und durch neue Mail wieder offen');
    assert.equal(von('hilde').unklar?.[0]?.wer, 'Anna', 'unklarer Versand');
    assert.equal(von('jakob').letzte.antwort?.haupt, true, 'kontakt@ hat geantwortet (nur Zeitpunkt)');
    assert.ok(von('moritz').schreibt?.some(x => x.wer === 'Ben'), 'Ben schreibt gerade');
    assert.ok(v.some(x => /^mailer-daemon@/.test(x.adresse)), 'Unzustellbar-Meldung bleibt sichtbar');
    assert.ok(!v.some(x => x.adresse.endsWith('lieferant-a.example')), 'Lieferanten-Mail nicht in der Arbeitsliste');
    const ab = startAbschnitte(v, { jetzt: new Date() });
    for (const teil of ['ohneVertretung', 'wartet', 'faellig']) assert.ok((ab[teil] || []).length, `Abschnitt ${teil} leer`);
    // PDF im Anhang, mit Vorschau als echtes PDF
    const greta = await s.post.mail({ id: von('greta').id });
    const pdf = greta.dateien.find(d => d.typ === 'application/pdf');
    const datei = await s.post.anhang({ id: greta.id, teil: pdf.teil });
    assert.equal(datei.inhalt.subarray(0, 5).toString(), '%PDF-');
    // Nur erfundene Adressen: reservierte Beispiel-Domains und .invalid
    for (const m of s.mails.values()) assert.match(m.adresse, /@(?:[a-z0-9-]+\.)*(?:example\.com|example\.net|[a-z0-9-]+\.example|vorfuehrung\.invalid)$/);
  } finally { s.leben(); }
});

test('Senden landet nur in der Attrappe; Rueckfrage vor Doppelantwort, wenn Ben schneller war', async () => {
  const dir = fs.mkdtempSync(path.join(process.env.TP_PRIVAT_DIR, 'lauf-'));
  const s = await baueVorfuehrung({ dir, kollegeMs: 5 });
  try {
    const { vorgaenge } = await s.post.vorgaenge();
    const frieda = vorgaenge.find(x => x.adresse === BEISPIELKUNDEN.frieda.adresse);
    const vorher = s.zugestellt.length;
    const m = await s.post.mail({ id: frieda.id });
    const k = await s.post.kunde({ id: frieda.id });
    const r = await s.post.senden({ sendeId: crypto.randomUUID(), art: 'antwort', id: frieda.id, an: m.antwortAn.join(', '), kopie: '', betreff: `AW: ${m.betreff}`, text: 'Guten Tag, gerne beraten wir Sie.', wer: 'Anna', gesehen: m.gesehen, klick: k.vorgang.klick, seit: new Date().toISOString(), dateien: [] });
    assert.equal(r.gesendet, true);
    assert.equal(s.zugestellt.length, vorher + 1);
    assert.ok([...s.mails.values()].some(x => x.ordner === 'Gesendet' && x.adresse === BEISPIELKUNDEN.frieda.adresse));

    // Gustav: Anna faengt an zu schreiben, Ben antwortet kurz darauf, Annas Senden fragt nach.
    const gustav = vorgaenge.find(x => x.adresse === BEISPIELKUNDEN.gustav.adresse);
    const gm = await s.post.mail({ id: gustav.id });
    const gk = await s.post.kunde({ id: gustav.id });
    const seit = new Date(Date.now() - 1000).toISOString();
    await s.post.schreibt({ id: gustav.id, an: gm.antwortAn.join(', '), wer: 'Anna' });
    await new Promise(r2 => { setTimeout(r2, 60); });
    await ruhe();
    assert.ok([...s.mails.values()].some(x => x.ordner === 'Gesendet' && x.adresse === BEISPIELKUNDEN.gustav.adresse), 'Ben hat geantwortet');
    await assert.rejects(() => s.post.senden({ sendeId: crypto.randomUUID(), art: 'antwort', id: gustav.id, an: gm.antwortAn.join(', '), kopie: '', betreff: `AW: ${gm.betreff}`, text: 'Ja, Samstag geht.', wer: 'Anna', gesehen: gm.gesehen, klick: gk.vorgang.klick, seit, dateien: [] }), e => e.status === 409 && /Ben/.test(e.message));
  } finally { s.leben(); }
});
