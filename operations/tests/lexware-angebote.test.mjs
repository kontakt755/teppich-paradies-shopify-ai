import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { angeboteAusLexware, nachfassFaellig, kontakteAusLexware, kontakteErgaenzen, leseKontakte, fehlendeKontakte, setzeNachfassVermerk, leseNachfass, NachfassFehler } from '../lib/lexware-angebote.mjs';
import { NACHFASS_STATUS } from '../../docs/ai-dashboard/lib/angebote-nachfassen.mjs';

const q = (o = {}) => ({ id: 'a1', voucherType: 'quotation', voucherStatus: 'open', voucherNumber: 'AG1', voucherDate: '2026-11-01T00:00:00.000+01:00', contactName: 'Muster, Max', totalAmount: 100.5, currency: 'EUR', archived: false, viewUrl: 'https://app.lexware.de/permalink/quotations/view/a1', ...o });

test('Ablage: nur offene/ueberfaellige Angebote, schlanke Felder, nur Lexware-Links', () => {
  const d = angeboteAusLexware([{ quotations: [q(), q({ id: 'a2', voucherStatus: 'accepted' }), q({ id: 'a3', voucherStatus: 'overdue', viewUrl: 'https://boese.example/x' })] }], new Date('2026-11-18T08:00:00Z'));
  assert.deepEqual(d.angebote.map(a => a.id), ['a1', 'a3']);
  assert.deepEqual(d.angebote[0], { id: 'a1', nummer: 'AG1', datum: '2026-11-01', kunde: 'Muster, Max', kontaktId: null, betrag: 100.5, waehrung: 'EUR', url: 'https://app.lexware.de/permalink/quotations/view/a1' });
  assert.equal(d.angebote[1].url, null);
  assert.throws(() => angeboteAusLexware({ fehler: 'x' }), /quotations/);
});

test('Faellig: ab Tag 7, nicht erreicht erst am Folgetag, zweites Nachfassen ab Tag 14', () => {
  const a = { datum: '2026-11-01' };
  const am = t => new Date(`2026-11-${String(t).padStart(2, '0')}T10:00:00`);
  assert.equal(nachfassFaellig(a, null, am(7)), false);
  assert.equal(nachfassFaellig(a, null, am(8)), true);
  assert.equal(nachfassFaellig(a, { status: 'erledigt' }, am(20)), false);
  assert.equal(nachfassFaellig(a, { status: 'nicht_erreicht', nicht_erreichtAm: am(8).toISOString() }, am(8)), false);
  assert.equal(nachfassFaellig(a, { status: 'nicht_erreicht', nicht_erreichtAm: am(8).toISOString() }, am(9)), true);
  const angerufen = { status: 'angerufen', angerufenAm: am(8).toISOString() };
  assert.equal(nachfassFaellig(a, angerufen, am(14)), false);
  assert.equal(nachfassFaellig(a, angerufen, am(15)), true);
  assert.equal(nachfassFaellig(a, { status: 'angerufen', angerufenAm: am(16).toISOString() }, am(20)), false);
});

test('Abschlussquote: angenommen gegen abgelehnt der letzten 365 Tage, null ohne entschiedene im Abruf', () => {
  const jetzt = new Date('2026-12-03T08:00:00Z');
  const d = angeboteAusLexware([{ quotations: [q(), q({ id: 'b1', voucherStatus: 'accepted' }), q({ id: 'b2', voucherStatus: 'accepted' }),
    q({ id: 'b3', voucherStatus: 'rejected' }), q({ id: 'b4', voucherStatus: 'rejected', voucherDate: '2025-10-01T00:00:00.000+02:00' })] }], jetzt);
  assert.deepEqual(d.abschluss, { zeitraumTage: 365, angenommen: 2, abgelehnt: 1 });
  assert.deepEqual(d.angebote.map(a => a.id), ['a1']);
  assert.equal(angeboteAusLexware({ quotations: [q()] }, jetzt).abschluss, null);
});

test('Ablage: Kontakt-ID je Angebot und angenommene der letzten 180 Tage, ohne Name und Betrag', () => {
  const jetzt = new Date('2026-12-23T08:00:00Z');
  const d = angeboteAusLexware([{ quotations: [q({ contactId: 'k-1' }),
    q({ id: 'g1', voucherNumber: 'AG2', voucherStatus: 'accepted', contactId: 'k-2', updatedDate: '2026-11-11T09:00:00.000+01:00' }),
    q({ id: 'g2', voucherStatus: 'accepted', contactId: 'k-3', voucherDate: '2026-05-01T00:00:00.000+02:00' }),
    q({ id: 'g3', voucherStatus: 'accepted' })] }], jetzt);
  assert.equal(d.angebote[0].kontaktId, 'k-1');
  assert.deepEqual(d.angenommen, [{ id: 'g1', nummer: 'AG2', datum: '2026-11-01', kontaktId: 'k-2', angenommenAm: '2026-11-11' }]);
});

test('Kontakte: nur E-Mail und Telefon, aus Huelle oder blank; fehlende offen zuerst, hoechstens 40', () => {
  const k = kontakteAusLexware([
    { contact: { id: 'k-1', person: { lastName: 'Erfunden' }, addresses: { billing: [{ street: 'Teststr. 1' }] }, emailAddresses: { business: ['Kunde@Example.com'] }, phoneNumbers: { mobile: ['0170 1234567'], private: ['12'] } } },
    { id: 'k-2', company: { name: 'Test GmbH', contactPersons: [{ emailAddress: 'firma@example.com', phoneNumber: '+49 30 1234567' }] } },
    { fehler: 'kein Kontakt' },
  ]);
  assert.deepEqual(k, {
    'k-1': { emails: ['kunde@example.com'], telefone: ['0170 1234567'] },
    'k-2': { emails: ['firma@example.com'], telefone: ['+49 30 1234567'] },
  });
  assert.doesNotMatch(JSON.stringify(k), /Erfunden|Teststr|Test GmbH/);
  const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cc-lexware-kontakte-')), 'kontakte.json');
  assert.equal(kontakteErgaenzen(datei, k), 2);
  assert.equal(leseKontakte(datei)['k-2'].emails[0], 'firma@example.com');
  const daten = { angebote: [{ kontaktId: 'k-1', datum: '2026-12-01' }, { kontaktId: 'k-9', datum: '2026-12-02' }], angenommen: [{ kontaktId: 'k-8', datum: '2026-12-10' }] };
  assert.deepEqual(fehlendeKontakte(daten, leseKontakte(datei)), ['k-9', 'k-8']);
  const viele = { angebote: Array.from({ length: 50 }, (_, i) => ({ kontaktId: `x-${i}`, datum: '2026-12-01' })) };
  assert.equal(fehlendeKontakte(viele, {}).length, 40);
});

test('Nachfass-Vermerk: bleibt nach erneutem Lesen, zwei Plaetze verlieren nichts, unbekannter Status wird abgelehnt', () => {
  const datei = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cc-lexware-vermerk-')), 'nachfass.json');
  const t = s => new Date(`2026-12-23T${s}:00Z`);
  setzeNachfassVermerk(datei, { id: 'a1', status: 'angerufen', actor: 'Laden', jetzt: t('09:00') }, NACHFASS_STATUS);
  setzeNachfassVermerk(datei, { id: 'a2', status: 'meldet_sich', actor: 'Buero', jetzt: t('09:00') }, NACHFASS_STATUS);
  setzeNachfassVermerk(datei, { id: 'a1', status: 'kein_interesse', actor: 'Buero', jetzt: t('09:05') }, NACHFASS_STATUS);
  const alle = leseNachfass(datei);
  assert.equal(alle.a1.status, 'kein_interesse');
  assert.equal(alle.a1.angerufenVon, 'Laden');
  assert.deepEqual(alle.a1.verlauf.map(v => `${v.wer}:${v.status}`), ['Laden:angerufen', 'Buero:kein_interesse']);
  assert.equal(alle.a2.status, 'meldet_sich');
  assert.throws(() => setzeNachfassVermerk(datei, { id: 'a1', status: 'abgelehnt', actor: 'x' }, NACHFASS_STATUS), NachfassFehler);
  fs.writeFileSync(datei, '{kaputt');
  assert.throws(() => leseNachfass(datei), /beschädigt/);
});
