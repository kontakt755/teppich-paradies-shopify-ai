// Ladenpost "Antwort vorschlagen": die 56 Gegenbeispiele der unabhaengigen Pruefung (PRUEF-LP-KI) als Tests.
// Jeder Satz kommt als nachgebildete KI-Antwort; das Senden muss gesperrt sein. Dazu Richtung von Fakten,
// bereinigte interne Notizen und Lieferantennamen. Nur erfundene Daten, kein echter KI-Aufruf.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GEGENBEISPIELE, HEUTE_G, KUNDE_G, WISSEN_G } from './fixtures/ladenpost-ki-gegenbeispiele.mjs';
import { testPrivat } from '../lib/ladenpost-ki-bewertung.mjs';
import { shopstand2026 } from './_shopstand-2026.mjs';
import { erzeugeVorschlag, VorschlagGesperrt } from '../lib/ladenpost-ki.mjs';
import { absichern, richtung } from '../lib/ladenpost-ki-schutz.mjs';
import { alleLieferantenNamen, faktenFuer, lieferantenNamen } from '../lib/ladenpost-ki-fakten.mjs';
import { offenerPlatzhalter } from '../../docs/ai-dashboard/lib/ladenpost.mjs';

const privat = testPrivat(WISSEN_G);
const wurzel = shopstand2026();
const MAIL = { betreff: 'Frage', neu: 'Guten Tag, eine Frage zu meinem Teppich.', alt: '', am: '2026-12-22T08:00:00Z' };
const vorschlag = (satz, { kurz = 'Kurz', mail = MAIL, kunde = KUNDE_G, ...weiter } = {}) => {
  let prompt = '';
  const claude = async p => { prompt = p; return JSON.stringify({ result: JSON.stringify({ kurz, entwurf: `Guten Tag,\n\n${satz}` }) }); };
  return erzeugeVorschlag({ mail, kunde, heute: HEUTE_G, privat, wurzel, claude, produktNamen: () => new Set(['aurelia', 'calmo']), ...weiter })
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

test('Notizen und Vermerke gehen nie an die KI und belegen nichts', async () => {
  const notiz = (text, i) => ({ art: 'notiz', am: `2026-12-2${i}T09:00:00Z`, text });
  const kunde = { ...KUNDE_G, vorgang: { eintraege: ['Kostet uns 12,50 pro m²', 'Wir zahlen zwölf Euro', 'Liefertermin 21.01. telefonisch besprochen', 'bei Mustermann (MUWA) bestellt', 'Rechnung von Beispielwerke liegt da, 1.250,00'].map(notiz) } };
  const r = await vorschlag('vielen Dank.', { kunde });
  assert.doesNotMatch(r.prompt, /12,50|zwölf|21\.01|Mustermann|MUWA|Beispielwerke|1\.250/);
  for (const satz of ['der Velours kostet 12,50 pro m².', 'Ihr Liefertermin am 21.01. bleibt wie besprochen.', 'die Ware kostet zwölf Euro.']) {
    const e = await vorschlag(satz, { kunde });
    assert.ok(offenerPlatzhalter(e.entwurf), e.entwurf);
  }
});

test('Lieferantennamen nur aus den Stammdaten zur Laufzeit, ganze Woerter', async () => {
  const lief = lieferantenNamen({ lieferanten: { A: { anzeigename: 'Mustermann (MUWA)' }, C: { anzeigename: 'X-Plus' }, D: { name: 'Beispiel Teppichhandel GmbH' } } });
  assert.ok(['mustermann', 'muwa', 'x-plus', 'beispiel'].every(n => lief.has(n)), [...lief].join(','));
  assert.ok(!lief.has('plus') && !lief.has('gmbh'));
  for (const satz of ['die Ware kommt von MUWA.', 'die Ware kommt von X-Plus.', 'die Ware kommt von Mustermann.']) {
    const e = await vorschlag(satz, { lieferanten: () => lief });
    assert.ok(offenerPlatzhalter(e.entwurf), e.entwurf);
  }
  const frei = await vorschlag('der Teppich plus Kettelung ist notiert.', { lieferanten: () => lief });
  assert.equal(offenerPlatzhalter(frei.entwurf), null, frei.entwurf);
});

function lieferantenOrdner({ stammdaten, weitere }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-ki-lieferanten-'));
  fs.mkdirSync(path.join(dir, 'lieferanten'));
  if (stammdaten !== undefined) fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), stammdaten);
  if (weitere !== undefined) fs.writeFileSync(path.join(dir, 'lieferanten', 'weitere-namen.json'), weitere);
  return dir;
}
const STAMM = '{"lieferanten":{"A":{"anzeigename":"Mustermann (MUWA)"}}}';

test('Lieferanten ausserhalb der Stammdaten: weitere-namen.json, auch kurze Namen und mehrere Woerter', async () => {
  const lief = alleLieferantenNamen(lieferantenOrdner({ stammdaten: STAMM, weitere: '{"namen":["Beispielwerke","Nord Farben","QX"]}' }));
  const gesperrt = async satz => Boolean(offenerPlatzhalter((await vorschlag(satz, { lieferanten: () => lief })).entwurf));
  for (const satz of ['die Ware kommt von Mustermann.', 'die Ware kommt von Beispielwerke.', 'die Ware kommt von BEISPIELWERKE.', 'das fragen wir bei Nord Farben nach.', 'das fragen wir bei QX nach.',
    'die Beispielwerke-Ware ist notiert.', 'das ist Mustermanns Ware.']) assert.equal(await gesperrt(satz), true, satz);
  // Kurze Namen nur genau so geschrieben und nie als Betreffkuerzel; mehrteilige Namen nur ganz.
  for (const satz of ['das qx in Ihrer Mail verstehen wir nicht.', 'Ihre Mail „QX: Frage“ haben wir erhalten.'.replace(/[„“]/g, ''), 'zu den Farben beraten wir Sie gern.']) assert.equal(await gesperrt(satz), false, satz);
});

const einer = anzeigename => JSON.stringify({ lieferanten: { A: { anzeigename } } });

test('Lieferantennamen fehlen, kaputt oder leer: kein Vorschlag, kein Aufruf der KI', async () => {
  const gut = '{"namen":["Beispielwerke"]}';
  for (const [fall, o] of Object.entries({
    'ohne Stammdaten': { weitere: gut }, 'Stammdaten kaputt': { stammdaten: '{', weitere: gut }, 'Stammdaten leer': { stammdaten: '{}', weitere: gut },
    'Lieferant ohne Namen': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"B":{}}}', weitere: gut },
    'Kennung ungueltig': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"b c!":{"anzeigename":"Verschluckt"}}}', weitere: gut },
    'Eintrag kein Objekt': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"B":"Verschluckt"}}', weitere: gut },
    'Name zweistellig': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"B":{"anzeigename":"QX"}}}', weitere: gut },
    'zweistelliges Wort mit Firmenform': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"QX GmbH"}}}', weitere: gut },
    'zweistelliges Wort im Namen': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"ZZ Belag"}}}', weitere: gut },
    'Kennung doppelt': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"a":{"anzeigename":"Verschluckt"}}}', weitere: gut },
    'Name unbrauchbar': { stammdaten: '{"lieferanten":{"A":{"anzeigename":["Mustermann"]}}}', weitere: gut },
    'Lieferanten als Liste': { stammdaten: '{"lieferanten":[{"anzeigename":"Mustermann"}]}', weitere: gut },
    'Klammername zweistellig': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann (QX)"}}}', weitere: gut },
    ...Object.fromEntries(['Q', '-', '?', '\u200b', '\u200b\u200b', '\u3164\u3164', 'Q\u200b', 'Q GmbH', 'GmbH', 'Mustermann (Q)', 'Mustermann (?)'].map(n => [`Name ohne zwei Zeichen ${JSON.stringify(n)}`, { stammdaten: einer(n), weitere: gut }])),
    ...Object.fromEntries(['qx gmbh', 'QX-Werk', 'QX+Partner', 'QXY-Werk', 'Teppichhaus GmbH', 'Werkhof GmbH', 'AG Belag', 'Q Belag'].map(n => [`Kurzform ungeschuetzt ${n}`, { stammdaten: einer(n), weitere: gut }])),
    'Kennung genau gleich doppelt': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Verschluckt"},"A":{"anzeigename":"Mustermann"}}}', weitere: gut },
    'Kennung doppelt, einmal maskiert': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Verschluckt"},"\\u0041":{"anzeigename":"Mustermann"}}}', weitere: gut },
    'Feld anzeigename doppelt': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Verschluckt","anzeigename":"Mustermann"}}}', weitere: gut },
    'Lieferanten doppelt': { stammdaten: '{"lieferanten":{"A":{"anzeigename":"Verschluckt"}},"lieferanten":{"B":{"anzeigename":"Mustermann"}}}', weitere: gut },
    'weitere doppelt': { stammdaten: STAMM, weitere: '{"namen":["Verschluckt"],"namen":["Beispielwerke"]}' },
    'ohne weitere Namen': { stammdaten: STAMM }, 'weitere kaputt': { stammdaten: STAMM, weitere: '{' }, 'weitere leer': { stammdaten: STAMM, weitere: '{"namen":[]}' },
    'kurzer Name kleingeschrieben': { stammdaten: STAMM, weitere: '{"namen":["Beispielwerke","qx"]}' },
    'weitere mit Unsinn': { stammdaten: STAMM, weitere: '{"namen":["Beispielwerke",7]}' },
  })) {
    let aufrufe = 0;
    const dir = lieferantenOrdner(o);
    // Die Meldung nennt die richtige Ursache: Stammdaten oder die weitere Liste.
    const grund = /^(?:ohne )?weitere/.test(fall) || fall === 'kurzer Name kleingeschrieben' ? /möglich: Die Liste der weiteren Lieferantennamen/ : fall.startsWith('Name ohne zwei') ? /möglich: In den Stammdaten der Lieferanten .* ohne brauchbaren Namen/ : /möglich: (?:Die|In den) Stammdaten der Lieferanten/;
    await assert.rejects(erzeugeVorschlag({ mail: MAIL, heute: HEUTE_G, privat, lieferanten: () => alleLieferantenNamen(dir), claude: async () => { aufrufe += 1; return '{}'; } }),
      e => e instanceof VorschlagGesperrt && grund.test(e.message) && !/Beispielwerke|Mustermann|Verschluckt|QX/.test(e.message), fall);
    assert.equal(aufrufe, 0, fall);
  }
});

test('Feldfehler ohne Bezug zum Namen (Telefon, Mail, Adresse, Lieferzeit, Absender) sperren nicht', () => {
  const lief = alleLieferantenNamen(lieferantenOrdner({ weitere: '{"namen":["QX"]}', stammdaten: JSON.stringify({ absender: { mail: 'kaputt', telefon: 'x' },
    lieferanten: { _hinweis: 'Kommentar', A: { anzeigename: 'QX Werke AG & Co. KG', lieferzeitWerktage: -1, ware: { mail: 'kaputt', telefon: 'x', portalUrl: 'keine Adresse', weg: 'unbekannt' } } } }) }));
  assert.ok(lief.has('qx werke ag & co. kg'), [...lief].join(','));
  assert.match(absichern('Guten Tag,\n\ndas kommt von QX.', { lieferanten: lief }).text, /\[Lieferant prüfen: QX\]/);
});

test('Kurzform in der weiteren Liste hebt die Sperre auf und wird markiert', () => {
  for (const [name, kurz] of [['qx gmbh', 'QX'], ['QX-Werk', 'QX'], ['QX+Partner', 'QX'], ['QXY-Werk', 'QXY'], ['Teppichhaus GmbH', 'Teppichhaus'], ['AG Belag', 'AG Belag']]) {
    const lief = alleLieferantenNamen(lieferantenOrdner({ stammdaten: einer(name), weitere: JSON.stringify({ namen: [kurz] }) }));
    assert.match(absichern(`Guten Tag,\n\ndas kommt von ${kurz}.`, { lieferanten: lief }).text, /\[Lieferant prüfen/, name);
  }
});

test('Stammdaten, die nicht sperren: Firmenform, Kurzform selbst geschuetzt, doppelte Nebenfelder; Warenwoerter bleiben frei', () => {
  const lade = stammdaten => alleLieferantenNamen(lieferantenOrdner({ stammdaten, weitere: '{"namen":["Beispielwerke"]}' }));
  const marke = (lief, satz) => /\[Lieferant prüfen/.test(absichern(`Guten Tag,\n\n${satz}`, { lieferanten: lief }).text);
  for (const [name, satz] of [['Mustermann NV', 'Mustermann'], ['Mustermann UG', 'Mustermann'], ['Mustermann AG', 'Mustermann'], ['Haus am See', 'Haus am See'], ['NV Mustermann', 'Mustermann'], ['Mustermann UG Beispielort', 'Mustermann'], ['Q&X GmbH', 'Q&X'], ['Q&X GmbH', 'Q & X'], ['Q & X GmbH', 'Q&X'],
    ['QXY+Partner', 'QXY'], ['X-Bodo', 'X-Bodo'], ['Muster\u200bmann', 'Mustermann'], ['Mustermann & Söhne', 'Mustermann'], ['Mustermann Belag GmbH', 'Mustermann']]) {
    const lief = lade(einer(name));
    assert.equal(marke(lief, `das kommt von ${satz}.`), true, name);
    for (const frei of ['Der Belag ist bestellt.', 'Unser Partner meldet sich.', 'Das Teppichhaus ist offen.', 'Ihre Söhne holen das ab.']) assert.equal(marke(lief, frei), false, `${name}: ${frei}`);
  }
  assert.ok(lade('{"_h":1,"_h":2,"lieferanten":{"_a":1,"_a":2,"A":{"anzeigename":"Mustermann \\"A\\": {","ware":{"mail":"a","mail":"b"}},"B":{"anzeigename":"Astrella"}}}').has('astrella'));
});

test('Zweistelliger Name in den Stammdaten sperrt nicht, wenn er in der weiteren Liste steht', () => {
  const lief = alleLieferantenNamen(lieferantenOrdner({ stammdaten: '{"lieferanten":{"A":{"anzeigename":"QX"}}}', weitere: '{"namen":["QX"]}' }));
  assert.ok(lief.has('QX'));
});

test('Lieferantennamen in anderer Schreibweise: zusammengeschrieben, Trennzeichen, Umlaute, Firma davor, Zeilenumbruch', () => {
  const lief = alleLieferantenNamen(lieferantenOrdner({ stammdaten: '{"lieferanten":{"A":{"anzeigename":"Mustermann"},"B":{"anzeigename":"X-Bodo"},"C":{"anzeigename":"Müller-Lübbe"},"D":{"anzeigename":"Bärwerk"},"E":{"anzeigename":"Haelring"},"F":{"anzeigename":"Döhrwerk"},"G":{"anzeigename":"Boelring"}}}',
    weitere: '{"namen":["Nord Farben","Strauß","Testweberei GmbH & Co. KG","Astrella","QX"]}' }));
  const marke = satz => /\[Lieferant prüfen/.test(absichern(`Guten Tag,\n\n${satz}`, { lieferanten: lief }).text);
  for (const satz of ['Das ist Mustermannware.', 'Das ist Muster-Mann.', 'Das ist Muster\u2011Mann.', 'Das ist Firma-Mustermann.', 'Die Mustermann-Ware ist da.',
    'Das ist Nord-Farben.', 'Das ist Nordfarben.', 'Das ist Nord\u00a0Farben.', 'Das ist Nord\nFarben.', 'Das ist X Bodo.', 'Das ist XBodo.', 'Das ist X\u2013Bodo.',
    'Der Mueller-Luebbe Belag.', 'Der Müller Lübbe Belag.', 'Das ist Muellerluebbebelag.', 'Das ist Baerwerk.', 'Das ist Bärwerk.', 'Das ist Hälring.', 'Das ist Doehrwerk.', 'Das ist Bölring.', 'Das sind Mustermannteppichböden.', 'Das ist Mustermannvinyl.', 'Das ist Mustermanndesignbelag.', 'Das ist Mustermannteppichboden.', 'Das ist Strauss.', 'Das ist Strauß.', 'Das ist Testweberei.', 'Das ist Firma-QX.']) assert.equal(marke(satz), true, satz);
  for (const satz of ['Der Mustermantel passt.', 'Ein Muster, Mann und Frau.', 'Muster kann man bestellen.', 'Wir nehmen 4 x bodo.', 'Farben im Norden.', 'Die nordfarbenen Töne.',
    'Astrellarium besuchen.', 'Straussenfedern sind selten.', 'Das qx kennen wir nicht.', 'AQX und QXA sind keine Namen.', 'Der Teppich ist bestellt.']) assert.equal(marke(satz), false, satz);
});

test('Einzelner Buchstabe vorn: klein und mit Leerzeichen ist es kein Lieferantenname', () => {
  const lief = new Set(['z-plus', 'm-extra']);
  const marke = satz => /\[Lieferant prüfen/.test(absichern(`Guten Tag,\n\n${satz}`, { lieferanten: lief }).text);
  assert.equal(marke('Sie brauchen den Belag in m extra lang.'), false);
  assert.equal(marke('Das ist M Extra.'), true);
  assert.equal(marke('Das ist m-extra.'), true);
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
