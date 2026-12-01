import './../../docs/ai-dashboard/tests/_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { einordnen, alsMarkdown, istMusterbestellung, kurzTitel, zaehlen } from '../lib/musterkunden.mjs';
import { main, letzterTermin, QUERY } from '../scripts/musterkunden-liste.mjs';
import { liesStatus } from '../lib/routinen.mjs';

const JETZT = new Date('2026-11-30T09:00:00Z'); // Montag, 10 Uhr Berlin

function bestellung(nummer, datum, { kunde = nummer, vorname = 'Test', nachname = `Person${kunde}`, betrag = 0, versand = null, titel = 'Muster Testboden Teppichboden', typ = 'Musterservice', ...rest } = {}) {
  return {
    name: `#${nummer}`, createdAt: `${datum}T10:00:00Z`, cancelledAt: null, test: false, tags: [], email: `person${kunde}@kunde.example`,
    totalPriceSet: { shopMoney: { amount: String(betrag) } },
    customer: { id: `c${kunde}`, firstName: vorname, lastName: nachname },
    lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ title: titel, product: { productType: typ } }] },
    fulfillments: versand ? [{ createdAt: `${versand}T08:00:00Z`, status: 'SUCCESS' }] : [],
    ...rest,
  };
}
const ware = (nummer, datum, o = {}) => bestellung(nummer, datum, { betrag: 500, titel: 'Testboden', typ: 'Teppichboden', ...o });
const je = modell => Object.fromEntries([...modell.zeilen, ...modell.nachzuegler].map(z => [z.bestellnr, z.status.text]));

test('Musterbestellung: 0 Euro oder nur Musterpositionen (auch mit Versandgebuehr)', () => {
  assert.equal(istMusterbestellung(bestellung(1, '2026-11-20')), true);
  assert.equal(istMusterbestellung(bestellung(1, '2026-11-20', { betrag: 4.99 })), true);
  assert.equal(istMusterbestellung(ware(2, '2026-11-20')), false);
  assert.equal(kurzTitel('Muster Testboden Teppich nach Maß'), 'Testboden TnM');
  assert.equal(kurzTitel('Muster Testboden Kettelteppich nach Maß'), 'Testboden Kettel-TnM');
});

test('Statusregeln nach Tagen seit Versand, Kauf geht vor', () => {
  const m = einordnen({ jetzt: JETZT, orders: [
    bestellung(1, '2026-11-25'),
    bestellung(2, '2026-11-25', { versand: '2026-11-27' }),
    bestellung(3, '2026-11-20', { versand: '2026-11-26' }),
    bestellung(4, '2026-11-10', { versand: '2026-11-16' }),
    bestellung(5, '2026-11-10', { versand: '2026-11-12' }), ware(6, '2026-11-20', { kunde: 5 }),
    bestellung(7, '2026-11-01', { versand: '2026-11-09' }),
    bestellung(8, '2026-11-20', { test: true }),
    bestellung(9, '2026-11-20', { cancelledAt: '2026-11-21T00:00:00Z' }),
    ware(10, '2026-11-01', { kunde: 2 }), // Kauf VOR dem Muster zaehlt nicht
  ] });
  assert.deepEqual(je(m), {
    '#1': 'noch nicht versendet', '#2': 'zu früh', '#3': 'Mail 1 fällig', '#4': 'Erinnerung möglich',
    '#5': 'hat gekauft (#6, 500,00 €)', '#7': 'Erinnerung möglich',
  });
  assert.deepEqual(m.nachzuegler.map(z => z.bestellnr), ['#7']);
  assert.deepEqual(zaehlen(m), { mail1: 1, erinnerung: 1, gekauft: 1, nachzuegler: 1 });
  assert.deepEqual([m.kennzahl.musterbestellungen, m.kennzahl.personen, m.kennzahl.kaeufer, m.kennzahl.prozent, m.kennzahl.umsatz], [6, 6, 1, 16.7, 500]);
});

test('Gleicher voller Name zaehlt als Kauf und wird ausgewiesen; Liste nennt die vorige', () => {
  const m = einordnen({ jetzt: JETZT, orders: [
    bestellung(1, '2026-11-20', { vorname: 'Gleich', nachname: 'Name', versand: '2026-11-21' }),
    ware(2, '2026-11-25', { vorname: 'Gleich', nachname: 'Name' }),
    bestellung(3, '2026-11-20', { versand: '2026-11-21' }),
  ] });
  assert.deepEqual(m.nurName, ['#1', '#2']);
  assert.equal(m.kennzahl.personen, 2);
  const text = alsMarkdown(m, { vorige: { datei: 'musterkunden-2026-11-23.md', tag: '2026-11-23', text: '| #3 | 20.11. | x | y | z | 2 | Mail 1 fällig |' } });
  assert.match(text, /Mail 1 fällig \(stand schon am 23\.11\. als fällig\)/);
  assert.match(text, /zusätzlich über gleichen vollen Namen: #1, #2/);
  assert.doesNotMatch(QUERY, /phone/i);
});

test('letzterTermin: Montag ab 8 Uhr Berlin', () => {
  assert.equal(letzterTermin(new Date('2026-11-30T06:59:00Z')), '2026-11-23');
  assert.equal(letzterTermin(new Date('2026-11-30T07:00:00Z')), '2026-11-30');
  assert.equal(letzterTermin(new Date('2026-12-03T12:00:00Z')), '2026-11-30');
});

test('Skript: schreibt nur in den Privatordner (0600), --faellig laeuft einmal je Woche, Ausgabe ohne Namen', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-musterkunden-'));
  const abfragen = [];
  const proxy = { requestLog: [], execute: async (q, v) => { abfragen.push(v); return { orders: { pageInfo: { hasNextPage: false }, nodes: [bestellung(1, '2026-11-20', { versand: '2026-11-26', nachname: 'Geheim' })] } }; } };
  const ausgaben = [], mitteilungen = [];
  const deps = { env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, proxy, aus: z => ausgaben.push(z), melde: (t, m) => mitteilungen.push(m) };
  assert.equal(await main(['--trocken'], deps), 0);
  assert.equal(fs.existsSync(path.join(privat, 'musterkunden')), false);
  assert.equal(await main(['--faellig'], deps), 0);
  const datei = path.join(privat, 'musterkunden', 'musterkunden-2026-11-30.md');
  assert.equal(fs.statSync(datei).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(datei, 'utf8'), /Geheim/);
  assert.equal(abfragen[0].query, "created_at:>='2026-09-30'");
  assert.equal(await main(['--faellig'], deps), 0);
  assert.equal(abfragen.length, 2, 'diese Woche schon da: kein zweiter Abruf');
  assert.doesNotMatch([...ausgaben, ...mitteilungen, JSON.stringify(liesStatus(privat, 'musterkunden'))].join('\n'), /Geheim|@kunde/);
});

test('Skript: Abruffehler setzt den Status rot und schreibt keine Liste', async () => {
  const privat = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-musterkunden-'));
  const mitteilungen = [];
  const proxy = { requestLog: [], execute: async () => null };
  assert.equal(await main([], { env: { TP_PRIVAT_DIR: privat }, jetzt: JETZT, proxy, aus: () => {}, melde: (t, m) => mitteilungen.push(m) }), 1);
  assert.equal(liesStatus(privat, 'musterkunden').ok, false);
  assert.equal(mitteilungen.length, 1);
  assert.equal(fs.existsSync(path.join(privat, 'musterkunden')), false);
});
