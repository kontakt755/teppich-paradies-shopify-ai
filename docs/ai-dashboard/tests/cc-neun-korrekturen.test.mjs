// Neun kleine Korrekturen (Inhaber 25.12.2026, Rundgang vom 24.12.): Angebote nachfassen, Bestelltext und der Server-Teil der
// Ladenpost ("Rückgängig" beim Papierkorb, Rueckfrage vor "Ist angekommen"). Nur erfundene Daten, Postfach ist eine Attrappe.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KUNDE, fehlerVon, pruefstand, ruhe } from './_ladenpost-pruefstand.mjs';
import { viewKundenAngebote } from '../ansichten/kunden/angebote.mjs';
import { angebotKarte } from '../ansichten/einkauf/angebot-bestelltext.mjs';
import { kunden } from '../ansichten/kunden/gemeinsam.mjs';

const P1 = 'platz-kasse-0001';
const P2 = 'platz-lager-0002';
const lies = datei => fs.readFileSync(new URL(`../${datei}`, import.meta.url), 'utf8');

// ---------- Angebote nachfassen (1 bis 5) ----------
function angebote(vorgaenge) {
  const vorher = [kunden.lexware, kunden.angebote];
  try {
    kunden.angebote = { verfuegbar: false };
    kunden.lexware = { verfuegbar: true, stand: new Date().toISOString(), zeilen: [], vorgaenge, ausgeblendet: [], abgleich: { stand: new Date().toISOString(), mailAm: new Date().toISOString(), ohneAdresse: 2 } };
    return viewKundenAngebote();
  } finally { [kunden.lexware, kunden.angebote] = vorher; }
}
const V = { id: 'a1', nummer: 'AG900', kunde: 'Testkunde Eins', betrag: 100, waehrung: 'EUR', datum: '2026-12-01', alterTage: 24, weitere: [], status: 'offen', stufe: 'faellig', chance: null, nutzen: 1, email: 'kunde@example.com', telefon: null, url: null };

test('Angebote: lange Erklärung eingeklappt, Hinweise zur Erkennung darin, durchgehend „du“', () => {
  const html = angebote([V]);
  const klappe = /<details class="nachfass-erklaerung[^"]*">([\s\S]*?)<\/details>/.exec(html)?.[1] || '';
  assert.match(klappe, /So liest du die Liste, und was sie nicht sieht/);
  assert.match(klappe, /Was du hier vermerkst, ändert in Lexware nichts/);
  assert.match(klappe, /Die Liste erkennt Antworten nur/);
  assert.match(klappe, /Bei 2 Kunden fehlt die E-Mail-Adresse/);
  assert.match(html, /Hier steht, welcher Kunde heute dran ist und warum/);
  // Der vorbereitete Text an den Kunden (href) siezt weiter; geprueft wird, was der Mitarbeiter liest.
  assert.doesNotMatch(html.replace(/href="[^"]*"/g, ''), /\b(Sie|Ihr|Ihre|Ihnen)\b(?! erkennt)/);
});

test('Angebote: „In der Ladenpost suchen“ nur, wenn der Kunde geschrieben hat; Adresse, sonst Name', () => {
  assert.doesNotMatch(angebote([V]), /data-lexware-post/);
  const wartet = { ...V, stufe: 'wartet_auf_uns', kundeAm: '2026-12-20T09:00:00Z' };
  assert.match(angebote([wartet]), /<button type="button" class="btn btn-sm" data-lexware-post="kunde@example\.com">In der Ladenpost suchen<\/button>/);
  assert.match(angebote([{ ...wartet, email: null }]), /data-lexware-post="Testkunde Eins"/);
  assert.doesNotMatch(angebote([{ ...wartet, email: null, kunde: '' }]), /data-lexware-post/);
  assert.match(angebote([{ ...wartet, kundeQuelle: 'verkauf@' }]), /data-lexware-post/);
  assert.doesNotMatch(angebote([{ ...wartet, kundeQuelle: 'kontakt@' }]), /data-lexware-post/, 'dort sucht die Ladenpost nicht');
});

test('Angebote: Ergebnis-Knöpfe mit Rahmen; unter 1100 px stehen Knöpfe unter dem Text', () => {
  const html = angebote([V]);
  const knoepfe = [...html.matchAll(/<(?:button|select)[^>]*data-lexware-(?:nachfass|absage)=[^>]*>/g)].map(m => m[0]);
  assert.ok(knoepfe.length >= 4);
  assert.deepEqual(knoepfe.filter(k => /btn-ghost/.test(k)), []);
  assert.match(lies('stile/angebote-nachfassen.css'), /@media \(max-width: 1100px\) \{\s*\.row\.nachfass-zeile \{ grid-template-columns: 1fr; \}/);
});

// ---------- Bestelltext (6) ----------
test('Bestelltext: „TEILWEISE“ als Plakette in Warnfarbe, „vollständig“ ruhig; der unklare Satz ist weg', () => {
  const karte = ergebnis => angebotKarte({ nummer: 'AG901', kunde: 'Testkunde', datum: '2026-12-01', ergebnis, hinweise: [], unklar: [], bestellungen: [], bestand: [], leistungMitMaterial: [], arbeit: [] });
  assert.match(karte('teilweise'), /<span class="badge gap">TEILWEISE – Text ist unvollständig<\/span>/);
  assert.doesNotMatch(karte('vollstaendig'), /badge/);
  assert.doesNotMatch(lies('ansichten/einkauf/angebot-bestelltext.mjs'), /Lieferantenpost am Ende/);
});

// ---------- Ladenpost: "Rückgängig" beim Papierkorb (8) ----------
async function weggeworfen(s, wer = 'Person A', platz = P1) {
  s.kundenmail('m1', '09:00:00');
  const a = s.platz(wer, { platz });
  await a.uebersicht(); await a.oeffne('m1');
  s.stelle('10:01:00');
  const r = await s.post.verschieben({ id: 'm1', ziel: 'Papierkorb', wer, platz, klick: a.kunde.vorgang.klick });
  return { a, r };
}
const zurueck = (s, korb, wer = 'Person A', platz = P1) => s.post.verschieben({ aktion: 'rueckgaengig', korb, wer, platz });

test('Papierkorb rückgängig: Mail wieder im alten Ordner, „Erledigt“ zurückgenommen, Kunde wieder offen; gilt genau einmal', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  assert.equal(r.erledigt, true);
  assert.deepEqual(['id' in r, 'von' in r], [false, false], 'die Ansicht bekommt nur die Kennung');
  assert.equal(s.gespeichert().stand.art, 'erledigt');
  s.stelle('10:01:08');
  const z = await zurueck(s, r.rueck);
  assert.deepEqual([z.nach, z.zurueck, z.standBleibt], ['INBOX', true, undefined]);
  assert.deepEqual([...s.mails.values()].map(m => m.ordner), ['INBOX']);
  assert.equal(s.gespeichert().eintraege.length, 0);
  // Noch innerhalb der Minute (s.stand() stellt die Uhr vor): abgelehnt wird wegen des Einloesens, nicht wegen der Frist.
  const n = s.verschiebeAufrufe;
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 400);
  assert.equal(s.verschiebeAufrufe, n, 'kein zweites Verschieben');
  assert.equal((await s.stand()).art, 'neu');
});

test('Papierkorb rückgängig: nur die eigene Mail (Name, Platz, Kennung, eine Minute); sonst bleibt alles liegen', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  const n = s.verschiebeAufrufe;
  for (const versuch of [() => zurueck(s, r.rueck, 'Person B', P1), () => zurueck(s, r.rueck, 'Person A', P2), () => zurueck(s, 'erfunden'), () => zurueck(s, null)]) {
    const e = await fehlerVon(versuch());
    assert.equal(e?.status, 400);
    assert.match(e.message, /Liegt die Mail noch im Papierkorb/);
  }
  s.stelle('10:02:30');
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 400, 'nach einer Minute');
  assert.equal(s.verschiebeAufrufe, n);
  assert.equal([...s.mails.values()][0].ordner, 'Papierkorb');
});

test('Papierkorb rückgängig: hat ein Kollege inzwischen etwas eingetragen, kommt die Mail zurück und sein Stand bleibt', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  s.kundenmail('m2', '10:01:05');
  s.stelle('10:01:20');
  const b = s.platz('Person B', { platz: P2 });
  await b.oeffne('m2'); await b.klick('uebernehmen');
  s.stelle('10:01:40');
  const z = await zurueck(s, r.rueck);
  assert.equal(z.standBleibt, true);
  assert.deepEqual([s.gespeichert().wer, s.gespeichert().stand.art], ['Person B', 'wir']);
  assert.equal([...s.mails.values()].filter(m => m.ordner === 'INBOX').length, 2);
});

test('Papierkorb rückgängig: scheitert das Postfach, sagt es die Meldung und ein zweiter Versuch geht', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  const id = [...s.mails.keys()][0];
  const m = s.mails.get(id);
  Object.defineProperty(m, 'ordner', { get() { throw new Error('Verbindung weg'); }, configurable: true, enumerable: true });
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 503);
  assert.equal(s.gespeichert().stand.art, 'erledigt', 'nichts halb zurückgenommen');
  Object.defineProperty(m, 'ordner', { value: 'Papierkorb', writable: true, configurable: true, enumerable: true });
  s.mails.set(id, m);
  assert.equal((await zurueck(s, r.rueck)).zurueck, true);
});

test('Papierkorb rückgängig: ging nur die Bestätigung verloren, zieht der zweite Versuch den Stand nach und behauptet keinen Ordner', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  s.bestaetigungWeg = true;
  s.stelle('10:01:50');
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 503);
  assert.deepEqual([...s.mails.values()].map(m => m.ordner), ['INBOX']);
  assert.equal(s.gespeichert().stand.art, 'erledigt', 'unklar, ob sie zurück ist: noch nichts geändert');
  s.stelle('10:02:40'); // mehr als eine Minute nach dem Wegwerfen, weniger als eine nach der Störung
  const z = await zurueck(s, r.rueck);
  assert.deepEqual([z.nach, z.zurueck, z.standBleibt], [null, true, undefined]);
  assert.equal(s.gespeichert().eintraege.length, 0);
  assert.equal((await s.stand()).art, 'neu');
});

test('Papierkorb rückgängig: fehlt die Mail schon beim ersten Versuch, hat sie ein anderer bewegt: ablehnen, Stand bleibt', async () => {
  const s = pruefstand();
  const { r } = await weggeworfen(s);
  s.mails.clear();
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 404);
  assert.equal((await fehlerVon(zurueck(s, r.rueck)))?.status, 404);
  assert.equal(s.gespeichert().stand.art, 'erledigt');
});

test('Papierkorb: nennt der Mailserver keine neue Kennung, gibt es kein „Rückgängig“; „In Ordner legen“ bietet es nie an', async () => {
  const s = pruefstand();
  s.ohneKennung = true;
  assert.equal((await weggeworfen(s)).r.rueck, undefined);
  const t = pruefstand();
  t.kundenmail('m1', '09:00:00');
  assert.equal((await t.post.verschieben({ id: 'm1', ziel: 'Archiv', wer: 'Person A', platz: P1 })).rueck, undefined);
});

// ---------- Ladenpost: "Ist angekommen" und der Rueckruf eines Kollegen (9) ----------
async function unklarMitRueckruf({ rueckrufVon = 'Person A', platz = P1 } = {}) {
  const s = pruefstand();
  s.kundenmail('m1', '09:00:00');
  const a = s.platz(rueckrufVon, { platz });
  await a.oeffne('m1');
  s.stelle('10:01:00'); s.versandUnklar(); await fehlerVon(a.antworte('antwort-a-000001'));
  s.stelle('10:05:00'); await a.oeffne('m1'); await a.klick('rueckruf', { nachfassenAm: '2026-12-28' });
  s.stelle('10:10:00');
  return { s, a };
}

test('„Ist angekommen“ bei fremdem Rückruf: ohne Ja 409 und nichts geändert, mit Ja „Warten auf Kunde“', async () => {
  const { s } = await unklarMitRueckruf();
  const b = s.platz('Person B', { platz: P2 });
  await b.oeffne('m1');
  const vorher = JSON.stringify(s.gespeichert());
  const e = await fehlerVon(b.klick('versand-angekommen'));
  assert.equal(e?.status, 409);
  assert.equal(e.message, 'Für den 28.12. ist ein Rückruf vorgemerkt (Person A). Mit „Ist angekommen“ steht der Kunde stattdessen unter „Warten auf Kunde“.');
  assert.equal(JSON.stringify(s.gespeichert()), vorher);
  assert.equal((await s.post.kunde({ id: 'm1' })).vorgang.unklar.length, 1, 'der unklare Versand bleibt offen');
  const v = await b.klick('versand-angekommen', { bestaetigt: e.extra.rueckruf });
  assert.deepEqual([v.stand.art, v.wer, v.unklar], ['kunde', 'Person A', undefined]);
});

test('„Ist angekommen“: ein Ja gilt nur für den gezeigten Rückruf; verschiebt der Kollege ihn, wird neu gefragt', async () => {
  const { s, a } = await unklarMitRueckruf();
  const b = s.platz('Person B', { platz: P2 });
  await b.oeffne('m1');
  const e = await fehlerVon(b.klick('versand-angekommen'));
  await a.oeffne('m1'); await a.klick('rueckruf', { nachfassenAm: '2026-12-29' });
  s.stelle('10:11:00');
  const neu = await fehlerVon(b.klick('versand-angekommen', { bestaetigt: e.extra.rueckruf }));
  assert.equal(neu?.status, 409);
  assert.match(neu.message, /Für den 29\.12\./);
  assert.equal(s.gespeichert().nachfassenAm, '2026-12-29');
});

test('„Ist angekommen“ fragt nicht beim eigenen Rückruf und „Nicht angekommen“ nie; derselbe Name am anderen Platz fragt', async () => {
  const eigen = await unklarMitRueckruf();
  await eigen.a.oeffne('m1');
  assert.equal((await eigen.a.klick('versand-angekommen')).stand.art, 'kunde');
  const nicht = await unklarMitRueckruf();
  const b = nicht.s.platz('Person B', { platz: P2 }); await b.oeffne('m1');
  await b.klick('versand-nicht-angekommen');
  assert.deepEqual([nicht.s.gespeichert().stand.art, nicht.s.gespeichert().nachfassenAm], ['wir', '2026-12-28']);
  const gleich = await unklarMitRueckruf();
  const c = gleich.s.platz('Person A', { platz: P2 }); await c.oeffne('m1');
  assert.match((await fehlerVon(c.klick('versand-angekommen')))?.message || '', /Person A an einem anderen Platz/);
  await ruhe();
  assert.equal(gleich.s.gespeichert(KUNDE).nachfassenAm, '2026-12-28');
});
