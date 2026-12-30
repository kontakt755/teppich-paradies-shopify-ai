import test from 'node:test';
import assert from 'node:assert/strict';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';
import {
  leiteTodosAb, zaehleTodos, werWartet, sichtFuer, sortiereTodos, tonNachAlter, alterText, tageSeit,
  tailscaleHinweis, speicherHinweis,
} from '../lib/todos.mjs';

// Nur erfundene Daten: Testkunden und Lieferanten-Pseudonyme.
const JETZT = new Date('2026-10-01T10:00:00');
const vorTagen = n => new Date(JETZT.getTime() - n * 86400000).toISOString();

let lfd = 0;
function zeile({ name = 'Testkunde', tage = 0, bezahlt = 'PAID', ampel = 'gruen', hinweise = [], positionen = [{}], test: istTest = false, storniert = false, offen = true } = {}) {
  lfd += 1;
  const id = `gid://shopify/Order/${lfd}`;
  return {
    orderId: id, orderName: `#T${lfd}`, datum: vorTagen(tage), kundenname: name, kundenSchluessel: `email:kunde${lfd}@example.invalid`,
    zahlungsstatus: bezahlt, testbestellung: istTest, storniert, offen,
    auftrag: {
      id, name: `#T${lfd}`, ampel, hinweise,
      positionen: positionen.map((p, i) => ({ lineItemId: `li-${lfd}-${i}`, menge: 1, titel: 'Testboden Eiche', kundenmenge: '12 m²', lieferant: 'A', istMuster: false, ...p })),
    },
  };
}
const stand = (z, i, eintrag) => ({ [`${z.orderId}::${z.auftrag.positionen[i].lineItemId}`]: eintrag });
const arten = todos => todos.map(t => t.art);

test('Alter, Ton und Text', () => {
  assert.equal(tageSeit(vorTagen(3), JETZT), 3);
  assert.equal(tageSeit(null, JETZT), null);
  assert.equal(tageSeit('kein Datum', JETZT), null);
  assert.deepEqual([0, 6, 7, 13, 14, 30].map(t => tonNachAlter(t)), ['', '', 'warn', 'warn', 'crit', 'crit']);
  assert.equal(tonNachAlter(null), '');
  assert.deepEqual([0, 1, 5].map(alterText), ['heute', '1 Tag', '5 Tage']);
});

test('Sortierung: rot vor gelb vor normal, darin das Aelteste zuerst, sonst Eingangsreihenfolge', () => {
  const liste = [
    { id: 'n-jung', ton: '', alterTage: 1 }, { id: 'w', ton: 'warn', alterTage: 2 }, { id: 'c-jung', ton: 'crit', alterTage: 1 },
    { id: 'n-alt', ton: '', alterTage: 9 }, { id: 'c-alt', ton: 'crit', alterTage: 20 }, { id: 'n-ohne', ton: '', alterTage: null },
    { id: 'n-alt-2', ton: '', alterTage: 9 },
  ];
  assert.deepEqual(sortiereTodos(liste).map(t => t.id), ['c-alt', 'c-jung', 'w', 'n-alt', 'n-alt-2', 'n-jung', 'n-ohne']);
});

test('bezahlt und noch nicht bestellt: Ware je Bestellung, Muster je Lieferant', () => {
  const a = zeile({ name: 'Kunde Eins', tage: 1 });
  const b = zeile({ name: 'Kunde Zwei', tage: 4, positionen: [{}, { lieferant: 'B', istMuster: true, titel: 'Muster: Testvelours' }] });
  const todos = leiteTodosAb({ bestellzeilen: [a, b] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['bestellen', 'bestellen', 'bestellen']);
  const ware = todos.find(t => /Ware bei Lieferant A bestellen: .* Kunde Zwei/.test(t.titel));
  assert.ok(ware, 'jede Warenbestellung hat eine eigene Zeile');
  assert.match(ware.kontext, /bezahlt, Bestellung vor 4 Tagen/);
  assert.equal(ware.ton, 'crit', 'Ware ab 3 Tagen rot');
  assert.deepEqual(ware.knopf, { text: 'Bestellen', href: '#/einkauf?lf=A' });
  assert.equal(todos.find(t => /Kunde Eins/.test(t.titel)).ton, 'warn', 'Ware ab einem Tag gelb');
  const muster = todos.find(t => /Muster bei Lieferant B/.test(t.titel));
  // Muster: Produkt (und Farben) statt Menge und "Muster:"-Vorsatz.
  assert.match(muster.kontext, /Kunde Zwei · Testvelours · bezahlt/);
  for (const t of todos) assert.equal(Object.keys(t.knopf).filter(k => k !== 'text').length, 1, 'genau ein Ziel je To-do');
});

test('Muster-To-dos nennen Produkt, Farben und den Lagerplatz - ohne Klick in die Bestellung', () => {
  const bestellen = zeile({ name: 'Kunde Drei', tage: 1, positionen: [
    { istMuster: true, titel: 'Muster Testvelours Teppichboden 400cm', farbe: 'Sand' },
    { istMuster: true, titel: 'Muster Testvelours Teppichboden 400cm', farbe: 'Greige' },
  ] });
  const lager = zeile({ name: 'Kunde Vier', tage: 1, positionen: [
    { istMuster: true, titel: 'Muster Testlino Linoleumboden 200cm', farbe: 'Grau', musterHerkunft: 'eigen_versand', musterHerkunftQuelle: 'lager', musterLager: { id: 'ml-1', ort: 'Regal B, Fach 3', artLabel: 'Probestück 2 × 1 m' } },
  ] });
  const todos = leiteTodosAb({ bestellzeilen: [bestellen, lager] }, { sicht: 'laden', jetzt: JETZT });
  const b = todos.find(t => t.art === 'bestellen');
  assert.match(b.kontext, /Kunde Drei · Testvelours Teppichboden: Sand, Greige · bezahlt/);
  const v = todos.find(t => t.art === 'muster_eigen');
  assert.equal(v.titel, 'Muster verschicken an Kunde Vier');
  assert.match(v.kontext, /Testlino Linoleumboden: Grau · aus dem Musterlager \(Regal B, Fach 3\)/);
  assert.equal(todos.filter(t => t.art === 'bestellen').length, 1, 'Lagerware wird nicht beim Lieferanten bestellt');
});

test('unbezahlt, storniert, Test oder schon bestellt: kein Bestell-To-do', () => {
  const unbezahlt = zeile({ bezahlt: 'PENDING' });
  const storniert = zeile({ storniert: true });
  const testkauf = zeile({ test: true });
  const zu = zeile({ offen: false });
  const bestellt = zeile({});
  const todos = leiteTodosAb({
    bestellzeilen: [unbezahlt, storniert, testkauf, zu, bestellt],
    statusAlle: stand(bestellt, 0, { status: 'bestellt', bestelltAm: vorTagen(2) }),
  }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(todos, []);
});

test('Verzug wie im Einkauf (lib/ampel.mjs): ab 7 Tagen nachhaken (gelb), ab 14 Tagen rot', () => {
  const frisch = zeile({ name: 'Kunde Sechs', tage: 8, positionen: [{ lieferant: 'E' }] });
  const a = zeile({ name: 'Kunde Acht', tage: 10 });
  const b = zeile({ name: 'Kunde Fuenfzehn', tage: 20, positionen: [{ lieferant: 'C' }] });
  const c = zeile({ name: 'Kunde Lang', tage: 30, positionen: [{ lieferant: 'D' }] });
  const statusAlle = {
    ...stand(frisch, 0, { status: 'bestellt', bestelltAm: vorTagen(6) }),
    ...stand(a, 0, { status: 'bestellt', bestelltAm: vorTagen(8) }),
    ...stand(b, 0, { status: 'bestellt', bestelltAm: vorTagen(15) }),
    ...stand(c, 0, { status: 'bestellt', bestelltAm: vorTagen(23) }),
  };
  const todos = leiteTodosAb({ bestellzeilen: [frisch, a, b, c], statusAlle }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(todos.map(t => [t.art, t.ton, t.alterTage]), [['nachhaken', 'crit', 23], ['nachhaken', 'crit', 15], ['nachhaken', 'warn', 8]], '6 Tage: noch kein To-do');
  // Die Tage stehen einmal, in der Marke mit Bezug (#1996) - vorher "Ware seit 15 Tagen bestellt" im Titel und "15 Tage" daneben.
  assert.equal(todos[1].titel, 'Beim Lieferanten nachfragen: Ware bestellt, noch nicht da');
  assert.equal(todos[1].alterBezug, 'lieferant');
  assert.equal(alterText(todos[1].alterTage, todos[1].alterBezug), '15 Tage beim Lieferanten');
  assert.match(todos[1].kontext, /^Lieferant C · Kunde Fuenfzehn/);
  assert.equal(todos[1].knopf.href, '#/einkauf?ab=verzug', 'direkt in die Verzugsliste mit fertiger Nachfrage');
});

test('blockierte Bestellung ("Zuerst klären") ist rot und erscheint nicht zusaetzlich als Bestell-To-do', () => {
  const rot = zeile({ name: 'Kunde Rot', tage: 2, ampel: 'rot', hinweise: ['1 Position(en) ohne Großhändler-ID', 'Verlegung gebucht', 'drittes'] });
  const todos = leiteTodosAb({ bestellzeilen: [rot] }, { sicht: 'laden', jetzt: JETZT, klartext: h => h.replace('Position(en)', 'Position') });
  assert.deepEqual(arten(todos), ['blockiert']);
  assert.equal(todos[0].ton, 'crit');
  assert.equal(todos[0].kontext, 'Kunde Rot · 1 Position ohne Großhändler-ID · Verlegung gebucht');
  assert.equal(alterText(todos[0].alterTage, todos[0].alterBezug), 'Kunde wartet 2 Tage', 'gezaehlt seit der Kundenbestellung (#1996)');
  assert.match(todos[0].knopf.href, /^#\/einkauf\?/);
  assert.equal(new URLSearchParams(todos[0].knopf.href.split('?')[1]).get('auftrag'), rot.orderId);
});

test('Rueckrufe: nur faellige - Wiedervorlage in der Zukunft und Erledigtes ruhen', () => {
  const offen = zeile({ name: 'Kunde Ruf', tage: 3 });   // bezahlt: trotzdem erst anrufen, dann bestellen
  const spaeter = zeile({ bezahlt: 'PENDING' });
  const erledigt = zeile({ bezahlt: 'PENDING' });
  const angerufen = zeile({ bezahlt: 'PENDING' });
  const rueckrufe = [
    { orderId: offen.orderId, status: 'nicht_erreicht', wiedervorlage: '2026-10-01', kundenname: 'Kunde Ruf', thema: 'Beratung gewünscht', telefon: '030 000000', wunschzeit: 'vormittags' },
    { orderId: spaeter.orderId, status: 'offen', wiedervorlage: '2026-10-05', thema: 'Maßprüfung' },
    { orderId: erledigt.orderId, status: 'erledigt', thema: 'Beratung' },
    { orderId: angerufen.orderId, status: 'angerufen', wiedervorlage: null, thema: 'Beratung' },
  ];
  const todos = leiteTodosAb({ bestellzeilen: [offen, spaeter, erledigt, angerufen], rueckrufe }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['rueckruf']);
  assert.equal(todos[0].titel, 'Zurückrufen: Kunde Ruf');
  assert.match(todos[0].kontext, /Beratung gewünscht · #T\d+ · Wunschzeit vormittags · zuletzt nicht erreicht/);
  assert.equal(todos[0].ton, 'warn', 'ab 2 Tagen gelb');
  const ziel = new URLSearchParams(todos[0].knopf.href.split('?')[1]);
  assert.equal(ziel.get('tab'), 'rueckrufe'); assert.equal(ziel.get('auftrag'), offen.orderId);
});

test('Ware liegt bei uns: ein To-do je Bestellung, Alter seit Wareneingang', () => {
  const z = zeile({ name: 'Kunde Lager', tage: 20, positionen: [{}, {}] });
  const statusAlle = { ...stand(z, 0, { status: 'geliefert', geliefertAm: vorTagen(2) }), ...stand(z, 1, { status: 'geliefert', geliefertAm: vorTagen(9) }) };
  const todos = leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(todos.map(t => [t.art, t.alterTage, t.ton]), [['rausgeben', 9, 'crit']]);
  assert.match(todos[0].titel, /Ware ist da – an Kunde Lager rausgeben/);
  // Eine Tageszahl, mit Bezug in der Marke (#1996); der Text wiederholt sie nicht mehr.
  assert.equal(alterText(todos[0].alterTage, todos[0].alterBezug), 'Liegt seit 9 Tagen hier');
  assert.doesNotMatch(todos[0].kontext, /seit \d+ Tag/);
});

test('offene Faelle: Angebote erst nach einer Woche ohne Antwort, Warenkoerbe nie', () => {
  const faelle = [
    { schluessel: 'vorgang:1', name: 'Kunde Angebot', telefon: null, email: 'a@example.invalid', punkte: [{ quelle: 'angebot', bezug: 'A-7', tage: 15 }] },
    { schluessel: 'vorgang:2', name: 'Kunde Frisch', punkte: [{ quelle: 'angebot', bezug: 'A-8', tage: 2 }] },
    { schluessel: 'vorgang:3', name: 'Kunde Korb', punkte: [{ quelle: 'warenkorb', tage: 30 }] },
  ];
  const todos = leiteTodosAb({ faelle }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(todos.map(t => [t.art, t.ton, t.titel]), [['angebot', 'crit', 'Angebot nachfassen: Kunde Angebot']]);
  assert.equal(todos[0].kontext, 'A-7 · seit 15 Tagen ohne Antwort · nur E-Mail hinterlegt');
});

const AUFGABEN = [
  { id: 'a1', typ: 'TASK', status: 'PLANNED', titel: 'Angebot Musterstrasse nachtragen', bereich: 'Kunden', verantwortlich: null, dringlichkeit: 'ueberfaellig', faellig: '2026-09-28', technisch: false, darfAendern: true },
  { id: 'a2', typ: 'TASK', status: 'PLANNED', titel: 'Kasse abrechnen', bereich: 'Laden', verantwortlich: 'vk', dringlichkeit: 'jetzt', faellig: '2026-10-01', technisch: false, darfAendern: true },
  { id: 'a3', typ: 'TASK', status: 'PLANNED', titel: 'Filter im Shop reparieren', bereich: 'Online-Shop', verantwortlich: 'web', dringlichkeit: 'ueberfaellig', faellig: '2026-09-30', technisch: true, darfAendern: false },
  { id: 'a4', typ: 'TASK', status: 'INBOX', titel: 'Produkttexte pruefen', bereich: 'Website & KI', verantwortlich: null, dringlichkeit: 'jetzt', prioritaet: 'URGENT', technisch: true, darfAendern: false },
  { id: 'a5', typ: 'TASK', status: 'PLANNED', titel: 'Hat Zeit', bereich: 'Laden', verantwortlich: 'vk', dringlichkeit: 'weitere', technisch: false },
  { id: 'a6', typ: 'TASK', status: 'WAITING', titel: 'Wartet auf Antwort', bereich: 'Laden', verantwortlich: 'vk', dringlichkeit: 'ueberfaellig', faellig: '2026-09-01', technisch: false },
  { id: 'a7', typ: 'NOTE', status: 'INBOX', titel: 'Notiz', bereich: 'Laden', dringlichkeit: null, technisch: false },
  { id: 'a8', typ: 'TASK', status: 'PLANNED', titel: 'Steuerberater anrufen', bereich: 'Buchhaltung', verantwortlich: 'chef', dringlichkeit: 'jetzt', faellig: '2026-10-01', technisch: false, darfAendern: true },
  { id: 'a9', typ: 'TASK', status: 'PLANNED', titel: 'Lager aufraeumen', bereich: 'Lager', verantwortlich: 'lager', dringlichkeit: 'jetzt', faellig: '2026-10-01', technisch: false, darfAendern: false },
];
const FREIGABEN = [
  { number: 11, title: 'Ratgeber Testthema', status: 'freigabe', open: true, updatedAt: vorTagen(1) },
  { number: 12, title: 'Preisliste Test', status: 'review', reviewer: 'mensch', open: true, updatedAt: vorTagen(2) },
  { number: 13, title: 'KI prueft selbst', status: 'review', reviewer: 'ki', open: true, updatedAt: vorTagen(2) },
  { number: 14, title: 'In Arbeit', status: 'in-arbeit', open: true, updatedAt: vorTagen(2) },
];

test('Verkaeufer (Laden): Kunden- und Einkaufsschritte, eigene und freie Team-Aufgaben - nichts Technisches, keine Freigaben', () => {
  const kunde = zeile({ name: 'Kunde Eins', tage: 0 });
  const todos = leiteTodosAb({ bestellzeilen: [kunde], aufgaben: AUFGABEN, freigaben: FREIGABEN, shopwache: { verfuegbar: true, ampel: 'rot', befunde: [{ titel: 'Startseite' }] } },
    { sicht: 'laden', ich: 'vk', jetzt: JETZT });
  assert.deepEqual(todos.map(t => t.id), ['aufgabe:a1', 'aufgabe:a2', `bestellen:${kunde.orderId}:ware`]);
  assert.equal(todos[0].kontext, 'Kunden · überfällig seit 3 Tagen · noch niemandem zugewiesen');
  assert.equal(todos[0].ton, 'crit');
  assert.equal(todos[1].kontext, 'Laden · heute fällig');
  assert.equal(todos[1].knopf.href, '#/organisation?oid=a2');
});

test('technischer Mitarbeiter (Website): eigene und herrenlose Technik-Aufgaben', () => {
  const todos = leiteTodosAb({ bestellzeilen: [zeile({})], aufgaben: AUFGABEN, freigaben: FREIGABEN }, { sicht: 'website', ich: 'web', jetzt: JETZT });
  assert.deepEqual(todos.map(t => t.id), ['aufgabe:a3', 'aufgabe:a4']);
  assert.equal(todos[1].kontext, 'Website & KI · dringend · noch niemandem zugewiesen');
  const fremd = leiteTodosAb({ aufgaben: AUFGABEN }, { sicht: 'website', ich: 'anderer', jetzt: JETZT });
  assert.deepEqual(fremd.map(t => t.id), ['aufgabe:a4'], 'fremde zugewiesene Technik-Aufgabe gehoert nicht dazu');
});

test('Inhaber: Freigaben, alles Rote aus Laden und Website, eigene faellige Aufgaben - Gelbes der anderen nicht', () => {
  const rot = zeile({ name: 'Kunde Rot', tage: 1, ampel: 'rot', hinweise: ['Maßprüfung: abweichung'] });
  const normal = zeile({ name: 'Kunde Normal', tage: 0 });
  const todos = leiteTodosAb({ bestellzeilen: [rot, normal], aufgaben: AUFGABEN, freigaben: FREIGABEN, shopwache: { verfuegbar: true, ampel: 'rot', geprueftAm: vorTagen(0), befunde: [{ titel: 'Startseite nicht erreichbar' }, { titel: 'x' }] } },
    { sicht: 'inhaber', ich: 'chef', jetzt: JETZT });
  assert.deepEqual(todos.map(t => t.id), ['aufgabe:a1', 'blockiert:' + rot.orderId, 'aufgabe:a3', 'shopwache', 'aufgabe:a8', 'freigabe:12', 'freigabe:11']);
  const freigabe = todos.find(t => t.id === 'freigabe:11');
  assert.deepEqual(freigabe.knopf, { text: 'Ansehen & freigeben', aufgabe: 11 });
  assert.equal(freigabe.titel, 'Freigabe: Ratgeber Testthema');
  assert.equal(todos.find(t => t.id === 'shopwache').kontext, 'Startseite nicht erreichbar · +1 weitere');
  assert.match(todos.find(t => t.id === 'aufgabe:a3').kontext, /bei web$/);
});

test('Sprungfelder: Inhaber sieht in Laden und Website alles, nicht nur Eigenes', () => {
  const quellen = { bestellzeilen: [zeile({})], aufgaben: AUFGABEN };
  assert.deepEqual(zaehleTodos(quellen, { ich: 'chef', jetzt: JETZT }), { laden: 5, website: 2, buero: 0, technik: 0, alles: 7 });
  const laden = leiteTodosAb(quellen, { sicht: 'laden', ich: 'chef', alle: true, jetzt: JETZT });
  assert.equal(laden.length, 5);
  assert.ok(laden.some(t => t.id === 'aufgabe:a9'), 'auch Aufgaben anderer');
  const eigene = leiteTodosAb(quellen, { sicht: 'laden', ich: 'chef', jetzt: JETZT });
  assert.ok(!eigene.some(t => t.id === 'aufgabe:a9' || t.id === 'aufgabe:a2'));
});

test('Shop-Wache gruen oder nicht verfuegbar: kein To-do', () => {
  assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', befunde: [] } }, { sicht: 'website' }), []);
  assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: false } }, { sicht: 'website' }), []);
  assert.equal(leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gelb', befunde: [] } }, { sicht: 'website' })[0].ton, 'warn');
});

test('ohne Daten: leere Liste statt Fehler', () => {
  assert.deepEqual(leiteTodosAb(), []);
  assert.deepEqual(leiteTodosAb({ bestellzeilen: null, aufgaben: null }, { sicht: 'gibt-es-nicht' }), []);
  assert.deepEqual(werWartet(), { wir: [], lieferant: [], kunde: [], gesamt: 0 });
});

test('Startseite je Zustaendigkeit: keine neue Rolle, sondern Rolle + zugewiesene Bereiche', () => {
  assert.equal(sichtFuer(null, AUFGABEN), 'inhaber', 'Notzugang gilt als Inhaber');
  assert.equal(sichtFuer({ rolle: 'inhaber', kuerzel: 'chef' }, AUFGABEN), 'inhaber');
  assert.equal(sichtFuer({ rolle: 'mitarbeiter', kuerzel: 'vk' }, AUFGABEN), 'laden');
  assert.equal(sichtFuer({ rolle: 'mitarbeiter', kuerzel: 'WEB' }, AUFGABEN), 'website', 'Kuerzel ohne Ruecksicht auf Gross/Klein');
  assert.equal(sichtFuer({ rolle: 'mitarbeiter', kuerzel: 'neu' }, AUFGABEN), 'laden', 'ohne eigene Aufgaben: Laden');
  assert.equal(sichtFuer({ rolle: 'lesen', name: 'Gast' }, []), 'laden');
  const halb = [{ typ: 'TASK', status: 'PLANNED', verantwortlich: 'x', technisch: true }, { typ: 'TASK', status: 'PLANNED', verantwortlich: 'x', technisch: false }];
  assert.equal(sichtFuer({ rolle: 'mitarbeiter', kuerzel: 'x' }, halb), 'laden', 'Gleichstand: Laden');
});

test('Wer wartet auf was: jede laufende Bestellung genau einmal, in der Spalte dessen, der dran ist', () => {
  const bestellen = zeile({ name: 'K Bestellen', tage: 1, positionen: [{ istMuster: true }] });
  const beimLieferanten = zeile({ name: 'K Lieferant', tage: 6, positionen: [{ lieferant: 'B' }] });
  const nachhaken = zeile({ name: 'K Nachhaken', tage: 20 });
  const da = zeile({ name: 'K Ware da', tage: 12 });
  const raus = zeile({ name: 'K Muster raus', tage: 9, positionen: [{ istMuster: true }] });
  const unbezahlt = zeile({ name: 'K Zahlung', tage: 2, bezahlt: 'PENDING' });
  const rot = zeile({ name: 'K Rot', tage: 16, ampel: 'rot' });
  const ruf = zeile({ name: 'K Ruf', tage: 1 });
  const fertig = zeile({ name: 'K Fertig', tage: 30 });
  const teils = zeile({ name: 'K Teils', tage: 3, positionen: [{}, {}] });
  const statusAlle = {
    ...stand(beimLieferanten, 0, { status: 'bestellt', bestelltAm: vorTagen(4) }),
    ...stand(nachhaken, 0, { status: 'bestellt', bestelltAm: vorTagen(15) }),
    ...stand(da, 0, { status: 'geliefert', geliefertAm: vorTagen(1) }),
    ...stand(raus, 0, { status: 'raus', rausAm: vorTagen(8) }),
    ...stand(fertig, 0, { status: 'erledigt' }),
    ...stand(teils, 0, { status: 'raus', rausAm: vorTagen(1) }),   // zweite Position noch unbestellt: schwaechster Schritt zaehlt
  };
  const w = werWartet({
    bestellzeilen: [bestellen, beimLieferanten, nachhaken, da, raus, unbezahlt, rot, ruf, fertig, teils, zeile({ test: true })],
    statusAlle,
    rueckrufe: [{ orderId: ruf.orderId, status: 'offen' }],
    faelle: [{ schluessel: 's', name: 'K Angebot', punkte: [{ quelle: 'angebot', bezug: 'A-1', tage: 3 }, { quelle: 'warenkorb', tage: 1 }] }],
  }, { jetzt: JETZT, lieferantName: id => `Lieferant ${id}` });

  assert.deepEqual(w.wir.map(x => [x.name, x.schritt, x.alterTage, x.ton]), [
    ['K Rot', 'Zuerst klären', 16, 'crit'],
    ['K Nachhaken', 'Nachhaken', 15, 'crit'],
    ['K Teils', 'Ware bestellen', 3, ''],
    ['K Bestellen', 'Muster bestellen', 1, ''],
    ['K Ware da', 'An Kunden rausgeben', 1, ''],   // gleiches Alter: Eingangsreihenfolge
    ['K Ruf', 'Zurückrufen', 1, ''],
  ]);
  assert.deepEqual(w.lieferant.map(x => [x.name, x.schritt, x.zusatz, x.alterTage]), [['K Lieferant', 'Ware bestellt', 'Lieferant B', 4]]);
  assert.deepEqual(w.kunde.map(x => [x.name, x.schritt, x.alterTage, x.ton]), [
    ['K Muster raus', 'Muster beim Kunden', 8, 'warn'],
    ['K Angebot', 'Angebot offen', 3, ''],
    ['K Zahlung', 'Zahlung offen', 2, ''],
  ]);
  assert.equal(w.gesamt, 10);
  const ziel = new URLSearchParams(w.wir[0].href.split('?')[1]);
  assert.equal(ziel.get('kunde'), kundenLinkWert(rot.kundenSchluessel)); assert.equal(ziel.get('auftrag'), rot.orderId);
  assert.equal(w.kunde[1].href, '#/kunden?tab=angebote');
});

test('Muster "haben wir da": kein "bei Lieferant bestellen", sondern "vorbeibringen"/"verschicken" mit Ort und Ein-Klick-Knopf', () => {
  const vorbei = zeile({ name: 'Kunde Nah', tage: 1, positionen: [{ istMuster: true, titel: 'Muster: Testvelours', musterHerkunft: 'eigen_vorbei' }] });
  vorbei.auftrag.details = { lieferadresse: { ort: 'Musterstadt' } };
  const versand = zeile({ name: 'Kunde Fern', tage: 2, positionen: [{ istMuster: true, route: 'SAMPLE_STOCK' }] });
  const lieferant = zeile({ name: 'Kunde Drei', tage: 1, positionen: [{ istMuster: true, musterHerkunft: 'lieferant' }] });
  const todos = leiteTodosAb({ bestellzeilen: [vorbei, versand, lieferant] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos).sort(), ['bestellen', 'muster_eigen', 'muster_eigen']);
  const v = todos.find(t => t.id === `muster-eigen:${vorbei.orderId}`);
  assert.equal(v.titel, 'Muster vorbeibringen bei Kunde Nah');
  assert.match(v.kontext, /^Musterstadt · #T\d+ · /);
  assert.deepEqual(v.knopf.schritt, { orderId: vorbei.orderId, aktion: 'kunde_hat_muster' });
  assert.equal(v.knopf.text, 'Erledigt – Kunde hat Muster');
  assert.equal(todos.find(t => t.id === `muster-eigen:${versand.orderId}`).titel, 'Muster verschicken an Kunde Fern');
  assert.equal(todos.find(t => t.id === `muster-eigen:${versand.orderId}`).knopf.schritt.aktion, 'raus');
  assert.match(todos.find(t => t.art === 'bestellen').kontext, /Kunde Drei/, 'nur das Muster ohne Wahl "haben wir da" ist zu bestellen');
  // Wer wartet auf was: wir - vorbeibringen, nicht bestellen
  const ww = werWartet({ bestellzeilen: [vorbei] }, { jetzt: JETZT });
  assert.equal(ww.wir[0].schritt, 'Muster vorbeibringen');
});

test('Wer wartet: faellige Nachfrage bei Musterkunden steht unter "Wir sind dran", nicht unter "Kunde ist dran"', () => {
  const muster = zeile({ name: 'Musterkunde', tage: 12, positionen: [{ istMuster: true }] });
  const statusAlle = stand(muster, 0, { status: 'raus', rausAm: vorTagen(11) });
  const ohne = werWartet({ bestellzeilen: [muster], statusAlle }, { jetzt: JETZT });
  assert.equal(ohne.kunde.length, 1, 'ohne faellige Nachfrage: Kunde ist dran');
  const mit = werWartet({ bestellzeilen: [muster], statusAlle }, { jetzt: JETZT, nachfassen: new Set([muster.orderId]) });
  assert.equal(mit.kunde.length, 0, 'nicht zugleich bei "Kunde ist dran"');
  assert.equal(mit.wir.length, 1);
  assert.equal(mit.wir[0].schritt, 'Muster nachfassen');
  assert.equal(mit.gesamt, 1, 'jeder Vorgang genau einmal');
  // Auch als Liste von IDs; ein bestellter Auftrag bleibt beim Lieferanten.
  const bestellt = zeile({ name: 'Noch beim Lieferanten', tage: 3, positionen: [{ istMuster: true }] });
  const w = werWartet({ bestellzeilen: [bestellt], statusAlle: stand(bestellt, 0, { status: 'bestellt', bestelltAm: vorTagen(2) }) }, { jetzt: JETZT, nachfassen: [bestellt.orderId] });
  assert.equal(w.lieferant.length, 1);
});

test('Shop-Wache: stumm seit mehr als drei Stunden wird ein To-do (gruen, aber veraltet); frisch gruen nicht', () => {
  const stunden = h => new Date(JETZT.getTime() - h * 3_600_000).toISOString();
  const stumm = leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: stunden(5), befunde: [] } }, { sicht: 'website', jetzt: JETZT });
  assert.equal(stumm.length, 1);
  assert.equal(stumm[0].titel, 'Shop-Kontrolle meldet sich nicht');
  assert.equal(stumm[0].ton, 'warn');
  assert.match(stumm[0].kontext, /vor 5 Stunden/);
  assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: stunden(1), befunde: [] } }, { sicht: 'website', jetzt: JETZT }), []);
});

test('Tailscale gestoppt oder abgemeldet: ein To-do in der Website-Sicht, sonst nichts', () => {
  const gestoppt = leiteTodosAb({ shopwache: { verfuegbar: false, tailscale: { status: 'gestoppt' } } }, { sicht: 'website', jetzt: JETZT });
  assert.equal(gestoppt.length, 1);
  assert.equal(gestoppt[0].id, 'tailscale');
  assert.equal(gestoppt[0].ton, 'warn');
  assert.match(gestoppt[0].titel, /Tailscale ist aus/);
  assert.match(gestoppt[0].kontext, /Menüleiste/);
  assert.equal(leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: JETZT.toISOString(), befunde: [], tailscale: { status: 'abgemeldet' } } }, { sicht: 'website', jetzt: JETZT })[0].id, 'tailscale');
  for (const status of ['laeuft', 'startet', 'nicht-installiert', 'nicht-geprueft', 'unbekannt']) {
    assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: false, tailscale: { status } } }, { sicht: 'website', jetzt: JETZT }), [], status);
    assert.equal(tailscaleHinweis({ status }), null, status);
  }
  // Im Laden zaehlt es nicht - die Website-Zahl des Inhabers schon.
  assert.deepEqual(leiteTodosAb({ shopwache: { tailscale: { status: 'gestoppt' } } }, { sicht: 'laden', jetzt: JETZT }), []);
  assert.equal(zaehleTodos({ shopwache: { tailscale: { status: 'gestoppt' } } }, { jetzt: JETZT }).website, 1);
});

test('Speicher am Mac mini: gelb und rot werden ein Website-To-do, gruen und unbekannt nichts', () => {
  const stand = (ampel, freiGiB, belegtProzent) => ({ ampel, freiGiB, belegtProzent, gemessenAm: JETZT.toISOString() });
  const gelb = leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: JETZT.toISOString(), befunde: [], speicher: stand('gelb', 23, 95) } }, { sicht: 'website', jetzt: JETZT });
  assert.equal(gelb.length, 1);
  assert.equal(gelb[0].id, 'speicher');
  assert.equal(gelb[0].ton, 'warn');
  assert.match(gelb[0].titel, /Speicher wird knapp/);
  assert.match(gelb[0].kontext, /nur noch 23 GiB frei \(95 % belegt\)/);
  const rot = leiteTodosAb({ shopwache: { verfuegbar: false, speicher: stand('rot', 12, 97) } }, { sicht: 'website', jetzt: JETZT });
  assert.equal(rot[0].ton, 'crit');
  assert.match(rot[0].titel, /fast voll/);
  for (const s of [stand('gruen', 120, 74), { ampel: 'unbekannt', freiGiB: null }, null]) {
    assert.deepEqual(leiteTodosAb({ shopwache: { verfuegbar: false, speicher: s } }, { sicht: 'website', jetzt: JETZT }), []);
    assert.equal(speicherHinweis(s), null);
  }
  // Im Laden zaehlt es nicht.
  assert.deepEqual(leiteTodosAb({ shopwache: { speicher: stand('rot', 12, 97) } }, { sicht: 'laden', jetzt: JETZT }), []);
});

test('Google-Bewertung: auffaellig, gescheitert und stumm werden ein To-do, Normalfall bleibt still', () => {
  const mit = googleBewertung => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], googleBewertung } }, { sicht: 'website', jetzt: JETZT });
  assert.equal(mit(null).length, 0);
  assert.equal(mit({ geprueftAm: vorTagen(3), ampel: 'gruen', meldung: '4,9 aus 246', letzterErfolg: vorTagen(3) }).length, 0);
  const gelb = mit({ geprueftAm: vorTagen(1), ampel: 'gelb', meldung: 'Note springt von 4,9 auf 4,2', letzterErfolg: vorTagen(30) });
  assert.equal(gelb[0].id, 'google-bewertung');
  assert.equal(gelb[0].ton, 'crit', 'ein Mensch muss nachsehen, von allein heilt das nicht');
  assert.match(gelb[0].kontext, /Note springt/);
  assert.match(gelb[0].knopf.href, /^https:\/\/maps\.google\.com\//);
  const rot = mit({ geprueftAm: vorTagen(1), ampel: 'rot', meldung: 'Quelle antwortet mit HTTP 400', letzterErfolg: vorTagen(30) });
  assert.match(rot[0].titel, /Abruf gescheitert/);
  assert.equal(rot[0].ton, 'warn', 'ein einzelner Fehlversuch: der Lauf versucht es selbst noch einmal');
  assert.equal(rot[0].knopf, undefined);
  const rotAlt = mit({ geprueftAm: vorTagen(1), ampel: 'rot', meldung: 'Quelle antwortet mit HTTP 400', letzterErfolg: vorTagen(35) });
  assert.equal(rotAlt[0].ton, 'crit', 'einen Monat ohne Erfolg muss der Inhaber sehen');
  const stumm = mit({ geprueftAm: vorTagen(35), ampel: 'gruen', meldung: '4,9 aus 246', letzterErfolg: vorTagen(35) });
  assert.match(stumm[0].titel, /meldet sich nicht/);
  assert.equal(stumm[0].ton, 'crit');
  const inhaber = leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], googleBewertung: { geprueftAm: vorTagen(35), ampel: 'gruen', letzterErfolg: vorTagen(35) } } }, { sicht: 'inhaber', jetzt: JETZT });
  assert.ok(inhaber.some(t => t.id === 'google-bewertung'), 'steht auch in der Inhaber-Sicht auf Heute');
  assert.equal(mit({ geprueftAm: vorTagen(34), ampel: 'gruen', meldung: '4,9 aus 246', letzterErfolg: vorTagen(34) }).length, 0);
});

test('Google-Antworten: Entwurf und fehlender Zugang rot, gescheiterter Lauf erst nach 3 Tagen rot, Normalfall still', () => {
  const mit = (googleAntworten, sicht = 'website') => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], googleAntworten } }, { sicht, jetzt: JETZT });
  assert.equal(mit(null).length, 0);
  assert.equal(mit({ geprueftAm: vorTagen(0), zustand: 'ok', meldung: 'nichts Neues', letzterErfolg: vorTagen(0), entwuerfe: [] }).length, 0);
  const entwurf = mit({ geprueftAm: vorTagen(0), zustand: 'ok', letzterErfolg: vorTagen(0), entwuerfe: [{ id: 'r9', sterne: 2, auszug: 'Muster kam nicht', entwurf: 'Guten Tag, …', grund: '2 Sterne' }] }, 'inhaber');
  assert.equal(entwurf[0].id, 'google-antwort-r9');
  assert.equal(entwurf[0].ton, 'crit');
  assert.match(entwurf[0].kontext, /--senden r9/);
  const zugang = mit({ geprueftAm: vorTagen(0), zustand: 'wartet-zugang', meldung: 'Zugang fehlt', entwuerfe: [] }, 'inhaber');
  assert.equal(zugang[0].id, 'google-antworten-zugang');
  assert.equal(mit({ geprueftAm: vorTagen(0), zustand: 'fehler', meldung: 'HTTP 500', letzterErfolg: vorTagen(1), entwuerfe: [] })[0].ton, 'warn');
  assert.equal(mit({ geprueftAm: vorTagen(0), zustand: 'fehler', meldung: 'HTTP 500', letzterErfolg: vorTagen(3), entwuerfe: [] })[0].ton, 'crit');
  assert.match(mit({ geprueftAm: vorTagen(3), zustand: 'ok', letzterErfolg: vorTagen(3), entwuerfe: [] })[0].titel, /meldet sich nicht/);
});

test('Werbung: gestoerte Messung und Kampagne ohne Kauf rot, Ausfall gelb, Normalfall still', () => {
  const mit = (werbung, sicht = 'inhaber') => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], werbung } }, { sicht, jetzt: JETZT });
  const ok = { geprueftAm: vorTagen(0), messung: { zustand: 'ok', text: '' }, ohneKauf: [] };
  assert.equal(mit(null).length, 0);
  assert.equal(mit(ok).length, 0);
  const messung = mit({ ...ok, messung: { zustand: 'gestoert', text: 'Handy 5 % statt 25 %' } });
  assert.deepEqual(messung.map(t => [t.id, t.ton]), [['werbung-messung', 'crit']]);
  assert.match(messung[0].kontext, /^Handy 5 % statt 25 %/);
  const eine = mit({ ...ok, ohneKauf: [{ name: 'Search X', kosten14: 1234.4, kaeufe14: 0 }] });
  assert.equal(eine[0].titel, 'Werbung ohne Kauf: Search X');
  assert.match(eine[0].kontext, /1\.234 € in 14 Tagen, kein Kauf/);
  assert.match(mit({ ...ok, ohneKauf: [{ name: 'A', kosten14: 200 }, { name: 'B', kosten14: 300 }] })[0].titel, /2 Kampagnen/);
  assert.equal(mit({ ...ok, geprueftAm: vorTagen(2) }, 'website').length, 0);
  assert.deepEqual(mit({ ...ok, geprueftAm: vorTagen(3), ohneKauf: [{ name: 'A', kosten14: 200 }] }, 'website').map(t => [t.id, t.ton]),
    [['werbung-ohne-kauf', 'crit'], ['werbung-stumm', 'warn']], 'alter Befund bleibt neben dem Ausfall stehen');
});

test('Auslauf-Pruefung: Befunde, gestoerter Lieferant und stumme Pruefung werden ein Website-To-do', () => {
  const mit = auslauf => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], auslauf } }, { sicht: 'website', jetzt: JETZT });
  const weg = mit({ geprueftAm: vorTagen(1), befunde: [
    { lieferant: 'A', ergebnis: 'fehlt', handles: ['testboden-eiche'] },
    { lieferant: 'C', ergebnis: 'hinweis', handles: ['testteppich', 'muster-testteppich'] },
  ] });
  assert.equal(weg.length, 1);
  assert.equal(weg[0].id, 'auslauf');
  assert.equal(weg[0].ton, 'crit');
  assert.match(weg[0].titel, /1 Artikel beim Lieferanten nicht mehr gefunden/);
  assert.match(weg[0].kontext, /^testboden-eiche, testteppich, muster-testteppich · gegenprüfen/);
  assert.equal(weg[0].knopf.href, '#/lexikon?lq=testboden-eiche');

  const nurHinweis = mit({ geprueftAm: vorTagen(1), befunde: [{ lieferant: 'E', ergebnis: 'verdacht', handles: ['x'] }] });
  assert.equal(nurHinweis[0].ton, 'warn');

  const gestoert = mit({ geprueftAm: vorTagen(1), befunde: [], ausfaelle: [{ lieferant: 'D', grund: '90 von 100 Abrufen gescheitert' }] });
  assert.equal(gestoert[0].id, 'auslauf-ausfall');
  assert.match(gestoert[0].titel, /Lieferant D nicht prüfbar/);
  assert.equal(gestoert[0].kontext, 'D: 90 von 100 Abrufen gescheitert');

  const stumm = mit({ geprueftAm: vorTagen(9), befunde: [] });
  assert.equal(stumm[0].id, 'auslauf-stumm');
  assert.match(stumm[0].titel, /meldet sich nicht/);
  assert.deepEqual(mit({ geprueftAm: vorTagen(2), befunde: [] }), []);
  assert.deepEqual(mit(null), []);
});

test('Auslauf-Pruefung: Befund, Ausfall und stumme Pruefung verdecken sich nicht', () => {
  const mit = auslauf => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], auslauf } }, { sicht: 'website', jetzt: JETZT });
  const ausfallI = { lieferant: 'I', grund: 'Bestandsverlauf zuletzt am 2026-09-20 fortgeschrieben' };
  const ausfallD = { lieferant: 'D', grund: '104 von 1030 angeblich weg' };

  // Ausfall von I neben einem Befund von A, je Befundart (fehlt rot, hinweis und verdacht gelb).
  for (const ergebnis of ['fehlt', 'hinweis', 'verdacht']) {
    const todos = mit({ geprueftAm: vorTagen(1), ausfaelle: [ausfallI], befunde: [{ lieferant: 'A', ergebnis, kennung: 'X', handles: ['testboden-eiche'] }] });
    assert.deepEqual(todos.map(t => t.id).sort(), ['auslauf', 'auslauf-ausfall'], ergebnis);
    const ausfall = todos.find(t => t.id === 'auslauf-ausfall');
    assert.match(ausfall.titel, /Lieferant I nicht prüfbar/);
    assert.match(ausfall.kontext, /Bestandsverlauf zuletzt/);
  }

  // Umgekehrt: eine fehlende Variante von I verdeckt den Ausfall bei D nicht.
  const umgekehrt = mit({ geprueftAm: vorTagen(1), ausfaelle: [ausfallD], befunde: [{ lieferant: 'I', ergebnis: 'fehlt', kennung: 'S1', handles: ['testteppich'] }] });
  assert.equal(umgekehrt.find(t => t.id === 'auslauf-ausfall').titel, 'Auslauf-Prüfung: Lieferant D nicht prüfbar');

  // Mehrere Ausfaelle: jeder nennt seinen eigenen Grund, nicht nur der erste.
  const zwei = mit({ geprueftAm: vorTagen(1), ausfaelle: [ausfallD, ausfallI], befunde: [] });
  assert.equal(zwei.length, 1);
  assert.match(zwei[0].titel, /Lieferant D, I nicht prüfbar/);
  assert.equal(zwei[0].kontext, `D: ${ausfallD.grund} · I: ${ausfallI.grund}`);

  // Alte Befunde und alte Ausfaelle verdecken nicht, dass die Pruefung sich nicht mehr meldet.
  const alle = mit({ geprueftAm: vorTagen(9), ausfaelle: [ausfallI], befunde: [{ lieferant: 'A', ergebnis: 'fehlt', handles: ['testboden-eiche'] }] });
  assert.deepEqual(alle.map(t => t.id).sort(), ['auslauf', 'auslauf-ausfall', 'auslauf-stumm']);
  assert.equal(new Set(alle.map(t => t.id)).size, alle.length);
});

test('Auslauf-Pruefung: lange nichts verfuegbar wird ein eigenes gelbes To-do und klingt nicht nach Archivieren', () => {
  const mit = auslauf => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], auslauf } }, { sicht: 'website', jetzt: JETZT });
  const nv = h => ({ lieferant: 'I', ergebnis: 'nicht-verfuegbar', kennung: h, handles: [h], grund: 'Seit 31 Tagen in keiner Groesse verfuegbar' });
  const nur = mit({ geprueftAm: vorTagen(1), befunde: [nv('testteppich-a'), nv('testteppich-b')] });
  assert.equal(nur.length, 1);
  assert.equal(nur[0].id, 'auslauf-nicht-verfuegbar');
  assert.equal(nur[0].ton, 'warn');
  assert.equal(nur[0].titel, '2 Artikel seit mindestens 30 Tagen in keiner Größe verfügbar');
  assert.equal(nur[0].kontext, 'testteppich-a, testteppich-b · kein Auslaufbeleg, beim Lieferanten nachfragen');
  assert.doesNotMatch(nur[0].kontext, /archivieren/);
  assert.equal(nur[0].knopf.href, '#/lexikon?lq=testteppich-a');

  // Daneben zaehlt der echte Befund nur sich selbst; eine fehlende Variante nennt die Freigabe.
  const beide = mit({ geprueftAm: vorTagen(1), befunde: [nv('testteppich-a'), { lieferant: 'I', ergebnis: 'fehlt', kennung: 'S1', handles: ['testteppich-c'] }] });
  assert.deepEqual(beide.map(t => t.id).sort(), ['auslauf', 'auslauf-nicht-verfuegbar']);
  const rot = beide.find(t => t.id === 'auslauf');
  assert.match(rot.titel, /1 Artikel/);
  assert.match(rot.kontext, /^testteppich-c · gegenprüfen.*Variante weg, Freigabe holen/);
});

test('Auslauf-Pruefung: Farben ohne Handmuster ("nur in Format") werden ein eigenes To-do, kein Auslauf', () => {
  const mit = auslauf => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], auslauf } }, { sicht: 'website', jetzt: JETZT });
  const ohne = { lieferant: 'A', ergebnis: 'ohne-muster', kennung: 'TEPTEST04_043', handles: ['testa-teppichboden'], grund: 'Farbe 43(nur in Format) - kein Handmuster, Muster sperren' };
  const nur = mit({ geprueftAm: vorTagen(1), befunde: [ohne] });
  assert.equal(nur.length, 1);
  assert.equal(nur[0].id, 'auslauf-muster');
  assert.equal(nur[0].ton, 'warn');
  assert.equal(nur[0].titel, 'Muster nicht lieferbar: 1 Farbe hat beim Lieferanten kein Handmuster');
  assert.equal(nur[0].kontext, 'TEPTEST04_043 · testa-teppichboden · Muster im Shop sperren, offene Musterbestellungen prüfen');
  assert.equal(nur[0].knopf.href, '#/lexikon?lq=testa-teppichboden');
  assert.doesNotMatch(nur[0].kontext, /archivieren/);

  // Zusammen mit echtem Auslauf: zwei To-dos (das rote zuerst), der Auslauf zaehlt nur seine eigenen Befunde.
  const beide = mit({ geprueftAm: vorTagen(1), befunde: [ohne, { lieferant: 'A', ergebnis: 'fehlt', handles: ['testboden-eiche'] }] });
  assert.deepEqual(beide.map(t => t.id), ['auslauf', 'auslauf-muster']);
  assert.match(beide[0].titel, /1 Artikel beim Lieferanten nicht mehr gefunden/);
  assert.doesNotMatch(beide[0].kontext, /testa-teppichboden/);

  // Stumme Pruefung verdeckt den Musterbefund nicht.
  assert.deepEqual(mit({ geprueftAm: vorTagen(9), befunde: [ohne] }).map(t => t.id).sort(), ['auslauf-muster', 'auslauf-stumm']);
});

test('Sicherung ausser Haus: still ohne Stand und bei frischer Kopie, sonst rot mit Grund', () => {
  const mit = sicherungAusserHaus => leiteTodosAb({ shopwache: { verfuegbar: true, sicherungAusserHaus } }, { sicht: 'website', jetzt: JETZT });
  for (const s of [null, { status: 'ok', letzterErfolg: vorTagen(0) }]) assert.deepEqual(mit(s), []);
  const alt = mit({ status: 'alt', letzterErfolg: vorTagen(3) });
  assert.deepEqual([alt.length, alt[0].id, alt[0].ton, alt[0].titel], [1, 'sicherung-ausser-haus', 'crit', 'Sicherungskopie in der Dropbox fehlt']);
  assert.match(alt[0].kontext, /^letzte Kopie /);
  const gescheitert = mit({ status: 'ok', letzterErfolg: vorTagen(1), letzterFehler: { am: vorTagen(0), meldung: 'Zielordner nicht erreichbar' } });
  assert.match(gescheitert[0].kontext, /^Zielordner nicht erreichbar · letzte Kopie /);
});

test('Sicherung: verpasst wird gelb, ueber 48 Std., gescheitert oder unlesbar rot, sonst nichts', () => {
  const mit = sicherung => leiteTodosAb({ shopwache: { verfuegbar: true, sicherung } }, { sicht: 'website', jetzt: JETZT });
  for (const s of [null, { status: 'ok', letzterErfolg: vorTagen(0) }, { status: 'unbekannt', letzterErfolg: null }]) assert.deepEqual(mit(s), []);
  // Gar kein Stand: die Sicherung lief hier nie - gelb, nicht still.
  const fehlt = mit({ status: 'unbekannt', letzterErfolg: null, fehlt: true });
  assert.deepEqual([fehlt.length, fehlt[0].ton, fehlt[0].titel], [1, 'warn', 'Sicherungsstand fehlt']);
  assert.match(fehlt[0].kontext, /noch keinen Stand geschrieben/);

  const verpasst = mit({ status: 'alt', letzterErfolg: vorTagen(1), grund: 'taeglicher-solltermin-verpasst' });
  assert.equal(verpasst.length, 1);
  assert.deepEqual([verpasst[0].id, verpasst[0].ton, verpasst[0].bereich], ['sicherung', 'warn', 'website']);
  assert.equal(verpasst[0].titel, 'Sicherung der Betriebsdaten überfällig');
  assert.match(verpasst[0].kontext, /^letzte Sicherung .*\d{2}\.\d{2}\..* · sie läuft täglich um 22:30 Uhr/);
  assert.equal(mit({ status: 'alt', letzterErfolg: vorTagen(3) })[0].ton, 'crit');

  const gescheitert = mit({ status: 'ok', letzterErfolg: vorTagen(1), letzterFehler: { am: vorTagen(0), meldung: 'ENOSPC: no space left on device' } });
  assert.equal(gescheitert[0].ton, 'crit');
  assert.equal(gescheitert[0].titel, 'Sicherung der Betriebsdaten fehlgeschlagen');
  assert.match(gescheitert[0].kontext, /^ENOSPC: no space left on device · letzte Sicherung /);
  assert.match(mit({ status: 'unbekannt', letzterErfolg: null, letzterFehler: { am: vorTagen(0), meldung: 'x' } })[0].kontext, /noch keine erfolgreiche Sicherung/);

  assert.equal(mit({ status: 'fehler', letzterErfolg: null })[0].titel, 'Stand der Sicherung nicht lesbar');
  // Im Laden zaehlt es nicht; der Inhaber sieht nur das Rote.
  assert.deepEqual(leiteTodosAb({ shopwache: { sicherung: { status: 'alt', letzterErfolg: vorTagen(3) } } }, { sicht: 'laden', jetzt: JETZT }), []);
  assert.equal(leiteTodosAb({ shopwache: { sicherung: { status: 'alt', letzterErfolg: vorTagen(3) } } }, { sicht: 'inhaber', jetzt: JETZT }).length, 1);
  assert.equal(leiteTodosAb({ shopwache: { sicherung: { status: 'alt', letzterErfolg: vorTagen(1) } } }, { sicht: 'inhaber', jetzt: JETZT }).length, 0);
});

test('Neuheiten: neue Artikel unserer Linien werden ein Website-To-do, ohne Neues keins', () => {
  const mit = neuheiten => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], auslauf: { geprueftAm: vorTagen(1), befunde: [], neuheiten } } }, { sicht: 'website', jetzt: JETZT });
  const t = mit({ neu: [
    { nr: 'CVTEST2_0653', name: 'CV-Boden Testa 200cm CV Testlinie' },
    { nr: 'CVTEST4_0653', name: 'CV-Boden Testa 400cm CV Testlinie' },
  ] });
  assert.equal(t.length, 1);
  assert.equal(t[0].id, 'neuheiten');
  assert.equal(t[0].titel, 'Lieferant A: 2 neue Artikel in unseren Linien');
  assert.match(t[0].kontext, /^CV-Boden Testa · prüfen und anlegen/);
  assert.deepEqual(mit({ neu: [] }), []);
  assert.deepEqual(mit(null), []);
});

test('Gemischte Musterbestellung (Inhaber 2026-10-15): Lagermuster warten, bis die Lieferanten-Muster da sind, dann geht alles zusammen raus', () => {
  const lagerMuster = { istMuster: true, titel: 'Muster Testlino Linoleumboden 200cm', farbe: 'Grau', musterHerkunft: 'eigen_versand', musterHerkunftQuelle: 'lager', musterLager: { id: 'ml-1', ort: 'Regal B', artLabel: 'Probestück 2 × 1 m' } };
  const lieferantMuster = { istMuster: true, titel: 'Muster Testvelours Teppichboden 400cm', farbe: 'Sand', lieferant: 'B' };
  const z = zeile({ name: 'Kunde Gemischt', tage: 2, positionen: [lagerMuster, lieferantMuster] });
  // 1. Lieferanten-Muster noch nicht bestellt: nur "bestellen", kein "verschicken".
  let todos = leiteTodosAb({ bestellzeilen: [z] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['bestellen']);
  // 2. Bestellt: weiter kein "verschicken"; Wer wartet: der Lieferant.
  const bestellt = stand(z, 1, { status: 'bestellt', bestelltAm: vorTagen(1) });
  todos = leiteTodosAb({ bestellzeilen: [z], statusAlle: bestellt }, { sicht: 'laden', jetzt: JETZT });
  assert.equal(todos.filter(t => t.art === 'muster_eigen').length, 0);
  assert.equal(werWartet({ bestellzeilen: [z], statusAlle: bestellt }, { jetzt: JETZT }).lieferant.length, 1);
  // 3. Eingetroffen: ein To-do "rausgeben", das die Lagermuster mitnennt.
  const da = stand(z, 1, { status: 'geliefert', geliefertAm: vorTagen(0) });
  todos = leiteTodosAb({ bestellzeilen: [z], statusAlle: da }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['rausgeben']);
  assert.match(todos[0].kontext, /zusammen mit aus dem Musterlager \(Regal B\): Testlino Linoleumboden: Grau/);
  assert.equal(werWartet({ bestellzeilen: [z], statusAlle: da }, { jetzt: JETZT }).wir[0].schritt, 'An Kunden rausgeben', 'Wer wartet sagt dasselbe wie das To-do');
});

test('Sicht "Alles": wirklich alles - auch normale Laden-Arbeit, die die fruehere Inhaber-Sicht verschwieg', () => {
  const neu = zeile({ name: 'Kunde Neu', tage: 0 });
  const quellen = { bestellzeilen: [neu], aufgaben: AUFGABEN, freigaben: FREIGABEN };
  const alles = leiteTodosAb(quellen, { sicht: 'alles', ich: 'chef', alle: true, jetzt: JETZT });
  const laden = leiteTodosAb(quellen, { sicht: 'laden', ich: 'chef', alle: true, jetzt: JETZT });
  const website = leiteTodosAb(quellen, { sicht: 'website', ich: 'chef', alle: true, jetzt: JETZT });
  assert.ok(alles.some(t => t.id === `bestellen:${neu.orderId}:ware`), 'neue bezahlte Bestellung steht in Alles');
  for (const t of [...laden, ...website]) assert.ok(alles.some(x => x.id === t.id), `${t.id} fehlt in Alles`);
  assert.ok(alles.some(t => t.art === 'freigabe'), 'Freigaben gehoeren zu Alles');
  assert.equal(zaehleTodos(quellen, { ich: 'chef', jetzt: JETZT }).alles, alles.length, 'Chip-Zahl = Listenlaenge');
});

test('Service-Anfrage bleibt nach Erstkontakt sichtbar, nur neue werden nach 1/3 Tagen gelb/rot', () => {
  const tag = n => vorTagen(n).slice(0, 10);
  const serviceanfragen = [
    { id: 'S-001', status: 'neu', leistung: 'treppe', quelle: 'formular', name: 'Testkundin', plz: '16515', telefon: '0000', erstelltAm: vorTagen(0) },
    { id: 'S-002', status: 'neu', leistung: 'verlegeservice', quelle: 'werbung', email: 'x@example.invalid', datum: tag(4) },
    { id: 'S-003', status: 'kontaktiert', leistung: 'aufmass', quelle: 'telefon', name: 'Schon dran', erstelltAm: vorTagen(9), naechsterSchritt: 'Aufmaß vereinbaren' },
    { id: 'S-004', status: 'termin', leistung: 'aufmass', quelle: 'telefon', name: 'Termin', erstelltAm: vorTagen(8) },
    { id: 'S-005', status: 'angebot', leistung: 'treppe', quelle: 'telefon', name: 'Angebot', erstelltAm: vorTagen(7) },
    { id: 'S-006', status: 'gewonnen' }, { id: 'S-007', status: 'verloren' },
  ];
  const todos = leiteTodosAb({ serviceanfragen }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(todos.map(t => t.id), ['service:S-002', 'service:S-003', 'service:S-004', 'service:S-005', 'service:S-001']);
  assert.equal(todos[0].ton, 'crit');
  assert.equal(todos[0].titel, 'Bei x@example.invalid melden: neue Anfrage Verlegeservice');
  assert.match(todos[0].kontext, /Werbung · eingegangen vor 4 Tagen · nur E-Mail/);
  const neu = todos.find(t => t.id === 'service:S-001');
  assert.equal(neu.ton, '');
  assert.equal(neu.titel, 'Bei Testkundin, 16515 melden: neue Anfrage Treppe');
  assert.deepEqual(neu.knopf, { text: 'Anfrage öffnen', href: '#/kunden?tab=service&anfrage=S-001' });
  assert.equal(todos[1].titel, 'Schon dran: Aufmaß vereinbaren');
  assert.equal(todos[2].titel, 'Termin: Nächsten Schritt klären');
  assert.match(todos[3].kontext, /Treppe · Angebot/);
  assert.ok(todos.slice(1).every(t => t.ton === ''), 'keine erfundene Ueberfaelligkeit aus dem Anfragedatum');
  assert.equal(zaehleTodos({ serviceanfragen }, { jetzt: JETZT }).laden, 5);
});

test('Liefertermin bestaetigt: vorher Lieferant dran (kein Nachhaken), danach wir - in To-do und Wartespalte gleich', () => {
  const zukunft = zeile({ name: 'Termin Zukunft', tage: 20 });
  const vorbei = zeile({ name: 'Termin vorbei', tage: 20 });
  const statusAlle = {
    ...stand(zukunft, 0, { status: 'bestellt', bestelltAm: vorTagen(19), beschaffung: { liefertermin: '2026-10-25' } }),
    ...stand(vorbei, 0, { status: 'bestellt', bestelltAm: vorTagen(19), beschaffung: { liefertermin: '2026-09-30' } }),
  };
  const todos = leiteTodosAb({ bestellzeilen: [zukunft, vorbei], statusAlle }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['liefertermin'], 'nur der ueberschrittene Termin, kein Nachhaken trotz 19 Tagen');
  const w = werWartet({ bestellzeilen: [zukunft, vorbei], statusAlle }, { jetzt: JETZT });
  assert.deepEqual(w.wir.map(z => z.name), ['Termin vorbei']);
  assert.equal(w.wir[0].schritt, 'Liefertermin überschritten');
  assert.deepEqual(w.lieferant.map(z => [z.name, z.schritt]), [['Termin Zukunft', 'Ware kommt bis 25.10.2026']]);
});

test('Termin laut Auftragsbestaetigung: "Wartet auf andere" zeigt kein rotes Alter, solange die Ware im Plan ist', () => {
  const ab = (liefertermin, angaben = { art: 'ankunft' }) => ({ belegvermerke: { ab: { belegId: 'b1', datum: vorTagen(18), liefertermin, angaben } } });
  const imPlan = zeile({ name: 'AB im Plan', tage: 21 });
  const gemischt = zeile({ name: 'AB und frisch', tage: 21, positionen: [{}, {}] });
  const abgelaufen = zeile({ name: 'AB vorbei', tage: 21 });
  const statusAlle = {
    ...stand(imPlan, 0, { status: 'bestellt', bestelltAm: vorTagen(20), ...ab('2026-10-11') }),
    ...stand(gemischt, 0, { status: 'bestellt', bestelltAm: vorTagen(20), ...ab('2026-10-11') }),
    ...stand(gemischt, 1, { status: 'bestellt', bestelltAm: vorTagen(3) }),
    ...stand(abgelaufen, 0, { status: 'bestellt', bestelltAm: vorTagen(20), ...ab('2026-09-28') }),
  };
  const w = werWartet({ bestellzeilen: [imPlan, gemischt, abgelaufen], statusAlle }, { jetzt: JETZT });
  assert.deepEqual(w.lieferant.map(z => [z.name, z.schritt, z.alterTage, z.ton, z.liefertermin]), [
    ['AB und frisch', 'Ware bestellt', 3, '', null],
    ['AB im Plan', 'Ware laut AB bis 11.10.2026 erwartet', null, '', '2026-10-11'],
  ], 'gezaehlt wird nur, was ohne Termin wartet');
  // Termin der AB verstrichen: wieder die uebliche Wartezeit - nach 20 Tagen sind wir dran.
  assert.deepEqual(w.wir.map(z => [z.name, z.schritt, z.alterTage]), [['AB vorbei', 'Nachhaken', 20]]);
});

test('Routinen als Mac-Dienst: gestoerte oder stumme Routinen werden ein rotes Website-To-do, sonst nichts', () => {
  const stunden = h => new Date(JETZT.getTime() - h * 3_600_000).toISOString();
  const mit = routinen => leiteTodosAb({ shopwache: { verfuegbar: false, routinen } }, { sicht: 'website', jetzt: JETZT });
  const gut = [{ id: 'fehlermeldungen', titel: 'Fehlermeldungen → Werkbank', ok: true, stumm: false, zeit: stunden(1), seit: stunden(30) },
    { id: 'daten-gesundheit', titel: 'Datenstand des Sync-Dienstes', ok: true, stumm: false, zeit: stunden(2), seit: stunden(48) }];
  assert.deepEqual(mit(gut), []);
  assert.deepEqual(mit([]), []);
  assert.deepEqual(mit(undefined), []);

  const rot = mit([...gut, { id: 'lieferbelege', titel: 'Lieferbelege aus dem Postfach', ok: false, meldung: 'Werkzeug abgelehnt: Write', zeit: stunden(1), seit: vorTagen(2) }]);
  assert.equal(rot.length, 1);
  assert.equal(rot[0].id, 'routinen');
  assert.equal(rot[0].ton, 'crit');
  assert.equal(rot[0].titel, 'Mac-Dienst gestört: Lieferbelege aus dem Postfach');
  assert.equal(rot[0].kontext, 'Werkzeug abgelehnt: Write · Eine automatische Aufgabe am Mac läuft nicht mehr. Der Inhaber sagt Claude im Chat Bescheid („Mac-Dienst gestört“), dann wird es repariert.');
  // Rundgang 29.10. (A5): kein rotes To-do ohne Weg - der Knopf fuehrt zur Liste in der Shop-Kontrolle.
  assert.deepEqual(rot[0].knopf, { text: 'Ansehen', href: '#/shopwache' });
  assert.equal(rot[0].alterTage, 2);

  // Stumm (der Server rechnet mit Zeitfenster, operations/lib/routinen.mjs routinenStand): Text und Alter vom Server.
  const stumm = mit([{ ...gut[0], stumm: true, stummSeit: vorTagen(3), stummText: 'seit 72 Stunden kein erfolgreicher Lauf (zuletzt: wartet auf Nachziehen)' },
    { ...gut[1], ok: false, meldung: 'Sync-Dienst meldet seit 90 Min. keinen neuen Stand', seit: stunden(2) }]);
  assert.equal(stumm[0].titel, 'Mac-Dienst: 2 Routinen gestört');
  assert.equal(stumm[0].kontext, 'seit 72 Stunden kein erfolgreicher Lauf (zuletzt: wartet auf Nachziehen) · außerdem Datenstand des Sync-Dienstes · Eine automatische Aufgabe am Mac läuft nicht mehr. Der Inhaber sagt Claude im Chat Bescheid („Mac-Dienst gestört“), dann wird es repariert.');
  assert.equal(stumm[0].alterTage, 3, 'Alter ab dem letzten Erfolg bzw. der Einrichtung');
  assert.equal(mit([{ ...gut[0], stumm: true }])[0].kontext, 'zu lange kein erfolgreicher Lauf · Eine automatische Aufgabe am Mac läuft nicht mehr. Der Inhaber sagt Claude im Chat Bescheid („Mac-Dienst gestört“), dann wird es repariert.');
  // Rot: der Inhaber sieht es auf seiner Startseite, im Laden zaehlt es nicht.
  assert.equal(leiteTodosAb({ shopwache: { routinen: [{ ...gut[0], ok: false, meldung: 'x' }] } }, { sicht: 'inhaber', jetzt: JETZT }).length, 1);
  assert.deepEqual(leiteTodosAb({ shopwache: { routinen: [{ ...gut[0], ok: false, meldung: 'x' }] } }, { sicht: 'laden', jetzt: JETZT }), []);
});

test('Rundgang 29.10.: gestoerteRoutinen nennt alle; Speicher-Handlung ohne ueberholte Rueckfrage (w-170)', async () => {
  const { gestoerteRoutinen } = await import('../lib/todos.mjs');
  const liste = [{ titel: 'A', ok: false, meldung: 'kaputt', seit: 'x' }, { titel: 'B', ok: true }, { titel: 'C', stumm: true, stummText: 'still', stummSeit: 'y' }];
  assert.deepEqual(gestoerteRoutinen(liste).map(r => [r.titel, r.text, r.seit]), [['A', 'kaputt', 'x'], ['C', 'still', 'y']]);
  assert.deepEqual(gestoerteRoutinen(undefined), []);
  const h = speicherHinweis({ ampel: 'gelb', freiGiB: 29, belegtProzent: 94 });
  assert.doesNotMatch(h.handlung, /Rückfrage/);
  assert.match(h.handlung, /Claude Bescheid geben: „Speicher aufräumen“/);
});

test('Musterautomatik: laenger als einen Werktag aus demselben Grund wird ein rotes To-do statt "bestellen"', () => {
  // 01.10.2026 ist ein Donnerstag: Di 29.09. -> 2 Werktage, Mi 30.09. -> 1 Werktag.
  const muster = (z, grund, seit, i = 0) => { (z.musterAutomatik ||= { klaeren: [] }).klaeren.push({ lineItemIds: [z.auftrag.positionen[i].lineItemId], grund, seit }); return z; };
  const pos = { istMuster: true, lieferant: 'E', titel: 'Muster: Testvelours' };
  const a = muster(zeile({ name: 'Kunde Eins', tage: 2, positionen: [pos] }), 'Testgrund fehlt', '2026-09-29T09:00:00');
  const b = muster(zeile({ name: 'Kunde Zwei', tage: 3, positionen: [pos] }), 'Testgrund fehlt', '2026-09-28T09:00:00');
  const frisch = muster(zeile({ name: 'Kunde Drei', tage: 1, positionen: [pos] }), 'Testgrund fehlt', '2026-09-30T09:00:00');
  const todos = leiteTodosAb({ bestellzeilen: [a, b, frisch] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos).sort(), ['bestellen', 'muster_klaeren']);
  const t = todos.find(x => x.art === 'muster_klaeren');
  assert.equal(t.ton, 'crit');
  assert.equal(t.titel, '2 Muster hängen: Testgrund fehlt');
  assert.match(t.kontext, /Kunde Eins, Kunde Zwei · .*seit 3 Werktagen/);
  assert.deepEqual(t.knopf, { text: 'Ansehen', href: '#/kunden?tab=bestellungen&bart=muster' });
  assert.match(todos.find(x => x.art === 'bestellen').kontext, /Kunde Drei/, 'erst ein Werktag: bleibt normales Bestellen');
});

test('Musterautomatik: von Hand bestellt, Wochenende und Faelle ohne Position erzeugen kein To-do', () => {
  const pos = { istMuster: true, lieferant: 'E', titel: 'Muster: Testvelours' };
  const klaeren = (z, seit) => { z.musterAutomatik = { klaeren: [{ lineItemIds: [z.auftrag.positionen[0].lineItemId], grund: 'Testgrund', seit }] }; return z; };
  const bestellt = klaeren(zeile({ tage: 9, positionen: [pos] }), vorTagen(9));
  const statusAlle = stand(bestellt, 0, { status: 'bestellt', bestelltAm: vorTagen(1) });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [bestellt], statusAlle }, { sicht: 'laden', jetzt: JETZT })), []);
  // Sa 03.10. bis Mo 05.10.: nur ein Werktag.
  const wochenende = klaeren(zeile({ tage: 0, positionen: [pos] }), '2026-10-03T09:00:00');
  assert.ok(!arten(leiteTodosAb({ bestellzeilen: [wochenende] }, { sicht: 'laden', jetzt: new Date('2026-10-05T10:00:00') })).includes('muster_klaeren'));
  const ohnePosition = zeile({ tage: 5, positionen: [pos] });
  ohnePosition.musterAutomatik = { klaeren: [{ grund: 'Bestellumfang geändert', seit: vorTagen(5) }] };
  assert.ok(!arten(leiteTodosAb({ bestellzeilen: [ohnePosition] }, { sicht: 'laden', jetzt: JETZT })).includes('muster_klaeren'));
});

// Liegengebliebene Bestellungen (03.11.: bezahlte Ware lag unbemerkt, Bestelltes stand als "bestellen").
const belegZeile = (z, felder = {}) => ({ orderId: z.orderId, lieferant: 'A', nurMuster: false, ab: null, lieferschein: null, ...felder });

test('Ware ohne Status und ohne Beleg: "kein zugeordneter Beleg" steht nur, wenn die Belege geladen sind', () => {
  const z = zeile({ name: 'Kunde Roh', tage: 4 });
  const ohne = leiteTodosAb({ bestellzeilen: [z] }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.doesNotMatch(ohne.kontext, /kein Beleg/);
  const mit = leiteTodosAb({ bestellzeilen: [z], belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.match(mit.kontext, /kein zugeordneter Beleg/);
  assert.doesNotMatch(mit.kontext, /Postfach/);
  assert.equal(mit.ton, 'crit');
});

test('Ware ohne Status, aber mit Beleg: abhaken statt bestellen, Lieferschein ab 4 Tagen rot', () => {
  const z = zeile({ name: 'Kunde Beleg', tage: 5 });
  const belegZeilen = [belegZeile(z, { ab: { art: 'ab', datum: vorTagen(5) }, lieferschein: { art: 'lieferschein', datum: vorTagen(1) } })];
  const frisch = leiteTodosAb({ bestellzeilen: [z], belegZeilen }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.match(frisch.titel, /Laut Beleg bestellt, im Einkauf abhaken: .* Kunde Beleg/);
  assert.match(frisch.kontext, /AB .* · LS /);
  assert.equal(frisch.ton, 'warn', 'Lieferschein von gestern: gelb');
  belegZeilen[0].lieferschein.datum = vorTagen(4);
  const alt = leiteTodosAb({ bestellzeilen: [z], belegZeilen }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.equal(alt.ton, 'crit');
  assert.match(alt.kontext, /noch nicht raus/);
  const avis = leiteTodosAb({ bestellzeilen: [z], belegZeilen: [belegZeile(z, { lieferschein: { art: 'avis', datum: vorTagen(5) } })] }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.equal(avis.ton, 'warn', 'Avis kuendigt nur an: bleibt gelb');
  assert.doesNotMatch(avis.kontext, /noch nicht raus/);
});

test('Ware bestellt ohne AB: ab 2 Werktagen nachfassen, nicht bei Beleg, Termin, geprüfter AB oder fehlenden Belegen', () => {
  const z = zeile({ name: 'Kunde Still', tage: 9 });
  const statusAlle = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(4) });
  const todos = leiteTodosAb({ bestellzeilen: [z], statusAlle, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(todos), ['keine_bestaetigung']);
  assert.equal(todos[0].ton, 'warn');
  assert.match(todos[0].titel, /AB fehlt – beim Lieferanten nachfassen: .* Kunde Still/);
  const mitAb = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(4), beschaffung: { ab: { nummer: 'AB-7', pruefung: { menge: 'ok', masse: 'ok', lieferweg: 'ok', zuschlaege: 'ok' } }, liefertermin: '2026-10-20' } });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle: mitAb, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })), [], 'geprüfte AB: kein Nachfassen');
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'laden', jetzt: JETZT })), [], 'ohne Belege nicht behaupten');
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle, belegZeilen: [belegZeile(z, { ab: { art: 'ab', datum: vorTagen(3) } })] }, { sicht: 'laden', jetzt: JETZT })), []);
  const mitTermin = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(4), beschaffung: { liefertermin: '2026-10-20' } });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle: mitTermin, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })), []);
  // JETZT ist Donnerstag: gestern bestellt = 1 Werktag (noch warten), vorgestern = 2 Werktage (nachfassen).
  const frisch = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(1) });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle: frisch, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })), []);
  const zweiWerktage = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(2) });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle: zweiWerktage, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })), ['keine_bestaetigung']);
  // Freitag bestellt, Montag geschaut: nur 1 Werktag - das Wochenende zaehlt nicht.
  const montag = new Date('2026-10-05T10:00:00');
  const freitag = stand(z, 0, { status: 'bestellt', bestelltAm: '2026-10-02T16:00:00' });
  assert.deepEqual(arten(leiteTodosAb({ bestellzeilen: [z], statusAlle: freitag, belegZeilen: [] }, { sicht: 'laden', jetzt: montag })).filter(a => a === 'keine_bestaetigung'), []);
});

test('Mehrere Warenlieferanten: die AB von A sagt nichts ueber die Ware von B', () => {
  const z = zeile({ name: 'Kunde Zwei Quellen', tage: 5, positionen: [{ lieferant: 'A', titel: 'Boden von A' }, { lieferant: 'B', titel: 'Boden von B' }] });
  const abVonA = belegZeile(z, { ab: { art: 'ab', datum: vorTagen(5) } });
  // Beide ohne Status: A zum Abhaken, B bleibt rot zum Bestellen.
  const offen = leiteTodosAb({ bestellzeilen: [z], belegZeilen: [abVonA] }, { sicht: 'laden', jetzt: JETZT });
  assert.equal(offen.length, 2);
  const bestellen = offen.find(t => /Ware bei Lieferant B bestellen/.test(t.titel));
  assert.equal(bestellen.ton, 'crit');
  assert.match(bestellen.kontext, /Boden von B/);
  assert.match(bestellen.kontext, /kein zugeordneter Beleg/);
  assert.deepEqual(bestellen.knopf, { text: 'Bestellen', href: '#/einkauf?lf=B' });
  const abhaken = offen.find(t => /Laut Beleg bestellt/.test(t.titel));
  assert.equal(abhaken.ton, 'warn');
  assert.match(abhaken.kontext, /Lieferant A · 12 m² Boden von A/);
  assert.notEqual(abhaken.id, bestellen.id);
  // Belege von beiden: je Lieferant eine Abhak-Zeile, keine Kennung doppelt.
  const beide = leiteTodosAb({ bestellzeilen: [z], belegZeilen: [abVonA, belegZeile(z, { lieferant: 'B', lieferschein: { art: 'lieferschein', datum: vorTagen(1) } })] }, { sicht: 'laden', jetzt: JETZT });
  assert.equal(beide.length, 2);
  assert.ok(beide.every(t => /Laut Beleg bestellt/.test(t.titel)));
  assert.equal(new Set(beide.map(t => t.id)).size, 2);
  // Beide bestellt, nur A bestaetigt: B bleibt als fehlender Beleg stehen.
  const statusAlle = { ...stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(4) }), ...stand(z, 1, { status: 'bestellt', bestelltAm: vorTagen(4) }) };
  const bestellt = leiteTodosAb({ bestellzeilen: [z], statusAlle, belegZeilen: [abVonA] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(bestellt), ['keine_bestaetigung']);
  assert.match(bestellt[0].kontext, /Lieferant B · 12 m² Boden von B/);
  assert.doesNotMatch(bestellt[0].kontext, /Boden von A/);
  // Beleg von B nur zu dessen Mustern: zaehlt nicht fuer die Ware.
  const nurMuster = belegZeile(z, { lieferant: 'B', nurMuster: true, ab: { art: 'ab', datum: vorTagen(2) } });
  assert.ok(leiteTodosAb({ bestellzeilen: [z], belegZeilen: [nurMuster] }, { sicht: 'laden', jetzt: JETZT }).every(t => !/Laut Beleg/.test(t.titel)));
});

test('Gesperrtes Muster: rot, Kunde informieren - statt ewig "bestellt" oder "bestellen"', () => {
  const z = zeile({ name: 'Kunde Sperre', tage: 10, positionen: [
    { istMuster: true, lieferant: 'A', titel: 'Muster Testvelours', farbe: 'Sand' },
    { istMuster: true, lieferant: 'A', titel: 'Muster Testvelours', farbe: 'Grau' },
  ] });
  z.gesperrteMuster = [z.auftrag.positionen[0].lineItemId];
  const statusAlle = { ...stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(9) }), ...stand(z, 1, { status: 'geliefert', geliefertAm: vorTagen(1) }) };
  const todos = leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'laden', jetzt: JETZT });
  const t = todos.find(x => x.art === 'muster_gesperrt');
  assert.equal(t.ton, 'crit');
  assert.match(t.titel, /Muster nicht lieferbar, Kunde informieren: .* Kunde Sperre/);
  assert.match(t.kontext, /Sand/);
  assert.doesNotMatch(t.kontext, /Grau/);
  assert.match(t.kontext, /Packstation/);
  assert.equal(alterText(t.alterTage, t.alterBezug), 'Kunde wartet 10 Tage', 'seit der Kundenbestellung, nicht seit der Lieferantenbestellung (#1996)');
  assert.doesNotMatch(t.kontext, /nicht verfügbar/, 'der Schritt schliesst die ganze Bestellung ab, passt bei gemischten Bestellungen nicht');
  const erledigt = { ...statusAlle, ...stand(z, 0, { status: 'erledigt' }) };
  assert.ok(!leiteTodosAb({ bestellzeilen: [z], statusAlle: erledigt }, { sicht: 'laden', jetzt: JETZT }).some(x => x.art === 'muster_gesperrt'), 'abgeschlossen: To-do weg');
});

test('w-222: To-do-Liste und Zaehler teilen Entscheidungen gleich zu', async () => {
  const { entscheidungsGruppen } = await import('../lib/model.mjs');
  const freigaben = [
    { number: 21, title: 'Liegt beim Inhaber', status: 'freigabe', open: true, owner: 'kontakt755', updatedAt: vorTagen(1) },
    { number: 22, title: 'Ohne Entscheider', status: 'freigabe', open: true, updatedAt: vorTagen(1) },
    { number: 23, title: 'Fremder Entscheider', status: 'freigabe', open: true, overdue: true, decision: { decider: 'jemand-anders' }, updatedAt: vorTagen(5) },
    { number: 24, title: 'Fremder Zustaendiger', status: 'freigabe', open: true, owner: 'jemand-anders', updatedAt: vorTagen(1) },
    { number: 25, title: 'Pruefung bleibt', status: 'review', reviewer: 'mensch', open: true, owner: 'jemand-anders', updatedAt: vorTagen(1) },
    { number: 26, title: 'Geschlossen', status: 'freigabe', open: false, updatedAt: vorTagen(1) },
  ];
  const todos = leiteTodosAb({ freigaben }, { sicht: 'alles', jetzt: JETZT }).filter(t => t.art === 'freigabe');
  assert.deepEqual(todos.map(t => t.id).sort(), ['freigabe:21', 'freigabe:22', 'freigabe:25']);
  assert.ok(!todos.some(t => t.ton === 'crit'), 'die ueberfaellige fremde Entscheidung ist hier nicht rot');
  const g = entscheidungsGruppen(freigaben);
  assert.deepEqual(g.fuerDich.map(t => t.number), [21, 22]);
  assert.deepEqual(g.beiAnderen.map(t => t.number), [23, 24]);
});

test('Lieferantenstand: angefragte Ware statt „bestellen“, nach 2 Werktagen nachfassen; abweichende AB als eigenes To-do', () => {
  const z = zeile({ name: 'Kunde Anfrage', tage: 1 });
  const anfrage = am => stand(z, 0, { beschaffung: { anfrage: { am, lieferant: 'Lieferant A' } } });
  const frisch = leiteTodosAb({ bestellzeilen: [z], statusAlle: anfrage('2026-09-30'), belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(frisch), ['anfrage']);
  assert.equal(frisch[0].ton, '');
  assert.match(frisch[0].titel, /Lieferant angefragt, Antwort offen: .* Kunde Anfrage/);
  assert.match(frisch[0].kontext, /Lieferant A · .* · angefragt am 30\.09\.2026/);
  const alt = leiteTodosAb({ bestellzeilen: [z], statusAlle: anfrage('2026-09-29'), belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT })[0];
  assert.equal(alt.ton, 'warn');
  assert.match(alt.titel, /Anfrage nachfassen/);
  const abw = stand(z, 0, { status: 'bestellt', bestelltAm: vorTagen(1), beschaffung: { liefertermin: '2026-10-20', ab: { nummer: 'AB-3', pruefung: { menge: 'ok', masse: 'ok', lieferweg: 'abweichung', zuschlaege: 'ok' }, abweichung: 'AB sagt Abholung', geprueftAm: vorTagen(0) } } });
  const t = leiteTodosAb({ bestellzeilen: [z], statusAlle: abw, belegZeilen: [] }, { sicht: 'laden', jetzt: JETZT });
  assert.deepEqual(arten(t), ['ab_abweichung']);
  assert.match(t[0].kontext, /Abweichung: AB sagt Abholung/);
});

test('Gesperrtes Muster ohne Artikelnummer: kein "Zuerst klären", sondern "Muster nicht lieferbar" (Review 06.11.2026)', () => {
  // Wie #T1110: m1 gesperrt und ohne Großhändler-ID (einziger roter Grund), m2 geliefert.
  const z = zeile({ name: 'Kunde Sperre', tage: 4, ampel: 'rot', hinweise: ['1 Position(en) ohne Großhändler-ID'], positionen: [
    { istMuster: true, lieferant: 'UNGEKLAERT', titel: 'Muster Testfliese', farbe: 'Senf' },
    { istMuster: true, lieferant: 'A', titel: 'Muster Testfliese', farbe: 'Gelb' },
  ] });
  const [m1] = z.auftrag.positionen.map(p => p.lineItemId);
  Object.assign(z.auftrag, { ohneIdPositionen: [m1], ampelOhneIdGrund: 'gruen' });
  z.gesperrteMuster = [m1];
  const statusAlle = stand(z, 1, { status: 'geliefert', geliefertAm: vorTagen(1) });
  const todos = leiteTodosAb({ bestellzeilen: [z], statusAlle }, { sicht: 'laden', jetzt: JETZT });
  assert.ok(!todos.some(t => t.art === 'blockiert'), 'kein "Zuerst klären" fuer ein Muster, das nie bestellt wird');
  const t = todos.find(x => x.art === 'muster_gesperrt');
  assert.ok(t, 'To-do "Muster nicht lieferbar" entsteht');
  assert.deepEqual(t.musterSchluessel, [`${z.orderId}::${m1}`]);
  assert.ok(!werWartet({ bestellzeilen: [z], statusAlle }, { jetzt: JETZT }).wir.some(x => x.schritt === 'Zuerst klären'));
  // Ohne Sperrliste bleibt die Bestellung blockiert.
  const ohne = { ...z, gesperrteMuster: [] };
  assert.ok(leiteTodosAb({ bestellzeilen: [ohne], statusAlle }, { sicht: 'laden', jetzt: JETZT }).some(x => x.art === 'blockiert'));
});

test('Produktdaten-Pruefung: nur neue Befunde werden EIN Website-To-do mit Link ins Lexikon', () => {
  const mit = befunde => leiteTodosAb({ shopwache: { verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [], produktpruefung: { geprueftAm: vorTagen(0), befunde } } }, { sicht: 'website', jetzt: JETZT });
  const b = (regel, handle, tage) => ({ regel, handle, titel: `Titel ${handle}`, schluessel: `${regel}|${handle}`, seit: vorTagen(tage) });
  const r = mit([b('bild', 'eins', 0), b('einkauf', 'zwei', 2), { ...b('einkauf', 'zwei', 2), schluessel: 'einkauf|zwei-b' }, b('bild', 'alt', 30)]);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'produktpruefung');
  assert.equal(r[0].ton, 'warn');
  assert.equal(r[0].titel, 'Produktdaten: 3 neue Punkte zu prüfen');
  assert.equal(r[0].kontext, '1 ohne Bild, 2 ohne Lieferant oder Artikelnummer · Titel eins; Titel zwei');
  assert.equal(r[0].knopf.href, '#/lexikon?handle=eins');
  const preis = mit([b('bild', 'eins', 0), b('preis', 'drei', 0)]);
  assert.equal(preis[0].ton, 'crit');
  assert.equal(preis[0].knopf.href, '#/lexikon?handle=drei', 'ohne Preis geht vor');
  assert.equal(mit([b('farbe-bild', 'vier', 0), b('nicht-im-shop', 'fuenf', 0)])[0].kontext, '1 aktiv, aber nicht im Shop sichtbar, 1 Farbe ohne Bild · Titel fuenf; Titel vier');
  assert.match(mit([b('bild', 'eins', 6)])[0].titel, /1 neuer Punkt zu prüfen/);
  assert.deepEqual(mit([b('bild', 'alt', 7)]), [], 'bekannter Stand wird nicht weiter gemeldet');
  assert.deepEqual(mit([]), []);
});

test('Lieferzeit im Shop pruefen: frische AB braucht laenger als die Produktseite sagt - EIN Website-To-do, das von selbst endet', () => {
  const ab = (liefertermin, tageAlt = 1) => ({ status: 'bestellt', ueber: 'kunde', bestelltAm: vorTagen(12), belegvermerke: { ab: { belegId: 'b1', datum: vorTagen(tageAlt), quelle: 'beleg', liefertermin, angaben: { art: 'ankunft' } } } });
  const zeile = (nr, handle, eintrag, shop = 'ca. 2–3 Wochen (Fertigung beim Hersteller)') => ({ orderId: `gid://o/${nr}`, orderName: `#${nr}`, datum: vorTagen(14), zahlungsstatus: 'PAID', offen: true, tags: { beratung: [], typ: [], sonstige: [] },
    auftrag: { id: `gid://o/${nr}`, name: `#${nr}`, positionen: [{ lineItemId: 'l1', titel: `Teppich ${handle}`, handle, route: 'DROPSHIP', lieferant: 'D' }] }, positionsstatus: { l1: eintrag }, shopLieferzeit: { l1: shop } });
  const mit = zeilen => leiteTodosAb({ bestellzeilen: zeilen }, { sicht: 'website', jetzt: JETZT }).filter(t => t.art === 'lieferzeit_shop');
  // Bestellt vor 14 Tagen (17.09.), Shop 2–3 Wochen -> spätestens 08.10.; AB nennt den 30.10.
  const r = mit([zeile(1001, 'cover', ab('2026-10-30'))]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].id, r[0].bereich, r[0].ton], ['lieferzeit-shop', 'website', 'warn']);
  assert.equal(r[0].titel, 'Lieferzeit im Shop prüfen: Teppich cover');
  assert.equal(r[0].kontext, 'Teppich cover: im Shop 2–3 Wochen, laut AB rund 6 Wochen (#1001)');
  assert.equal(r[0].knopf.href, '#/lexikon?handle=cover');
  assert.equal(r[0].orderIds, undefined, 'kein Problem der Bestellung: die Bestellliste bleibt davon unberührt');
  const zwei = mit([zeile(1001, 'cover', ab('2026-10-30')), zeile(1002, 'cover', ab('2026-11-13')), zeile(1003, 'earth', ab('2026-10-30'))]);
  assert.equal(zwei.length, 1);
  assert.equal(zwei[0].titel, 'Lieferzeit im Shop prüfen: 2 Produkte');
  assert.match(zwei[0].kontext, /^Teppich cover: im Shop 2–3 Wochen, laut AB rund 8 Wochen \(#1002, #1001\); Teppich earth: /);
  // Passt die AB, ist die AB alt, steht im Shop schon die längere Zeit oder ist die Ware da: kein To-do.
  assert.deepEqual(mit([zeile(1001, 'cover', ab('2026-10-06'))]), []);
  assert.deepEqual(mit([zeile(1001, 'cover', ab('2026-10-30', 20))]), []);
  assert.deepEqual(mit([zeile(1001, 'cover', ab('2026-10-30'), 'ca. 5–7 Wochen')]), []);
  assert.deepEqual(mit([zeile(1001, 'cover', { ...ab('2026-10-30'), status: 'geliefert' })]), []);
  assert.deepEqual(mit([]), []);
});

test('Chip Büro (w-234) und Technik (23.12.2026): Laden + Website + Büro + Technik = Alles; Technik-Freigaben nicht im Büro', () => {
  const quellen = { bestellzeilen: [zeile({})], aufgaben: AUFGABEN, freigaben: FREIGABEN };
  const z = zaehleTodos(quellen, { ich: 'chef', jetzt: JETZT });
  assert.ok(z.technik > 0, 'Freigaben zaehlen als Technik');
  assert.equal(z.laden + z.website + z.buero + z.technik, z.alles);
  const buero = leiteTodosAb(quellen, { sicht: 'buero', ich: 'chef', alle: true, jetzt: JETZT });
  assert.equal(buero.length, z.buero, 'Chip-Zahl = Listenlaenge');
  assert.ok(buero.every(t => t.bereich === 'buero'));
  assert.ok(!buero.some(t => t.art === 'freigabe'), 'keine GitHub-Freigabe in der Sicht Büro (Laden-PC)');
  const technik = leiteTodosAb(quellen, { sicht: 'technik', ich: 'chef', alle: true, jetzt: JETZT });
  assert.equal(technik.length, z.technik);
  assert.ok(technik.length && technik.every(t => t.art === 'freigabe'));
  assert.ok(leiteTodosAb(quellen, { sicht: 'inhaber', ich: 'chef', jetzt: JETZT }).some(t => t.art === 'freigabe'), 'Inhaber-Sicht behaelt die Freigaben');
});

test('Shop-Wache: rot -> gesperrt -> gruen - Stoerung bleibt Problem, blockierte Nachpruefung getrennt', () => {
  const rot = { verfuegbar: true, ampel: 'rot', geprueftAm: vorTagen(0), befunde: [{ art: 'kritisch', titel: 'Warenkorb nicht erreichbar' }] };
  const gesperrt = { verfuegbar: true, ampel: 'gesperrt', geprueftAm: vorTagen(0), nachpruefungBlockiert: true, befunde: [
    { art: 'kritisch', titel: 'Warenkorb nicht erreichbar', unbestaetigt: true },
    { art: 'gesperrt', titel: 'Startseite: Bot-Prüfung von Shopify, später nochmal' },
  ] };
  const finde = (sw) => leiteTodosAb({ shopwache: sw }, { sicht: 'website', jetzt: JETZT }).filter(t => t.art === 'shopwache');
  assert.equal(finde(rot)[0].ton, 'crit');
  const mitte = finde(gesperrt);
  assert.equal(mitte.length, 1);
  assert.equal(mitte[0].ton, 'crit');
  assert.match(mitte[0].titel, /Nachprüfung blockiert/);
  assert.match(mitte[0].kontext, /Warenkorb nicht erreichbar/);
  assert.match(mitte[0].kontext, /Bot-Prüfung/);
  // nur Bot-Pruefung ohne alte Stoerung: kein Problem
  assert.equal(finde({ verfuegbar: true, ampel: 'gesperrt', geprueftAm: vorTagen(0), befunde: [{ art: 'gesperrt', titel: 'x' }] }).length, 0);
  assert.equal(finde({ verfuegbar: true, ampel: 'gruen', geprueftAm: vorTagen(0), befunde: [] }).length, 0);
});
