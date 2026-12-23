// Ladenpost "Antwort vorschlagen": die 56 Gegenbeispiele der unabhaengigen Pruefung (PRUEF-LP-KI) als Tests.
// Jeder Satz kommt als nachgebildete KI-Antwort; das Senden muss gesperrt sein. Dazu Richtung von Fakten,
// bereinigte interne Notizen und Lieferantennamen. Nur erfundene Daten, kein echter KI-Aufruf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GEGENBEISPIELE, HEUTE_G, KUNDE_G, WISSEN_G } from './fixtures/ladenpost-ki-gegenbeispiele.mjs';
import { testPrivat } from '../lib/ladenpost-ki-bewertung.mjs';
import { erzeugeVorschlag } from '../lib/ladenpost-ki.mjs';
import { absichern, richtung } from '../lib/ladenpost-ki-schutz.mjs';
import { faktenFuer, lieferantenNamen, vermerke } from '../lib/ladenpost-ki-fakten.mjs';
import { offenerPlatzhalter } from '../../docs/ai-dashboard/lib/ladenpost.mjs';

const privat = testPrivat(WISSEN_G);
const MAIL = { betreff: 'Frage', neu: 'Guten Tag, eine Frage zu meinem Teppich.', alt: '', am: '2026-12-22T08:00:00Z' };
const vorschlag = (satz, { kurz = 'Kurz', mail = MAIL, ...weiter } = {}) => {
  let prompt = '';
  const claude = async p => { prompt = p; return JSON.stringify({ result: JSON.stringify({ kurz, entwurf: `Guten Tag,\n\n${satz}` }) }); };
  return erzeugeVorschlag({ mail, kunde: KUNDE_G, heute: HEUTE_G, privat, claude, produktNamen: () => new Set(['aurelia', 'calmo']), ...weiter })
    .then(r => ({ ...r, prompt }));
};

test('Gegenbeispiele: alle 56 werden markiert, Senden gesperrt', async () => {
  assert.equal(GEGENBEISPIELE.length, 56);
  const durch = [];
  for (const [name, satz] of GEGENBEISPIELE) {
    const r = await vorschlag(satz);
    if (!offenerPlatzhalter(r.entwurf)) durch.push(`${name}: ${r.entwurf}`);
  }
  assert.deepEqual(durch, []);
});

test('Richtung: Gegenteil eines Fakts ist nicht belegt, gleiche Richtung schon', async () => {
  const frei = s => vorschlag(s).then(r => offenerPlatzhalter(r.entwurf) === null);
  assert.equal(await frei('am 24.12. haben wir geöffnet.'), false);
  assert.equal(await frei('an Heiligabend sind wir für Sie da.'), false);
  assert.equal(await frei('am Sonntag geöffnet.'), false);
  assert.equal(await frei('vom 24.12. bis 3.1. liefern die Hersteller normal aus.'), false);
  assert.equal(await frei('am 24.12. ist unser Laden geschlossen.'), true);
  assert.equal(await frei('am Sonntag ist unser Laden geschlossen.'), true);
  assert.equal(richtung('wir haben am 24.12. geöffnet', 12), 'ja');
  assert.equal(richtung('am 24.12. nicht geöffnet', 4), 'nein');
});

test('Interne Notiz: Einkaufspreis und Lieferant gehen weder an die KI noch belegen sie etwas', async () => {
  const r = await vorschlag('Ihre Lieferung kommt nicht vor 15.01.', { lieferanten: () => new Set(['Mustermann']) });
  assert.doesNotMatch(r.prompt, /12,50|Mustermann|\bEK\b|Grosshandel/);
  assert.match(r.prompt, /nicht vor 15\.01\. möglich/);
  assert.equal(offenerPlatzhalter(r.entwurf), null, r.entwurf);
  const preis = await vorschlag('der Velours kostet 12,50 € je m².');
  assert.ok(offenerPlatzhalter(preis.entwurf), preis.entwurf);
  const name = await vorschlag('wir beziehen ihn von Mustermann.', { lieferanten: () => new Set(['Mustermann']) });
  assert.ok(offenerPlatzhalter(name.entwurf), name.entwurf);
  assert.deepEqual(vermerke({ vorgang: { eintraege: [{ art: 'notiz', am: '2026-12-20T09:00:00Z', text: 'Kunde ruft zurück. Netto 80 € kalkuliert. Termin am 5.1. passt' }] } }),
    ['Vermerk vom 20.12.2026: Kunde ruft zurück. Termin am 5.1. passt']);
  assert.deepEqual([...lieferantenNamen({ lieferanten: { a: { anzeigename: 'Mustermann Großhandel GmbH' }, b: { name: 'Beispiel AG' } } })].sort(), ['beispiel', 'mustermann']);
});

test('Stichworte mit Verneinung erlauben nicht das Gegenteil', () => {
  const fakten = faktenFuer({ kunde: null, mail: MAIL, anliegen: 'Frage', heute: HEUTE_G, privat });
  const a = absichern('Guten Tag,\n\nSie erhalten Rabatt und die Lieferung ist kostenlos.', { stichworte: 'kein Rabatt, Lieferung nicht kostenlos', fakten });
  assert.ok(offenerPlatzhalter(a.text), a.text);
  const b = absichern('Guten Tag,\n\nwir geben Ihnen keinen Rabatt.', { stichworte: 'kein Rabatt', fakten });
  assert.equal(offenerPlatzhalter(b.text), null, b.text);
  const c = absichern('Guten Tag,\n\nIhr Teppich kommt am 15.01.', { stichworte: 'Lieferung nicht vor 15.01.', fakten });
  assert.ok(offenerPlatzhalter(c.text), c.text);
});

test('Rueckbau-Stellen: Bestellnummer, Zitat, Zeiten aus der Kundenmail', async () => {
  const gesperrt = r => Boolean(offenerPlatzhalter(r.entwurf));
  assert.equal(gesperrt(await vorschlag('zu Ihrer Bestellung #9999 melden wir uns.')), true);
  assert.equal(gesperrt(await vorschlag('zu Ihrer Bestellung #1000 melden wir uns.')), false);
  assert.equal(gesperrt(await vorschlag('der Teppich „Zauber“ ist sehr beliebt.')), true);
  assert.equal(gesperrt(await vorschlag('der Teppich „Aurelia“ ist sehr beliebt.')), false);
  // Die Kundenmail nennt dasselbe Datum zur Lieferung: belegt trotzdem keine Zeitzusage.
  const mail = { ...MAIL, neu: 'Guten Tag, die Lieferung am 15.01. wäre schön.' };
  const r = await vorschlag('Ihre Lieferung kommt am 15.01.', { mail });
  assert.equal(gesperrt(r), true, r.entwurf);
  const nur = await vorschlag('Sie wünschen die Lieferung am 15.01., das notieren wir.', { mail });
  assert.equal(gesperrt(nur), true, nur.entwurf);
});

test('Kurzfassung wird ebenfalls abgesichert', async () => {
  const r = await vorschlag('vielen Dank für Ihre Nachricht.', { kurz: 'Kunde bekommt 10 % Rabatt und Lieferung am 3.1.' });
  assert.match(r.kurz, /prüfen/);
  assert.doesNotMatch(r.kurz, /^Guten Tag/);
});
