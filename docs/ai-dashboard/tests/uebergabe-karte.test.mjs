// Karte "Seit gestern" mit Feierabend-Uebergabe (bausteine/uebergabe.mjs) und Zeile "Kundenanliegen".
// Nur erfundene Daten. localStorage ist eine Attrappe im Speicher.
import test from 'node:test';
import assert from 'node:assert/strict';

const ablage = new Map();
globalThis.localStorage = { getItem: k => (ablage.has(k) ? ablage.get(k) : null), setItem: (k, v) => ablage.set(k, String(v)), removeItem: k => ablage.delete(k) };

const { state } = await import('../kern/zustand.mjs');
const { seitGesternKarte, ueb, entwurfLesen, entwurfSchreiben, entwurfLoeschen, uebergabeEingabe, offeneUebergaben, ABFRAGE_MS } = await import('../bausteine/uebergabe.mjs');
const { kundenanliegen } = await import('../lib/kundenanliegen.mjs');
const { kundenanliegenZeile } = await import('../ansichten/heute/kundenanliegen.mjs');

const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const UEBERGABE = { id: 'u1', tag: heute, teile: [{ wer: 'Person A', am: new Date().toISOString(), text: 'Testkunde ruft wegen Liefertermin an', stand: { erledigt: ['Bestellschritte gesetzt: 2'], offen: [], rot: [] } }] };
const zeile = i => ({ art: 'bestellung', ton: '', href: `#/kunden?tab=bestellungen&bq=%23T${i}`, titel: `Neue Bestellung #T${i}`, kontext: 'bezahlt · Ware' });
const daten = (extra = {}) => ({ verfuegbar: true, personen: ['Person A', 'Person B'], uebergaben: [], uebergabeStand: { erledigt: [], offen: [], rot: [] }, seitGestern: { seit: new Date().toISOString(), durchUebergabe: false, zeilen: [], weitere: 0 }, ...extra });

function zuruecksetzen({ rolle = 'mitarbeiter', frisch = [] } = {}) {
  ablage.clear();
  state.session = { benutzer: { name: 'Mona', rolle } };
  Object.assign(ueb, { frisch: { verfuegbar: true, uebergaben: frisch, am: Date.now() }, formOffen: false, formStand: null, wer: null });
}

test('Abfrage der Uebergaben hoechstens alle 60 Sekunden (zweiter Platz)', () => {
  assert.ok(ABFRAGE_MS <= 60000);
});

test('leerer Tag: ruhiger Satz, Knopf Feierabend-Übergabe', () => {
  zuruecksetzen();
  const html = seitGesternKarte(daten());
  assert.match(html, /Seit gestern ist nichts Neues dazugekommen\./);
  assert.match(html, /data-uebergabe-neu>Feierabend-Übergabe</);
});

test('Uebergabe zuerst, mit Name, Text und "Gelesen"; danach hoechstens 5 Zeilen insgesamt, Rest als Zahl', () => {
  zuruecksetzen({ frisch: [UEBERGABE] });
  const html = seitGesternKarte(daten({ seitGestern: { seit: new Date().toISOString(), zeilen: [1, 2, 3, 4, 5].map(zeile), weitere: 2 } }));
  assert.ok(html.indexOf('Übergabe von Person A') < html.indexOf('Neue Bestellung #T1'));
  assert.match(html, /Testkunde ruft wegen Liefertermin an/);
  assert.match(html, /data-uebergabe-gelesen="u1">Gelesen</);
  assert.equal((html.match(/class="sg-zeile/g) || []).length, 5);
  assert.match(html, />3 weitere – alle ansehen</, '2 vom Server + 1 verdraengt');
  assert.match(html, /href="#\/kunden\?tab=bestellungen&amp;bq=%23T1"/, 'jede Zeile fuehrt zum Vorgang');
});

test('zweiter Platz: die minuetliche Abfrage gewinnt ueber die aeltere Uebersicht', () => {
  zuruecksetzen({ frisch: [UEBERGABE] });
  assert.deepEqual(offeneUebergaben(daten({ uebergaben: [] })).map(u => u.id), ['u1']);
  ueb.frisch = null;
  assert.deepEqual(offeneUebergaben(daten({ uebergaben: [UEBERGABE] })).map(u => u.id), ['u1']);
});

test('Rolle "lesen": sieht Uebergabe und Zeilen, aber keine Knoepfe', () => {
  zuruecksetzen({ rolle: 'lesen', frisch: [UEBERGABE] });
  const html = seitGesternKarte(daten());
  assert.match(html, /Übergabe von Person A/);
  assert.doesNotMatch(html, /data-uebergabe-gelesen|data-uebergabe-neu/);
});

test('Formular: Stand, Namen als grosse Knoepfe, Feld "Für morgen"; eigene Uebergabe von heute wird geaendert statt verdoppelt', () => {
  zuruecksetzen({ frisch: [UEBERGABE] });
  ueb.formOffen = true;
  ueb.wer = 'Person A';
  const html = seitGesternKarte(daten({ uebergabeStand: { erledigt: ['Versand gebucht: 3 (Mona)'], offen: ['Person B: 1 Eintrag – Rückruf'], rot: ['Rückruf · Testkunde: Beratung'] } }));
  assert.match(html, /Heute erledigt[\s\S]*Versand gebucht: 3/);
  assert.match(html, /Offen – wer kümmert sich[\s\S]*Person B: 1 Eintrag/);
  assert.match(html, /Rot geblieben[\s\S]*Rückruf · Testkunde/);
  assert.match(html, /value="Person A" checked/);
  assert.match(html, /value="Mona"/, 'angemeldete Person steht mit in der Auswahl');
  assert.match(html, />Testkunde ruft wegen Liefertermin an<\/textarea>/, 'eigener Text von heute vorbelegt');
  assert.match(html, new RegExp(`name="basis" value="${UEBERGABE.teile[0].am}"`));
  assert.match(html, />Übergabe ändern</);
  assert.doesNotMatch(html, /data-uebergabe-neu/, 'Knopf weg, solange das Formular offen ist');
});

test('Formular verschiebt sich nicht, wenn die Uebersicht im Hintergrund neu kommt (Stand vom Oeffnen bleibt)', () => {
  zuruecksetzen();
  ueb.formOffen = true;
  const vorher = seitGesternKarte(daten({ uebergabeStand: { erledigt: ['Versand gebucht: 1'], offen: [], rot: [] } }));
  const nachher = seitGesternKarte(daten({ uebergabeStand: { erledigt: ['Versand gebucht: 1', 'Bestellt: 2', 'Rückruf erledigt: 1'], offen: ['Person B: 3 Einträge'], rot: ['Mail · Testkunde'] } }));
  const formTeil = h => h.slice(h.indexOf('<form'), h.indexOf('</form>'));
  assert.equal(formTeil(nachher), formTeil(vorher), 'Formular bleibt gleich hoch, der Klick auf Speichern trifft');
  assert.doesNotMatch(nachher, /Bestellt: 2/);
});

test('Neuladen mitten im Tippen: der Text "Für morgen" kommt aus dem Entwurf zurueck', () => {
  zuruecksetzen();
  ueb.formOffen = true;
  ueb.wer = 'Person B';
  // Tippen: das input-Ereignis merkt den Text.
  assert.equal(uebergabeEingabe({ target: { matches: s => s === '[data-uebergabe-text]', value: 'Rolle 4 m für Testkunde liegt bereit' } }), true);
  // "Neuladen": Modulzustand weg, nur der Browser-Speicher bleibt.
  Object.assign(ueb, { formOffen: true, wer: null });
  const html = seitGesternKarte(daten());
  assert.match(html, />Rolle 4 m für Testkunde liegt bereit<\/textarea>/);
  assert.equal(entwurfLesen(), 'Rolle 4 m für Testkunde liegt bereit');
  entwurfLoeschen();
  assert.equal(entwurfLesen(), null);
});

test('Entwurf von gestern gilt heute nicht mehr', () => {
  zuruecksetzen();
  entwurfSchreiben('alter Text', globalThis.localStorage, new Date(Date.now() - 2 * 864e5));
  assert.equal(entwurfLesen(), null);
});

test('Kundenanliegen: Zahlen mit Sprung in die Liste, 0 faellt weg, Laden heisst "…", nichts offen wird gesagt', () => {
  const jetzt = new Date('2026-12-23T10:00:00Z');
  const anliegen = kundenanliegen({
    rueckrufe: { verfuegbar: true, zeilen: [{ orderId: 'o1', status: 'offen', datum: '2026-12-20T10:00:00Z' }, { orderId: 'o2', status: 'erledigt' }, { orderId: 'o3', status: 'angerufen', wiedervorlage: '2026-12-30' }] },
    belege: { verfuegbar: true, abweichungen: [{ art: 'storno', orderName: '#9001' }, { art: 'ab_pruefen', orderName: '#9002' }] },
    todos: [{ art: 'muster_gesperrt' }, { art: 'muster_gesperrt' }, { art: 'bestellen' }],
    serviceanfragen: { eintraege: [{ id: 's1', status: 'neu' }, { id: 's2', status: 'neu', name: 'TEST Probe' }, { id: 's3', status: 'kontaktiert' }] },
  }, { jetzt });
  assert.deepEqual(anliegen.map(a => [a.id, a.n]), [['rueckrufe', 1], ['storno', 1], ['muster', 2], ['anfragen', 1]]);
  const html = kundenanliegenZeile(anliegen);
  assert.match(html, /href="#\/kunden\?tab=rueckrufe"[^>]*>1 Rückruf</);
  assert.match(html, /href="#\/kunden\?tab=bestellungen&amp;bfilter=alle&amp;bq=%239001"[^>]*>1 Storno vom Lieferanten</);
  assert.match(html, /href="#\/kunden\?tab=muster&amp;mpbereich=klaeren"[^>]*>2 Muster nicht lieferbar</);
  assert.match(html, /href="#\/kunden\?tab=service"[^>]*>1 neue Verlegeanfrage</);

  const ohneBelege = kundenanliegen({ rueckrufe: null, belege: undefined, todos: null, serviceanfragen: null }, { jetzt });
  assert.deepEqual(ohneBelege.map(a => a.id), ['rueckrufe', 'muster', 'anfragen'], 'wer Belege nicht sehen darf, bekommt keine Storno-Zahl');
  assert.match(kundenanliegenZeile(ohneBelege), /wird geladen …/);
  assert.match(kundenanliegenZeile(kundenanliegen({ rueckrufe: { verfuegbar: true, zeilen: [] }, todos: [], serviceanfragen: { eintraege: [] } }, { jetzt })), /nichts offen/);
});

test('Storno vom Lieferanten fuehrt in die Bestellliste, die ihn zeigt - nie auf den entfernten Reiter "Belege"', () => {
  const link = (...namen) => kundenanliegen({ belege: { verfuegbar: true, abweichungen: namen.map(orderName => ({ art: 'storno', orderName })) } }).find(a => a.id === 'storno').href;
  const eine = '#/kunden?tab=bestellungen&bfilter=alle&bq=%239001';
  assert.equal(link('#9001'), eine);
  assert.equal(link('#9001', '#9001'), eine, 'zwei Mails zu einer Bestellung');
  // gezaehlt werden Bestellungen wie in der Liste, nicht Mails
  const n = (...ids) => kundenanliegen({ belege: { verfuegbar: true, abweichungen: ids.map(orderId => ({ art: 'storno', orderId })) } }).find(a => a.id === 'storno').n;
  assert.deepEqual([n('o1', 'o1'), n('o1', 'o2'), n()], [1, 2, 0]);
  // Storno-Mails ohne Bestellung zaehlen mit und fuehren in die Liste, wo ihr Abschnitt steht
  const mit = (stufen, ...ids) => kundenanliegen({ belege: { verfuegbar: true, belege: stufen.map(stufe => ({ art: 'storno', zuordnung: { stufe } })),
    abweichungen: ids.map(orderId => ({ art: 'storno', orderId, orderName: '#9001' })) } }).find(a => a.id === 'storno');
  assert.deepEqual([mit(['keine', 'vorschlag', 'kein_shop', 'sicher']).n, mit(['keine'], 'o1').n], [2, 2]);
  assert.equal(mit(['keine'], 'o1').href, '#/kunden?tab=bestellungen', 'nicht nur die eine Bestellung');
  assert.equal(mit(['sicher'], 'o1').href, eine);
  // mehrere Bestellungen oder keine Nummer: die Liste, Dringendes steht dort oben
  for (const l of [link('#9001', '#9002'), link(undefined), link('#9001', undefined), link()]) assert.equal(l, '#/kunden?tab=bestellungen');
});
