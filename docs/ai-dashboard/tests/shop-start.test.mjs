import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { problemeBlock, problemOrderIds, rotMuster, nurProbleme } from '../ansichten/heute/probleme.mjs';
import { aufraeumenBlock, aufraeumenUnterProblem } from '../ansichten/heute/aufraeumen.mjs';
import { arbeitsquellenStand } from '../lib/arbeitsquellen.mjs';
import { selbstAbschickenStand, selbstAbschickenBlock } from '../ansichten/heute/selbst-abschicken.mjs';
import { rausgebenOhne } from '../lib/todos.mjs';
import { meineAufgabenBlock } from '../ansichten/heute/meine-aufgaben.mjs';
import { lieferantName as lieferantAnzeige } from '../lib/einkauf-lieferanten.mjs';
import { buendleStoerungen, betriebTodos } from '../lib/stoerungen.mjs';

const quelle = fs.readFileSync(new URL('../ansichten/heute.mjs', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from ['"][^'"]+['"];\n/gm, '').replace(/^export\s/gm, '');
function start(query = '', session = {}, { todos = [], abgleich = null, bestellungen = undefined, auftragsstatus = undefined, echtesAufraeumen = false, heuteDaten = {}, lexware = undefined } = {}) {
  const geladen = [], bloecke = [], sichten = [], waren = {};
  const rolle = session.benutzer?.rolle || 'inhaber';
  // Spiegel von ANSICHT_ROLLEN (kern/router.mjs): Shop-Kontrolle, Technik und Genossenschaften nur beim Inhaber.
  const darfAnsicht = name => rolle === 'inhaber' || !['shopwache', 'arbeit', 'akquise', 'insights', 'ausschreibungen'].includes(name);
  const ensure = ['KundenBestellungen', 'EinkaufAuftragsstatus', 'EinkaufBestellungen', 'HeuteLieferanten',
    'MusterPacken', 'MusterAnrufe', 'Aktualisierung', 'HeuteMusterTexte', 'KundenRueckrufe', 'KundenFaelle', 'Serviceanfragen',
    'HeuteAufgaben', 'LadenZahlen', 'ShopifyAbgleich', 'EinkaufKennzahlen', 'Shopwache', 'Akquise', 'Ausschreibungen', 'Belege', 'LexwareAngebote', 'HeuteAmpel'];
  const kontext = Object.fromEntries(ensure.map(n => [`ensure${n}`, () => geladen.push(n)]));
  const state = { route: { view: 'heute', params: new URLSearchParams(query) }, session, tasks: [] };
  const block = name => () => { bloecke.push(name); return `<div>${name}</div>`; };
  const api = vm.runInNewContext(quelle + '\ndatenstandZeile=()=>"Datenstand"; viewAlltag=()=>"Expliziter Alltag"; ({viewHeute})', {
    ...kontext, state, einkauf: { auftragsstatus }, kunden: { bestellungen, lexware }, heuteDaten, lieferantAnzeige,
    // "Von uns abschicken" (#1995): die echten, reinen Funktionen - ohne Bestellstand kein Block.
    selbstAbschickenStand, selbstAbschickenBlock, rausgebenOhne, meineAufgabenBlock,
    musterNachfassenStand: () => ({ offen: [], erledigt: [], abgemeldet: [] }),
    versandLaeuft: () => null, startBestellarbeit: () => ({}),
    musterAutomatikBlock: () => '',
    // Rundgang 06.11. (#1996): die Erfolge der Musterautomatik als Zeile im Hintergrund, die Anrufzahl im Musterblock.
    musterAutomatikZeile: () => '<div class="heute-hg-zeile">Musterautomatik</div>', musterAnrufeOffen: () => 24,
    warenbestellungenBlock: o => { Object.assign(waren, o); bloecke.push('Waren'); return '<div>Waren</div>'; }, bestellarbeitBlock: o => { bloecke.push('Muster'); return `<div>Muster</div><div>Anrufe ${o.anrufe}</div>`; },
    aufraeumenBlock: echtesAufraeumen ? aufraeumenBlock : block('Aufräumen'), shopNacharbeitBlock: block('Nacharbeit'),
    istNurLesend: () => false, darfAnsicht,
    // Rote To-dos oben (w-206): echte problemeBlock, die Ableitung liefert die uebergebenen To-dos.
    problemeBlock, problemOrderIds, rotMuster, nurProbleme, rotstand: { neu: new Set(), vortag: null }, meldeRotstand: () => {}, seitText: () => 'seit gestern', aufraeumenUnterProblem, arbeitsquellenStand, shopifyAbgleich: { daten: abgleich }, leiteTodosAb: (q, opt) => { sichten.push(opt.sicht); return todos; }, sortiereTodos: x => x,
    nachfassTodo: () => ({}), belegTodos: () => [], rechnungTodos: () => [], shopifyAbgleichTodos: () => [], datenstandTodo: () => [], veralteteQuellen: () => [], buendleStoerungen, betriebTodos,
    belege: { daten: null }, stornoIds: () => null, belegWarnung: () => 'Ampel der Liste', ausschreibungen: { daten: null }, ausschreibungenQuelle: () => ({ verfuegbar: true }), akquiseFaellig: () => [], hausverwaltungenFaellig: () => [], hinweisText: x => x, sichtFuer: () => 'laden',
    esc: s => String(s ?? ''), alterText: t => `${t} Tage`,
    // Inhaberzeile (Rundgang 26.10., #44): eigener Baustein, hier nur ihr Platz und ihre Abrufe.
    // Restrollen-Zeile (2026-11-06): eigener Baustein mit eigenem Test (sonderposten-restrollen.test.mjs).
    restrollenZeile: () => '',
    // Fragen von Claude (Werkbank): eigener Baustein in ansichten/freigaben.mjs, Test werkbank-fragen-ansicht.test.mjs.
    werkbankFragenZeile: () => '',
    // Freigabe-Liste (2026-12-03): eigener Baustein, Test vorbereitet-liste-ansicht.test.mjs; hier nur Platz und Abruf.
    // Seit 23.12.2026 (Paket CC-ROLLEN-BAU) die Laden-Liste fuer alle ausser "lesen", auch am Notzugang des Laden-PCs.
    ensureFreigabenListe: o => geladen.push(`FreigabenListe${o?.fuer === 'laden' ? '-laden' : ''}`), vorbereitetBlock: o => { bloecke.push(`Vorbereitet${o?.kompakt ? '-kompakt' : ''}${o?.fuer === 'laden' ? '-laden' : ''}`); return '<div>Vorbereitet</div>'; },
    darfVorbereitet: () => session?.benutzer?.rolle !== 'lesen', vorbereitetOffen: () => 2,
    // Seit gestern / Kundenanliegen (23.12.2026): eigene Bausteine mit eigenen Tests (uebergabe*.test.mjs, kundenanliegen.test.mjs).
    seitGesternKarte: () => '', ensureSeitGestern: () => {}, ueb: {}, kundenanliegen: () => [], kundenanliegenZeile: () => '',
    warenkennzahlBlock: block('Warenkennzahl'), inhaberZeile: o => { waren.inhaber = o; bloecke.push('Inhaberzeile'); return '<div>Inhaberzeile</div>'; }, lexwareFaelligAnzahl: () => 3, lexwareWartenAnzahl: () => 1,
    // Rollenregel der Angebots-Ansicht (darfLexware, Test cc-rundgang-fix.test.mjs).
    darfLexware: () => ['inhaber', 'mitarbeiter'].includes(rolle), angeboteZeile: o => { waren.angebote = o; bloecke.push('Angebote'); return '<div>Angebote</div>'; }, nebenbereichZusatz: () => ' · 2 offene Anfragen', shopwache: { daten: null },
  });
  return { html: api.viewHeute(), geladen, bloecke, sichten, waren };
}

test('Shop ist Standard und Waren stehen vor Mustern, danach Aufraeumen und vorhandene Nacharbeit', () => {
  const r = start('', { benutzer: { name: 'Test', rolle: 'mitarbeiter' } });
  assert.match(r.html, />Heute<\/h1>/);
  assert.ok(r.html.indexOf('Meine Aufgaben') < r.html.indexOf('<div>Waren</div>'), 'Kacheln ganz oben');
  // Mitarbeiter: die Freigabe-Liste (2026-12-03) steht nach den Waren, vor den Mustern.
  assert.deepEqual(r.bloecke, ['Waren', 'Vorbereitet-kompakt-laden', 'Muster', 'Aufräumen', 'Nacharbeit']);
  assert.equal(r.waren.warnungFuer(), 'Ampel der Liste', 'Storno und AB-Abweichung kommen aus der Bestellliste');
  assert.ok(r.geladen.includes('FreigabenListe-laden'), 'Mitarbeiter laden die Laden-Liste');
  for (const name of ['KundenBestellungen', 'EinkaufAuftragsstatus', 'EinkaufBestellungen', 'MusterPacken']) assert.ok(r.geladen.includes(name));
  // Block "Probleme" seit 08.12.2026 entfernt (Inhaber): seine Quellen laedt die Shop-Übersicht nicht mehr.
  assert.ok(!r.geladen.includes('ShopifyAbgleich'), 'ShopifyAbgleich nur noch in der Gesamtübersicht');
  // Zeile "Kundenanliegen" (23.12.2026): Rueckrufe und Stornos (Belege) zaehlen wieder auf der Shop-Übersicht.
  for (const name of ['KundenRueckrufe', 'Belege']) assert.ok(r.geladen.includes(name), `${name} fuer die Zeile Kundenanliegen`);
  // Kundenfaelle und Team-Aufgaben gehoeren in den Nebenbereich - ihre To-dos stehen nie oben, also kein Abruf.
  for (const name of ['KundenFaelle', 'HeuteAufgaben', 'LadenZahlen', 'EinkaufKennzahlen', 'Shopwache', 'Akquise', 'Ausschreibungen']) assert.ok(!r.geladen.includes(name), `${name} gehoert nicht zum Standardabruf eines Mitarbeiters`);
  // Die Service-Anfragen kommen fuer die Zahl an "Weitere Bereiche" mit (#44).
  assert.ok(r.geladen.includes('Serviceanfragen'));
  assert.match(r.html, /Weitere Bereiche: Laden, Aufgaben und Technik · 2 offene Anfragen<\/summary>/);
});

test('Inhaber: Warenkennzahl zuerst, dann Warenbestellungen, darunter die Inhaberzeile (#44, Prüfung 05.11.)', () => {
  const r = start();
  assert.deepEqual(r.bloecke, ['Warenkennzahl', 'Waren', 'Vorbereitet-kompakt-laden', 'Inhaberzeile', 'Muster', 'Aufräumen', 'Nacharbeit'], 'Warenkunden bleiben zuerst');
  // Laden-PC (Notzugang = Inhaber ohne Kuerzel, Paket CC-ROLLEN-BAU): die Laden-Liste steht auch hier, nicht nur unter "Entscheidungen".
  assert.ok(r.geladen.includes('FreigabenListe-laden'), 'Notzugang laedt die Laden-Liste');
  assert.equal(r.waren.inhaber.vorbereitet, 2, 'die Inhaberzeile kennt die wartenden Karten (keine falsche "keine Entscheidung offen")');
  for (const name of ['EinkaufKennzahlen', 'Shopwache']) assert.ok(r.geladen.includes(name), `${name} fuer die Inhaberzeile`);
  assert.ok(!r.geladen.includes('Ausschreibungen'), 'Ausschreibungen standen nur unter "Probleme" (entfernt 08.12.2026)');
  for (const name of ['KundenFaelle', 'HeuteAufgaben', 'LadenZahlen', 'Akquise']) assert.ok(!r.geladen.includes(name), `${name} gehoert nicht zum Standardabruf`);
  assert.doesNotMatch(r.html, /Kennzahlen der letzten/, 'Kennzahlen-Kacheln erst auf Klick');
});

test('Inhaberzeile: faellige Lexware-Angebote erst nach dem Abruf, vorher keine Zahl (w-515)', () => {
  const vorher = start();
  assert.ok(vorher.geladen.includes('LexwareAngebote'), 'Heute laedt die Lexware-Angebote');
  assert.equal(vorher.waren.inhaber.lexwareFaellig, null);
  assert.equal(start('', {}, { lexware: { verfuegbar: true, zeilen: [] } }).waren.inhaber.lexwareFaellig, 3);
});

test('Angebote nachfassen: Mitarbeiter bekommen die Zeile nach dem Abruf, "lesen" weder Zeile noch Abruf, der Inhaber seine Inhaberzeile', () => {
  const als = (rolle, lexware) => start('', { benutzer: { name: 'Test', rolle } }, { lexware });
  const da = { verfuegbar: true, zeilen: [] };
  assert.ok(als('mitarbeiter').geladen.includes('LexwareAngebote'));
  assert.ok(!als('mitarbeiter').bloecke.includes('Angebote'), 'vor dem Abruf keine Zahl');
  const m = als('mitarbeiter', da);
  assert.equal(JSON.stringify(m.waren.angebote), '{"lexwareFaellig":3,"lexwareWarten":1}');
  assert.ok(m.bloecke.includes('Angebote') && !m.bloecke.includes('Inhaberzeile'));
  assert.ok(!als('lesen', da).bloecke.includes('Angebote'));
  assert.ok(!als('lesen').geladen.includes('LexwareAngebote'));
  assert.ok(!als('inhaber', da).bloecke.includes('Angebote'));
  assert.equal(als('inhaber', da).waren.inhaber.lexwareWarten, 1);
});

test('Block "Probleme" ist entfernt (Inhaber 08.12.2026): auch rote To-dos und Ausschreibungen stehen nicht mehr auf Heute', () => {
  const todos = [
    { id: 'routinen', art: 'routinen', bereich: 'website', ton: 'crit', titel: 'Mac-Dienst gestört: Postfach', kontext: 'Fehler', alterTage: 1 },
    { id: 'frist', art: 'ausschreibung', bereich: 'website', ton: 'crit', titel: 'Ausschreibung: Frist morgen', kontext: 'Test', alterTage: 0 },
    { id: 'rechnung', art: 'rechnung', bereich: 'laden', ton: 'crit', titel: 'Rechnung weicht ab', kontext: 'Test', alterTage: 0 },
  ];
  for (const r of [start('', {}, { todos }), start('', { benutzer: { name: 'Test', rolle: 'mitarbeiter' } }, { todos }), start('', {}, { abgleich: { fehler: true } })]) {
    assert.doesNotMatch(r.html, /heute-probleme|Probleme ·|Rote Probleme ansehen|data-todo=/);
    assert.deepEqual(r.sichten, [], 'keine To-do-Ableitung mehr auf der Shop-Übersicht');
  }
  assert.doesNotMatch(quelle, /problemeBlock|belegTodos|rechnungTodos|Lieferantenpostfach/);
});

test('alte Alltagssichten bleiben ausdruecklich erreichbar; unbekannte Sicht bleibt Shop', () => {
  for (const sicht of ['laden', 'website', 'alles', 'inhaber']) assert.equal(start(`sicht=${sicht}`).html, 'Expliziter Alltag');
  assert.match(start('sicht=unbekannt').html, />Heute<\/h1>/);
});

// w-284 (07.11.2026): die Nachfrage-Mails stehen unter Kunden › Kunden nach Produkt fragen. Heute zeichnet
// die Karte nicht mehr - alte Links #/heute?mn=1 leitet der Router um (tests/nachfrage-mails-umzug.test.mjs).
test('mn=1 zeichnet auf Heute keinen Nachfassblock mehr (Shop und Alltagssicht)', () => {
  const r = start('mn=1');
  assert.deepEqual(r.bloecke, ['Warenkennzahl', 'Waren', 'Vorbereitet-kompakt-laden', 'Inhaberzeile', 'Muster', 'Aufräumen', 'Nacharbeit']);
  assert.ok(!r.geladen.includes('HeuteAufgaben'));
  assert.doesNotMatch(quelle, /musterNachfassenBlock|Muster-Nachfragen<\/span>/, 'weder Karte noch Hintergrundzeile auf Heute');
});

// Erfundene Testdaten (#1995): eine Bestellung mit einer Position aus eigenem Lager und einer, die bei uns liegt.
const TEST_BESTELLUNGEN = { verfuegbar: true, zeilen: [{
  orderId: 'gid://test/Order/1', orderName: '#TEST-1', kundenname: 'Testkunde', offen: true, datum: '2026-11-01T09:00:00Z',
  positionsstatus: { l1: null, u1: { status: 'geliefert', geliefertAm: '2026-11-05T09:00:00Z' } },
  auftrag: { positionen: [
    { lineItemId: 'l1', titel: 'Testunterlage', farbe: 'grau', kundenmenge: '6 m²', sku: 'TEST-LAGER-1', lagerware: true, lagerHinweis: 'Rolle hinten links' },
    { lineItemId: 'u1', titel: 'Testboden', farbe: 'beige', kundenmenge: '1200 × 0,01 m² = 12,00 m² · 300 × 400 cm', sku: 'TEST-WARE-1', route: 'SUPPLIER_TO_TP' },
  ] },
}] };

test('Von uns abschicken (#1995): direkt unter den Warenbestellungen, nur mit Arbeit, rausgeben-To-do nicht doppelt', () => {
  // Wie lib/todos.mjs sie baut: je eingetroffener Position ein Teil (rausgebenOhne nimmt die gezeigten heraus).
  const rausgeben = (nr, teile) => ({ id: `rausgeben:gid://test/Order/${nr}`, art: 'rausgeben', bereich: 'laden', ton: 'crit', titel: `Ware ist da – rausgeben: #TEST-${nr}`, alterTage: 6,
    schluessel: teile.map(t => t.schluessel), rausgeben: { kunde: 'Testkunde', orderName: `#TEST-${nr}`, teile, lagermuster: null } });
  const todos = [
    rausgeben(1, [{ schluessel: 'gid://test/Order/1::u1', istMuster: false, text: 'Testboden', tage: 6 }]),
    rausgeben(2, [{ schluessel: 'gid://test/Order/2::x1', istMuster: false, text: 'Anderer Testboden', tage: 6 }]),
  ];
  const r = start('', {}, { todos, bestellungen: TEST_BESTELLUNGEN });
  assert.match(r.html, /Von uns abschicken</, 'die Zahl steht nur an der Kachel');
  assert.match(r.html, /data-aufgabe="verschicken" data-springe="heuteSelbstAbschicken"><span class="aufgabe-zahl">2</);
  const waren = r.html.indexOf('<div>Waren</div>');
  const block = r.html.indexOf('id="heuteSelbstAbschicken"');
  assert.ok(waren < block, 'unter den Warenbestellungen');
  assert.match(r.html, /noch zuschneiden/); assert.match(r.html, /eingetroffen – noch packen/);
  assert.match(r.html, /Rolle hinten links/, 'Hinweis aus der Regeldatei');
  // Mengen ohne die Shop-Stueckelung in Hundertsteln - wie in der Bestellliste (lib/bestellinhalt.mjs mengeKurz).
  assert.match(r.html, /Testboden · beige · 12,00 m² · 300 × 400 cm/); assert.doesNotMatch(r.html, /× 0,01 m²/);
  assert.match(r.html, /data-selbst="zugeschnitten"/); assert.match(r.html, /data-selbst="gepackt"/);
  assert.match(r.html, /data-af-set data-af-status="raus"/, '"Verschickt…" oeffnet den vorhandenen Versand-Dialog');
  // Seit 08.12.2026 kein Block "Probleme" mehr: rote rausgeben-To-dos stehen nicht zusaetzlich auf Heute.
  assert.doesNotMatch(r.html, /rausgeben: #TEST-/);
  // Frisch geladener Stand (nach einem Klick) gewinnt vor dem mitgelieferten Positionsstand.
  const nach = start('', {}, { bestellungen: TEST_BESTELLUNGEN, auftragsstatus: { positionen: {
    'gid://test/Order/1::l1': { status: 'raus' }, 'gid://test/Order/1::u1': { status: 'raus' } } } });
  assert.doesNotMatch(nach.html, /heuteSelbstAbschicken/, 'ohne Arbeit kein Block');
  // Beschaedigte Regeldatei: nie still - der Block meldet es auch ohne Zeilen.
  const kaputt = start('', {}, { bestellungen: { verfuegbar: true, zeilen: [], lagerwareFehler: 'lagerware.json ist beschädigt.' } });
  assert.match(kaputt.html, /notice crit[^>]*>lagerware\.json ist beschädigt\./);
});

test('Musterautomatik als ruhige Zeile im Hintergrund, Anrufzahl im Musterblock (#1996)', () => {
  const r = start();
  const hg = r.html.slice(r.html.indexOf('class="heute-hintergrund"'));
  assert.match(hg, /Musterautomatik/, 'die Zeile steht unter "Im Hintergrund"');
  assert.ok(r.html.indexOf('Musterautomatik') > r.html.indexOf('<div>Muster</div>'), 'nach Muster & Packstation, nicht davor');
  assert.match(r.html, /<div>Anrufe 24<\/div>/, 'dieselbe Zahl wie am Menuepunkt');
});

// Erfunden (#1996): ohne Block "Probleme" (08.12.2026) steht jeder Aufraeumfall wieder im Aufraeumen-Block.
test('Alte Bestellungen aufräumen: ohne Probleme-Block alle Faelle, jede Bestellung einmal', () => {
  const fallVon = (id, name, tage) => ({ orderId: id, orderName: name, kundenname: 'Testkunde', offen: true, datum: '2026-10-19T09:00:00Z',
    aufraeumen: { art: 'muster', grund: 'ruhe', tage, belege: [], vorschlag: { text: 'Testvorschlag', notiz: null }, lineItemIds: [`${id}-1`] } });
  const bestellungen = { verfuegbar: true, zeilen: [fallVon('gid://test/Order/49', '#TEST-49', 17), fallVon('gid://test/Order/50', '#TEST-50', 15)] };
  const todos = [{ id: 'nachhaken:A', orderIds: ['gid://test/Order/49'], art: 'nachhaken', bereich: 'laden', ton: 'crit', titel: 'Beim Lieferanten nachfragen', kontext: 'Testkunde', alterTage: 17 }];
  const r = start('', {}, { todos, bestellungen, echtesAufraeumen: true });
  assert.match(r.html, /Alte Bestellungen aufräumen · 2</);
  assert.equal((r.html.match(/data-aufraeumen="gid:\/\/test\/Order\/49"/g) || []).length, 1, '#TEST-49 steht einmal');
});

test('Warenbestellungen bekommen die Lieferantennamen der Seite - der Teilstand-Satz wie in "Je Auftrag" (#1996)', () => {
  const r = start('', {}, { heuteDaten: { lieferanten: { lieferanten: [{ id: 'A', name: 'Testlieferant' }] } } });
  assert.equal(typeof r.waren.lieferantName, 'function');
  assert.equal(r.waren.lieferantName('A'), 'Testlieferant');
  assert.equal(r.waren.lieferantName('B'), 'Lieferant B', 'ohne Stammdaten der neutrale Ersatz');
});

test('Sicht "Technik" ohne den Block "Muster & Bestellungen", Buero und Laden mit (Paket CC-ROLLEN-BAU)', () => {
  const alltag = quelle.match(/function viewAlltag\(\) \{[\s\S]*?\n\}\n/)[0];
  const ohneLaden = quelle.match(/const OHNE_LADEN = .*;/)[0];
  const zeige = sicht => {
    const leer = () => '';
    const kontext = Object.fromEntries([...alltag.matchAll(/\b([a-zA-Z]+)\(/g)].map(m => [m[1], leer]));
    return vm.runInNewContext(`${ohneLaden}\n${alltag}\nviewAlltag()`, { ...kontext, Set, Boolean,
      state: { route: { params: new URLSearchParams() } }, istInhaber: () => true, istNurLesend: () => true, quellen: () => ({}),
      gewaehlteSicht: () => sicht, todoOptionen: () => ({}), nachfassStand: () => ({ alleOffen: [] }), todosDerSicht: () => ({ liste: [] }),
      markiereRotdauer: l => l, bestellEinstieg: () => 'MUSTERBLOCK', todoListe: () => 'LISTE' });
  };
  assert.match(zeige('technik'), /LISTE/);
  assert.doesNotMatch(zeige('technik'), /MUSTERBLOCK/);
  for (const s of ['buero', 'laden']) assert.match(zeige(s), /MUSTERBLOCK/, s);
});
