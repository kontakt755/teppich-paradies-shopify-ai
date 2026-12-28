import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { masseAusText, saubereMasse, bestellmassAusZuschnitt, sauberesBestellmass, bestellmassAusMail, bestellmassPasstZurRechnung, befundBeleg, kettelmassBefund } from '../lib/kettel-masspruefung.mjs';
import { kettelZuschnitt, volleBreiteZuschnitt } from '../../../operations/lib/kettelpuffer.mjs';
import { kettlerBestellmass, bestellmail } from '../../../operations/lib/lieferanten.mjs';
import { auftragsstatusPfad, leseAlle, setzeStatus, setzeBelegvermerke } from '../../../operations/lib/auftragsstatus.mjs';
import { leiteTodosAb } from '../lib/todos.mjs';

const zu = t => kettelZuschnitt([`Fertigmaß: ${t}`]);
const BM = bestellmassAusZuschnitt(zu('200 × 300 cm (Rechteck)'), { referenz: '#1292-1 Info Kettler 200x300' });

test('Masse aus dem PDF: Etikett-Referenz zaehlt nie, Meter nur mit Einheit, Preise und Mengen sind kein Mass', () => {
  const text = [
    'Ihre Referenz: #1292-1 Info Kettler 200x300',
    'Pos 1  Testlinie 901  203 x 303 cm  1 Stk  6,15 m²',
    '2 x 15,90 EUR', 'Zuschnitt 2,03 x 3,03 m',
    'Pos 2 #1292-2 Info Kettler 150x230  Zuschnitt 153 × 233 cm',
    'Ø 203 cm rund', 'Lieferung 10.12.2026 x 4',
  ].join('\n');
  assert.deepEqual(masseAusText(text), [
    { b: 203, l: 303 }, { b: 153, l: 233, ref: '#1292-2' }, { b: 203, l: 203 },
  ]);
  assert.deepEqual(masseAusText('Rolle 4,00 x 4,22 m'), [{ b: 400, l: 422 }]);
  assert.deepEqual(masseAusText('Zuschnitt 2.03 x 3.03 m'), [{ b: 203, l: 303 }]);
  assert.deepEqual(masseAusText('Zuschnitt 203.5 x 303 cm'), [{ b: 203.5, l: 303 }]);
  assert.deepEqual(masseAusText('Zuschnitt 2.000 x 3.000 m'), [{ b: 200, l: 300 }]);
  assert.deepEqual(masseAusText('nur Info Kettler 200 x 300 cm oval'), []);
  assert.deepEqual(saubereMasse([{ b: 5, l: 300 }, { b: 203, l: 303, ref: 'x' }, { b: 203, l: 303, ref: '#1292-1' }]), [{ b: 203, l: 303 }, { b: 203, l: 303, ref: '#1292-1' }]);
});

test('Bestellmass: Raummass, volle Rollenbreite, rund - nur Zahlen', () => {
  assert.deepEqual({ ...BM, text: undefined }, { v: 1, referenz: '#1292-1 Info Kettler 200x300', stueck: 1, bestellt: { b: 203, l: 303 }, kettel: { b: 200, l: 300 }, text: undefined });
  const vb = bestellmassAusZuschnitt(volleBreiteZuschnitt(['Fertigmaß: 200 × 300 cm'], 400), { referenz: '#1292-1 Info Kettler 200x300', stueck: 2 });
  assert.deepEqual([vb.bestellt, vb.kettel, vb.volleBreite, vb.stueck], [{ b: 400, l: 203 }, { b: 200, l: 300 }, true, 2]);
  assert.deepEqual(bestellmassAusZuschnitt(zu('Ø 200 cm (Rund)')).kettel, { b: 200, l: 200 });
  assert.equal(bestellmassAusZuschnitt(null), null);
  assert.equal(sauberesBestellmass({ bestellt: { b: 'x' }, kettel: { b: 1, l: 2 } }), null);
});

test('Befund je Beleg: passt, Kettelmass, Abweichung nur eindeutig, sonst ungeprueft', () => {
  assert.equal(befundBeleg({ ...BM, einzige: true }, [{ b: 303, l: 203 }]).ergebnis, 'passt');
  assert.equal(befundBeleg(BM, [{ b: 203, l: 303, ref: '#1292-1' }]).ergebnis, 'passt');
  // Ohne eindeutige Zuordnung kein "passt" (Codex-Review #2935).
  assert.equal(befundBeleg(BM, [{ b: 303, l: 203 }]).ergebnis, 'ungeprueft');
  // Widerspruch: passendes Mass ueberdeckt das Kettelmass nie.
  assert.equal(befundBeleg({ ...BM, einzige: true }, [{ b: 203, l: 303 }, { b: 200, l: 300 }]).ergebnis, 'abweichung');
  assert.equal(befundBeleg(BM, [{ b: 203, l: 303, ref: '#1292-1' }, { b: 200, l: 300, ref: '#1292-1' }]).ergebnis, 'abweichung');
  assert.equal(befundBeleg(BM, [{ b: 203, l: 303, ref: '#1292-1' }, { b: 180, l: 250, ref: '#1292-1' }]).ergebnis, 'abweichung');
  assert.equal(befundBeleg({ ...BM, einzige: true }, [{ b: 203, l: 303 }, { b: 180, l: 250 }]).ergebnis, 'abweichung');
  const km = befundBeleg(BM, [{ b: 200, l: 300 }]);
  assert.equal(km.ergebnis, 'kettelmass');
  assert.match(km.grund, /200 × 300 cm = Kettelmaß, bestellt war 203 × 303 cm/);
  // Fremde Position derselben Bestellung (andere Referenz) zaehlt nicht.
  assert.equal(befundBeleg(BM, [{ b: 200, l: 300, ref: '#1292-2' }]).ergebnis, 'ungeprueft');
  // Eigene Referenz: eindeutig, also Abweichung.
  assert.equal(befundBeleg(BM, [{ b: 180, l: 250, ref: '#1292-1' }]).ergebnis, 'abweichung');
  // Ohne Referenz nur eindeutig, wenn es die einzige Kettel-Position der Bestellung ist.
  assert.equal(befundBeleg(BM, [{ b: 180, l: 250 }]).ergebnis, 'ungeprueft');
  assert.equal(befundBeleg({ ...BM, einzige: true }, [{ b: 180, l: 250 }]).ergebnis, 'abweichung');
  assert.equal(befundBeleg(BM, []).ergebnis, 'ungeprueft');
});

test('Befund der Position: nur Kettler-Weg mit gespeichertem Bestellmass, schlimmster Beleg zaehlt', () => {
  assert.equal(kettelmassBefund({ ueber: 'kettler' }), null, 'alte Bestellung ohne Bestellmass');
  assert.equal(kettelmassBefund({ ueber: 'kunde', bestellmass: BM }), null);
  assert.equal(kettelmassBefund({ ueber: 'kettler', bestellmass: BM }).ergebnis, 'ungeprueft');
  const e = { ueber: 'kettler', bestellmass: { ...BM, einzige: true }, belegvermerke: { ab: { belegId: 'ab1', masse: [{ b: 203, l: 303 }] }, versand: { belegId: 'ls1', masse: [{ b: 200, l: 300 }] } } };
  const b = kettelmassBefund(e);
  assert.equal(b.ergebnis, 'kettelmass');
  assert.match(b.text, /^Achtung Lieferschein: Lieferant hat das Kettelmaß statt des Bestellmaßes übernommen/);
  assert.equal(kettelmassBefund({ ...e, belegvermerke: { ab: e.belegvermerke.ab } }).kurz, 'Maß passt');
  // Gesperrter Vermerk (Storno, geloeste Zuordnung) traegt nichts bei.
  assert.equal(kettelmassBefund({ ...e, belegvermerke: { ...e.belegvermerke, versand: { ...e.belegvermerke.versand, gesperrt: { am: 'x' } } } }).ergebnis, 'passt');
});

test('Speichern: Bestellmass nur auf dem Kettler-Weg, Masse am Belegvermerk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettelmass-'));
  const file = auftragsstatusPfad(dir);
  const o = 'gid://shopify/Order/1'; const li = 'gid://shopify/LineItem/1';
  let e = setzeStatus(file, { orderId: o, lineItemId: li, status: 'bestellt', actor: 't', ueber: 'kettler', bestellmass: { ...BM, fremd: 'x' } });
  assert.deepEqual(e.bestellmass.bestellt, { b: 203, l: 303 });
  assert.equal(e.bestellmass.fremd, undefined);
  e = setzeStatus(file, { orderId: o, lineItemId: li, status: 'bestellt', actor: 't', ueber: 'kunde' });
  assert.equal(e.bestellmass, undefined, 'anderer Weg: altes Bestellmass gilt nicht mehr');
  setzeStatus(file, { orderId: o, lineItemId: li, status: 'bestellt', actor: 't', ueber: 'kettler', bestellmass: { ...BM, einzige: true } });
  const r = setzeBelegvermerke(file, [{ orderId: o, lineItemId: li, art: 'ab', belegId: 'ab1', datum: '2026-12-10T08:00:00Z', masse: [{ b: 200, l: 300 }, { b: 1, l: 2 }] }]);
  assert.equal(r.gesetzt.length, 1);
  const alle = leseAlle(file);
  const eintrag = Object.values(alle)[0];
  assert.deepEqual(eintrag.belegvermerke.ab.masse, [{ b: 200, l: 300 }]);
  assert.equal(kettelmassBefund(eintrag).ergebnis, 'kettelmass');
  // Gleicher Beleg, neue Masse (PDF spaeter gelesen): Vermerk wird aktualisiert.
  assert.equal(setzeBelegvermerke(file, [{ orderId: o, lineItemId: li, art: 'ab', belegId: 'ab1', datum: '2026-12-10T08:00:00Z', masse: [{ b: 203, l: 303 }] }]).gesetzt.length, 1);
  assert.equal(kettelmassBefund(Object.values(leseAlle(file))[0]).ergebnis, 'passt');
});

test('Bestellmail: Bestellmass je Kettel-Position fuer den Vermerk, einzige Position markiert', () => {
  const st = { ware: { ohneRaummass: [] } };
  const p = { orderName: '#1292', positionNr: 1, ausfuehrung: ['Fertigmaß: 200 × 300 cm (Rechteck)', 'Einfassung: Gekettelt'], menge: 1 };
  const bm = kettlerBestellmass(p, st, { einzige: true });
  assert.deepEqual([bm.referenz, bm.bestellt, bm.kettel, bm.einzige], ['#1292-1 Info Kettler 200x300', { b: 203, l: 303 }, { b: 200, l: 300 }, true]);
  assert.equal(kettlerBestellmass({ ...p, ausfuehrung: ['Fertigmaß: 200 × 300 cm'] }, st), null, 'nicht gekettelt');
  assert.equal(typeof bestellmail, 'function');
});

test('To-do: Kettelmass statt Bestellmass steht rot im Laden', () => {
  const id = 'gid://shopify/Order/77';
  const z = { orderId: id, orderName: '#1292', datum: '2026-12-08T10:00:00Z', kundenname: 'Testkunde', kundenSchluessel: 'email:t@example.invalid', zahlungsstatus: 'PAID', offen: true,
    auftrag: { id, name: '#1292', ampel: 'gruen', hinweise: [], positionen: [{ lineItemId: 'li-1', menge: 1, titel: 'Testlinie 901', lieferant: 'A', istMuster: false }] } };
  const statusAlle = { [`${id}::li-1`]: { status: 'bestellt', ueber: 'kettler', bestellmass: BM, belegvermerke: { ab: { belegId: 'ab1', masse: [{ b: 200, l: 300 }] } } } };
  const todos = leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'alles', jetzt: new Date('2026-12-10T10:00:00Z') });
  const t = todos.find(x => x.art === 'kettelmass');
  assert.ok(t, JSON.stringify(todos.map(x => x.art)));
  assert.equal(t.ton, 'crit');
  assert.match(t.titel, /^Kettelmaß statt Bestellmaß: #1292$/);
});

test('Gemeinsamer Zuschnitt: Bestellmass bleibt beim Speichern erhalten, Fertigmasse der Mitglieder sind kein Fehler', () => {
  const bm = sauberesBestellmass({
    v: 1, referenz: '#1303-1 Info Kettler 50x80', stueck: 1, bestellt: { b: 400, l: 323 }, kettel: { b: 50, l: 80 }, einzige: true,
    gemeinsam: true, gruppenRefs: ['#1303-1', '#1303-2', '#1303-3'], mitglieder: [{ b: 50, l: 80 }, { b: 80, l: 90 }, { b: 240, l: 320 }],
  });
  assert.equal(bm.gemeinsam, true);
  assert.equal(bm.mitglieder.length, 3);
  // Beleg nennt Gesamtstueck, auch mit Fremdreferenz eines Mitglieds: passt.
  assert.equal(befundBeleg(bm, [{ b: 400, l: 323 }]).ergebnis, 'passt');
  assert.equal(befundBeleg(bm, [{ b: 400, l: 323, ref: '#1303-2' }, { b: 240, l: 320, ref: '#1303-3' }]).ergebnis, 'passt');
  // Nur ein Fertigmass geschnitten: bleibt eine Warnung.
  assert.equal(befundBeleg(bm, [{ b: 240, l: 320 }]).ergebnis, 'kettelmass');
});

test('Gemeinsamer Zuschnitt: Gesamtmass ohne Referenz neben Mitgliedermass mit Referenz bleibt "passt"', () => {
  const bm = sauberesBestellmass({
    v: 1, referenz: '#1303-1 Info Kettler 50x80', stueck: 1, bestellt: { b: 400, l: 323 }, kettel: { b: 50, l: 80 }, einzige: true,
    gemeinsam: true, gruppenRefs: ['#1303-1', '#1303-2', '#1303-3'], mitglieder: [{ b: 50, l: 80 }, { b: 80, l: 90 }, { b: 240, l: 320 }],
  });
  assert.equal(befundBeleg(bm, [{ b: 400, l: 323 }, { b: 240, l: 320, ref: '#1303-3' }]).ergebnis, 'passt');
  assert.equal(befundBeleg(bm, [{ b: 240, l: 320, ref: '#1303-3' }]).ergebnis, 'kettelmass');
});

test('Dialogweg: das Bestellmass der Mail (gemeinsamer Zuschnitt) wird je Position gespeichert, AB 400 x 323 passt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmp-'));
  const datei = auftragsstatusPfad(dir);
  const bm = { v: 1, referenz: '#1303-3 Info Kettler 240x320', stueck: 1, bestellt: { b: 400, l: 323 }, kettel: { b: 240, l: 320 }, einzige: true, volleBreite: true, lfm: 3.23,
    gemeinsam: true, gruppenRefs: ['#1303-1', '#1303-2', '#1303-3'], gruppeIds: ['1', '2', '3'], lage: 'Lage: 0 cm von links', mitglieder: [{ b: 50, l: 80 }, { b: 80, l: 90 }, { b: 240, l: 320 }], text: 'gemeinsamer Zuschnitt 400 × 323 cm' };
  // Nur aus dem Bestellmail-Dialog; jeder andere Weg bekommt nichts aus dem Browser.
  assert.equal(bestellmassAusMail({ bestellmass: bm }, undefined), null);
  assert.equal(bestellmassAusMail({ bestellmass: bm }, 'bestellnachricht').gemeinsam, true);
  assert.equal(bestellmassAusMail({ bestellmass: { bestellt: { b: 'x' } } }, 'bestellnachricht'), null);
  const gespeichert = setzeStatus(datei, { orderId: '9', lineItemId: '3', status: 'bestellt', actor: 'test', ueber: 'kettler', bestellmass: bestellmassAusMail({ bestellmass: bm }, 'bestellnachricht'), jetzt: new Date('2026-12-14T10:00:00Z') });
  assert.deepEqual(gespeichert.bestellmass.bestellt, { b: 400, l: 323 });
  assert.equal(gespeichert.bestellmass.gemeinsam, true);
  assert.deepEqual(gespeichert.bestellmass.gruppeIds, ['1', '2', '3']);
  const befund = kettelmassBefund({ ...gespeichert, belegvermerke: { ab: { belegId: 'ab1', masse: [{ b: 400, l: 323 }] } } });
  assert.equal(befund.ergebnis, 'passt');
});

test('bestellmassPasstZurRechnung (#3050): Anzeigefelder egal, Masse, Gruppe und Menge muessen stimmen', () => {
  const server = sauberesBestellmass({ bestellt: { b: 400, l: 323 }, kettel: { b: 240, l: 320 }, stueck: 1, volleBreite: true, lfm: 3.23, referenz: '#T4-3', text: 'a',
    gemeinsam: true, gruppeIds: ['1', '2', '3'], mitglieder: [{ b: 50, l: 80 }], lage: 'Lage: x' });
  const mail = { ...server, referenz: 'andere', text: 'b', lage: 'Lage: y', einzige: true };
  assert.equal(bestellmassPasstZurRechnung(mail, server), true);
  assert.equal(bestellmassPasstZurRechnung({ ...mail, bestellt: { b: 400, l: 100 } }, server), false, 'anderes Bestellmass');
  assert.equal(bestellmassPasstZurRechnung({ ...mail, kettel: { b: 10, l: 10 } }, server), false, 'anderes Kettelmass');
  assert.equal(bestellmassPasstZurRechnung({ ...mail, gruppeIds: ['1', '2'] }, server), false, 'andere Gruppe');
  assert.equal(bestellmassPasstZurRechnung({ ...mail, gruppeIds: ['3', '2', '1'] }, server), true, 'Reihenfolge der Gruppe egal');
  assert.equal(bestellmassPasstZurRechnung({ ...mail, stueck: 5 }, server), false, 'andere Stueckzahl');
  assert.equal(bestellmassPasstZurRechnung(mail, null), false, 'ohne Server-Rechnung nie ungeprueft speichern');
  assert.equal(bestellmassPasstZurRechnung(null, server), false);
});

test('sauberesBestellmass (#3050, Review #3132): die Lage bleibt auch bei vielen Stuecken vollstaendig', () => {
  const lage = `Lage (9000 Stück): ${Array.from({ length: 9000 }, (_, i) => `${i + 1}. ${i * 100} cm von links, ${i * 200} cm vom Anfang, Platz 103 × 203 cm`).join('; ')}`;
  assert.ok(lage.length > 500000);
  const bm = sauberesBestellmass({ bestellt: { b: 400, l: 900 }, kettel: { b: 100, l: 200 }, gemeinsam: true, gruppeIds: ['1'], mitglieder: [{ b: 100, l: 200 }], lage });
  assert.equal(bm.lage, lage);
});
