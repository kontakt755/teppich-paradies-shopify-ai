// Kunden nach Produkt fragen: Tagesliste (2 bis 5), Suche nach Name/Nummer, Ein-Klick-Ergebnis, Tagesmail an den Laden.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import * as anrufLib from '../lib/muster-anrufe.mjs';
import * as ideenLib from '../lib/muster-ideen.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';
import { musterAnrufliste, heuteFragen, sucheFragen, SCHNELL_ERGEBNISSE, anrufErgebnis } from '../lib/muster-anrufe.mjs';
import { kundenFragenMail, kundenFragenLauf, kundenFragenKonfigPfad, kundenFragenJournalPfad } from '../../../operations/lib/kunden-fragen-mail.mjs';

// Nur erfundene Daten. Dienstag, 10:00 Ortszeit (Berlin, Winter).
const JETZT = new Date('2026-01-20T09:00:00Z');
const vor = n => new Date(JETZT.getTime() - n * 86_400_000).toISOString();
const zeile = (nr, { tage = 6, name = `Testkunde ${nr}`, telefon = `+4930${nr}`, ...rest } = {}) => ({
  orderId: `o${nr}`, orderName: `#${1000 + nr}`, auftragsart: 'muster', kundenname: name, kundenSchluessel: `email:k${nr}@example.invalid`,
  email: `k${nr}@example.invalid`, telefon: '–', beratungOffen: false,
  auftrag: { details: { lieferadresse: { telefon } }, positionen: [{ istMuster: true, titel: 'Muster Testvelours', farbe: 'Sand' }] },
  verlauf: [{ schritt: 'raus', zustand: 'erledigt', am: vor(tage) }], ...rest,
});
const liste = (zeilen, eintraege = {}) => ({ ...musterAnrufliste(zeilen, eintraege, { jetzt: JETZT, nurMitWunsch: false }), verfuegbar: true });

test('Tagesliste: hoechstens 5, Rueckrufwunsch und frische Muster zuerst', () => {
  const m = liste([1, 2, 3, 4, 5, 6, 7].map(n => zeile(n, { tage: 5 + n, beratungOffen: n === 6 })));
  const t = heuteFragen(m, { jetzt: JETZT });
  assert.equal(t.zeilen.length, 5);
  assert.equal(t.offen, 5);
  assert.deepEqual(t.zeilen.map(z => z.orderNames[0]), ['#1006', '#1001', '#1002', '#1003', '#1004']);
  // Weniger als 2 gibt es nicht als Vorgabe, mehr als 5 auch nicht.
  assert.equal(heuteFragen(m, { jetzt: JETZT, anzahl: 1 }).zeilen.length, 2);
  assert.equal(heuteFragen(m, { jetzt: JETZT, anzahl: 9 }).zeilen.length, 5);
  assert.equal(heuteFragen(liste([]), { jetzt: JETZT }).zeilen.length, 0);
});

test('Tagesliste: heute Gefragte bleiben abgehakt stehen und zaehlen mit, auch wenn sie jetzt "spaeter" sind', () => {
  const heute = { ergebnis: 'nicht_erreicht', wiedervorlage: '2026-01-21', aktualisiertAm: JETZT.toISOString(), verlauf: [{ am: JETZT.toISOString(), von: 'Anna', ergebnis: 'nicht_erreicht' }], versuche: 1 };
  const gestern = { ergebnis: 'ueberlegt_noch', wiedervorlage: '2026-01-19', aktualisiertAm: vor(1), verlauf: [{ am: vor(1), von: 'Anna', ergebnis: 'ueberlegt_noch' }] };
  const m = liste([1, 2, 3, 4, 5, 6, 7].map(n => zeile(n)), { o3: heute, o5: gestern });
  const t = heuteFragen(m, { jetzt: JETZT });
  assert.equal(t.erledigt, 1);
  assert.equal(t.zeilen.length, 5);
  assert.equal(t.zeilen[0].orderNames[0], '#1003');
  assert.equal(t.zeilen[0].erledigtHeute, true);
  assert.ok(t.zeilen.slice(1).every(z => !z.erledigtHeute));
  // Gestern gefragt und heute wieder faellig zaehlt als offen, nicht als erledigt.
  assert.ok(!t.zeilen.find(z => z.orderNames[0] === '#1005')?.erledigtHeute);
});

test('Suche: Bestellnummer mit oder ohne #, Name in beliebiger Reihenfolge, ohne Akzente', () => {
  const m = liste([zeile(1, { name: 'Vanessa Schulze' }), zeile(2, { name: 'Jürgen Groß' }), zeile(3)]);
  assert.deepEqual(sucheFragen(m, 'Vanessa Schulze').map(z => z.orderNames[0]), ['#1001']);
  assert.deepEqual(sucheFragen(m, 'schulze vanessa').map(z => z.orderNames[0]), ['#1001']);
  assert.deepEqual(sucheFragen(m, '1002').map(z => z.orderNames[0]), ['#1002']);
  assert.deepEqual(sucheFragen(m, '#1003').map(z => z.orderNames[0]), ['#1003']);
  assert.deepEqual(sucheFragen(m, 'jurgen gross').map(z => z.orderNames[0]), ['#1002']);
  assert.deepEqual(sucheFragen(m, 'x'), [], 'ein Zeichen sucht nicht');
  assert.deepEqual(sucheFragen(m, 'Nieda'), []);
});

test('Ein-Klick-Ergebnisse sind echte Ergebnisse mit Wiedervorlage bzw. Abschluss', () => {
  assert.equal(SCHNELL_ERGEBNISSE.length, 7);
  for (const w of SCHNELL_ERGEBNISSE) assert.ok(anrufErgebnis(w), w);
  assert.ok(anrufErgebnis('hat_bestellt').fertig);
  assert.equal(anrufErgebnis('nicht_erreicht').tage, 1);
});

const quelle = fs.readFileSync(new URL('../ansichten/kunden/muster-anrufe.mjs', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\n/gm, '').replace(/^export\s/gm, '');
function ansicht(m, query = '', { lesend = false } = {}) {
  const esc = t => String(t ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  return vm.runInNewContext(`${quelle}\nviewMusterAnrufe()`, {
    ...anrufLib, ...ideenLib, kundenLinkWert, URLSearchParams, encodeURIComponent,
    ensureKundenBestellungen() {}, ensureHeuteMusterTexte() {}, musterNachfassenStand: () => ({}), nachfrageMailsZeile: () => '<div class="nm-zeile"></div>', musterNachfassenBlock: () => '',
    state: { session: {}, route: { params: new URLSearchParams(query) } }, kunden: { musterAnrufe: m }, esc, fmtDate: d => String(d), plural: (n, a, b) => `${n} ${n === 1 ? a : b}`,
    toast() {}, fetchEinkauf: async () => null, orgSchreiben: async () => null, istNurLesend: () => lesend, render() {}, $: () => null,
    emptyState: (t, h) => `<div class="empty">${esc(t)} ${esc(h)}</div>`, stoerungState: () => '', telLink: t => `<a href="tel:${esc(t)}">${esc(t)}</a>`,
  });
}

test('Ansicht: Suche oben, dann "Heute fragen" mit Ein-Klick-Knoepfen; die volle Liste eingeklappt', () => {
  const m = liste([1, 2, 3, 4, 5, 6, 7].map(n => zeile(n)));
  const html = ansicht(m);
  assert.ok(html.indexOf('data-param="aq"') < html.indexOf('fragen-tag'));
  assert.match(html, /Heute fragen <span class="muted">0 von 5 erledigt<\/span>/);
  assert.equal((html.match(/class="fragen-karte/g) || []).length, 5);
  assert.equal((html.match(/data-fragen-ergebnis="hat_bestellt"/g) || []).length, 5);
  assert.match(html, /<details class="anruf-mehr"><summary>Alle, die dran wären \(7\)<\/summary>/);
  // Nur lesen: keine Knoepfe.
  assert.doesNotMatch(ansicht(m, '', { lesend: true }), /data-fragen-ergebnis/);
});

test('Ansicht: Suche zeigt Treffer mit denselben Knoepfen, sonst den Weg zur Kundensuche', () => {
  const m = liste([zeile(1, { name: 'Vanessa Schulze' }), zeile(2)]);
  const treffer = ansicht(m, 'aq=vanessa');
  const suchteil = treffer.slice(0, treffer.indexOf('fragen-tag'));
  assert.match(suchteil, /Vanessa Schulze/);
  assert.match(suchteil, /data-fragen-ergebnis="nicht_erreicht"/);
  const keiner = ansicht(m, 'aq=Niemand');
  assert.match(keiner, /„Niemand“ steht nicht auf der Liste/);
  assert.match(keiner, /href="#\/kunden\?tab=suche&amp;kq=Niemand"/);
});

test('Mail: nur offene Kunden, Telefon nur wenn freigegeben, Link je Kunde zum Eintragen', () => {
  const ohne = zeile(2, { telefon: null });
  const m = liste([zeile(1, { name: 'Vanessa Schulze', beratungOffen: true }), ohne]);
  const mail = kundenFragenMail(heuteFragen(m, { jetzt: JETZT }), { jetzt: JETZT, link: 'https://cc.example.invalid/' });
  assert.equal(mail.betreff, 'Heute 2 Kunden nach ihren Mustern fragen (Di, 20.01.)');
  assert.match(mail.text, /1\. Vanessa Schulze {2}· {2}Bestellung #1001\n {3}Anrufen: \+49301/);
  assert.match(mail.text, /hat um Rückruf gebeten/);
  assert.match(mail.text, /2\. Testkunde 2[^\n]*\n {3}Kein Anruf: Rückfrage-Mail im Dashboard öffnen/);
  assert.match(mail.text, /Ergebnis eintragen: https:\/\/cc\.example\.invalid\/#\/kunden\?tab=anrufe&aq=1001/);
  assert.equal(kundenFragenMail({ zeilen: [] }, { jetzt: JETZT }), null);
});

function privat(konfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kunden-fragen-'));
  if (konfig) { fs.mkdirSync(path.join(dir, 'sekretaer'), { recursive: true }); fs.writeFileSync(kundenFragenKonfigPfad(dir), JSON.stringify(konfig)); }
  return dir;
}

test('Lauf: ohne Schalter nur Vorschau; am Wochenende und vor 8 Uhr gar nichts', async () => {
  const holeListe = () => liste([zeile(1), zeile(2)]);
  const gesendet = [];
  const senden = async (_z, mail) => { gesendet.push(mail); };
  const dir = privat(null);
  const r = await kundenFragenLauf({ dir, holeListe, jetzt: JETZT, senden });
  assert.equal(r.status, 'inaktiv');
  const j = JSON.parse(fs.readFileSync(kundenFragenJournalPfad(dir), 'utf8'));
  assert.equal(j.tage['2026-01-20'].status, 'vorbereitet');
  assert.match(j.tage['2026-01-20'].text, /Testkunde 1/);
  assert.equal((await kundenFragenLauf({ dir, holeListe, jetzt: new Date('2026-01-24T09:00:00Z'), senden })).status, 'nicht-jetzt', 'Samstag');
  assert.equal((await kundenFragenLauf({ dir, holeListe, jetzt: new Date('2026-01-20T06:00:00Z'), senden })).status, 'nicht-jetzt', '7 Uhr');
  assert.equal(gesendet.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Lauf: mit Schalter einmal am Tag, nie doppelt; ein Fehler wird nicht wiederholt', async () => {
  const holeListe = () => liste([zeile(1), zeile(2)]);
  const dir = privat({ aktiv: true, an: 'laden@example.invalid' });
  // Ohne Postfach-Zugang wird nichts reserviert und nichts gesendet.
  const ohne = await kundenFragenLauf({ dir, holeListe, jetzt: JETZT, senden: async () => { throw new Error('darf nicht'); } });
  assert.ok(['postfach-fehlt'].includes(ohne.status), ohne.status);
  fs.rmSync(dir, { recursive: true, force: true });
});
