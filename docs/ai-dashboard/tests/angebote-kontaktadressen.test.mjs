// Kontaktadressen aus Lexware fuer den Angebote-Abgleich (24.12.2026): holen mit Zwischenspeicher, "nicht pruefbar"
// statt "keine Rueckmeldung", kontakt@ nur mit eigenem Schalter. Nur erfundene Angebote, Kunden und Mails.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApi } from '../../../scripts/dashboard-api.mjs';
import * as lexware from '../../../operations/lib/lexware-angebote.mjs';
import * as nachfassen from '../lib/angebote-nachfassen.mjs';

const JETZT = new Date('2026-12-23T12:00:00');
const iso = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString();
const chef = { name: 'Chef', rolle: 'inhaber' }, ben = { name: 'Ben', rolle: 'mitarbeiter' };
const SKRIPT = fileURLToPath(new URL('../../../operations/scripts/lexware-angebote-ablegen.mjs', import.meta.url));

/** Frischer Privatordner mit einem Angebot je Kontakt; Kontakte kommen wie in der Routine ueber das Skript hinein. */
function ablage(kontakte, ids = ['k1']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-angebote-kontakte-'));
  fs.mkdirSync(path.join(dir, 'lexware-angebote'));
  fs.writeFileSync(path.join(dir, 'lexware-angebote', 'offen.json'), JSON.stringify({ stand: iso(0),
    angebote: ids.map((k, i) => ({ id: `y${i + 1}`, nummer: `AG980${i + 1}`, datum: iso(30).slice(0, 10), kunde: `Testkunde ${i + 1}`, kontaktId: k, betrag: 900 })) }));
  if (kontakte) {
    const r = spawnSync(process.execPath, [SKRIPT, '--kontakte'], { input: JSON.stringify(kontakte), env: { ...process.env, TP_PRIVAT_DIR: dir }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  return dir;
}
const kontakt = (id, ...mails) => ({ contact: { id, emailAddresses: { business: mails } } });
const deps = (eingang = [], extra = {}) => ({ ladenZugang: { host: 'imap.example' }, kalenderIcs: [], lieferantenDomains: [],
  eingangLadenFn: async () => eingang, gesendetLadenFn: async () => [], kontaktMailsFn: async () => ({ eingang: [], ausgang: [] }), ...extra });
const mail = (von, n) => ({ von, betreff: 'Rueckfrage zum Boden', am: Date.parse(iso(n)), postfach: 'verkauf@' });
async function ansicht(dir, d, wer = chef) {
  const api = createApi({ privatDirPath: dir, now: () => JETZT });
  await api.lexwareAngeboteAbgleich({ deps: d });
  return api.lexwareAngebote(wer);
}
const satz = (v, d) => nachfassen.rueckmeldungText(v, { geprueft: Boolean(d.abgleich.mailAm), kontakt: d.abgleich.kontakt });

test('Antwort von der Kontaktadresse ohne Angebotsnummer zaehlt; beide Adressen eines Kontakts gelten', async () => {
  for (const von of ['anna@paar.example', 'bernd@anders.example']) {
    const d = await ansicht(ablage([kontakt('k1', 'anna@paar.example', 'Bernd@Anders.example')]), deps([mail(von, 2)]));
    assert.equal(d.vorgaenge[0].kundeAm, iso(2), von);
    assert.equal(d.vorgaenge[0].stufe, 'wartet_auf_uns');
    assert.equal(d.vorgaenge[0].nichtPruefbar, null);
  }
});

test('Ohne Adresse "nicht pruefbar" mit Grund, nie "keine Rueckmeldung"', async () => {
  const faelle = [
    ['abruf_fehler', [{ id: 'k1', fehler: 'Fehler 500' }]], ['keine_adresse', [kontakt('k1')]],
    ['keine_adresse', [kontakt('k1', 'laden@teppich-paradies.net')]], ['nicht_geholt', null],
  ];
  for (const [grund, kontakte] of faelle) {
    for (const wer of [chef, ben]) {
      const d = await ansicht(ablage(kontakte), deps(), wer);
      const [v] = d.vorgaenge;
      assert.equal(v.nichtPruefbar, grund);
      assert.equal(d.abgleich.ohneAdresse, 1);
      assert.match(satz(v, d), /^Nicht prüfbar, ob der Kunde geantwortet hat: /);
      assert.doesNotMatch(satz(v, d), /keine Rückmeldung/);
    }
  }
  const mitWir = nachfassen.rueckmeldungText({ datum: '2026-11-01', alterTage: 52, wirAm: iso(7), nichtPruefbar: 'keine_adresse' }, { geprueft: true });
  assert.match(mitWir, /Zuletzt von uns geschrieben am 16\.12\.$/);
});

test('Eine erkannte Kundenmail bleibt "wartet auf uns", auch wenn Lexware keine Adresse kennt', async () => {
  const d = await ansicht(ablage([kontakt('k1')]), deps([{ ...mail('neu@privat.example', 2), betreff: 'Re: Angebot AG9801' }]));
  assert.equal(d.vorgaenge[0].stufe, 'wartet_auf_uns');
  assert.equal(d.vorgaenge[0].nichtPruefbar, 'keine_adresse');
});

test('Zwischenspeicher: Bekanntes nicht erneut holen; Fehler naechstes Mal, ohne Adresse nach 7, sonst nach 60 Tagen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-kontakte-cache-'));
  const datei = path.join(dir, 'kontakte.json');
  const daten = { angebote: ['k1', 'k2', 'k3', 'k4'].map(kontaktId => ({ kontaktId, datum: '2026-12-01' })) };
  const lege = (a, t) => lexware.kontakteErgaenzen(datei, lexware.kontakteAusLexware(a), t);
  const in_ = n => new Date(JETZT.getTime() + n * 86_400_000);
  const holen = n => lexware.fehlendeKontakte(daten, lexware.leseKontakte(datei), 40, in_(n));
  lege([kontakt('k1', 'eins@kunde.example'), kontakt('k2'), { id: 'k3', fehler: 'Zeitlimit' }], JETZT);
  assert.deepEqual(holen(1), ['k4', 'k3'], 'nie geholte zuerst, dann der gescheiterte');
  assert.deepEqual(holen(8), ['k4', 'k2', 'k3']);
  assert.deepEqual(holen(61), ['k4', 'k1', 'k2', 'k3']);
  // Scheitert ein spaeterer Abruf, bleibt die bekannte Adresse gueltig.
  lege([{ id: 'k1', fehler: 'Fehler 500' }], in_(2));
  const k = lexware.leseKontakte(datei);
  assert.deepEqual(k.k1.emails, ['eins@kunde.example']);
  assert.equal(lexware.nichtPruefbar('k1', k), null);
  assert.ok(holen(3).includes('k1'), 'beim naechsten Lauf wieder');
  assert.doesNotMatch(fs.readFileSync(datei, 'utf8'), /Fehler 500|Zeitlimit/, 'kein Fehlertext gespeichert');
});

test('kontakt@ nur mit eigenem Schalter; ohne ihn bleiben die Saetze vorsichtig und kein alter Stand stehen', async () => {
  const dir = ablage([kontakt('k1', 'eins@kunde.example')]);
  fs.mkdirSync(path.join(dir, 'nachfassen'));
  fs.writeFileSync(path.join(dir, 'nachfassen', 'postfach.json'), JSON.stringify({ host: 'smtp.example', port: 465, benutzer: 'test@example.com', absender: 'test@example.com', passwort: ['test', 'passwort'].join('-') }), { mode: 0o600 });
  const schalter = e => fs.writeFileSync(path.join(dir, 'lexware-angebote', 'einstellungen.json'), JSON.stringify(e));
  let gelesen = 0;
  const d = deps([], { kontaktMailsFn: async () => { gelesen++; return { eingang: [{ von: 'eins@kunde.example', betreff: 'Hallo', am: Date.parse(iso(2)), postfach: 'kontakt@' }], ausgang: [] }; } });
  for (const e of [{}, { angeboteAbgleich: true }, { angeboteKontaktPostfach: 'true' }]) { schalter(e); await ansicht(dir, d); }
  assert.equal(gelesen, 0);
  schalter({ angeboteAbgleich: true, angeboteKontaktPostfach: true });
  const an = await ansicht(dir, d);
  assert.equal(gelesen, 1);
  assert.equal(an.vorgaenge[0].stufe, 'wartet_auf_uns');
  assert.equal(an.abgleich.kontakt, true);
  assert.equal(Object.hasOwn((await ansicht(dir, d, ben)).abgleich, 'kontakt'), false, 'der Laden erfaehrt den Schalter nicht');
  schalter({ angeboteAbgleich: true });
  const aus = await ansicht(dir, { ...d, eingangLadenFn: async () => { throw new Error('Zeitlimit'); } });
  assert.equal(aus.vorgaenge[0].kundeAm, null, 'abgeschaltet: auch bei Stoerung kein Stand aus kontakt@');
  assert.equal(nachfassen.rueckmeldungText({ datum: '2026-11-01', alterTage: 30 }, { geprueft: true }), 'Seit 30 Tagen keine Rückmeldung in verkauf@.');
  assert.equal(nachfassen.rueckmeldungText({ datum: '2026-11-01', alterTage: 30 }, { geprueft: true, kontakt: true }), 'Seit 30 Tagen keine Rückmeldung.');
  assert.equal(nachfassen.rueckmeldungText({ datum: '2026-11-01', alterTage: 30 }), 'Seit 30 Tagen offen.');
  assert.match(nachfassen.wartetText({ kundeAm: iso(1) }, { inhaber: true, kontakt: false }), /aus verkauf@ keine Antwort/);
});
