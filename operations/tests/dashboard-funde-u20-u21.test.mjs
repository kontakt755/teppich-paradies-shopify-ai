// Funde U20/U21 im Control Center: Packstation ohne Postnummer am Adressaufkleber, mehrdeutiges Gewicht "1.200",
// Blocker-Kurzform, Kalenderwoche ohne Jahr am Jahreswechsel, Liefertermin-Alter nach Berliner Kalendertag.
// Ausschliesslich synthetische Namen und Anschriften; nichts wird verschickt oder gespeichert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adressEtikett, istPackstation, findePostnummer } from '../../docs/ai-dashboard/lib/adress-etiketten.mjs';
import { istPackstation as istPackstationOps, findePostnummer as findePostnummerOps } from '../lib/adresspruefung.mjs';
import { musterPackliste } from '../../docs/ai-dashboard/lib/muster-packen.mjs';
import { pruefeGrossbrief, portoWahl } from '../../docs/ai-dashboard/lib/muster-grossbrief.mjs';
import { mitBlockerAbschnitt, parseBody, parseDate, normalizeTask } from '../../docs/ai-dashboard/lib/model.mjs';
import { absprachestand } from '../../docs/ai-dashboard/lib/liefertermin-absprache.mjs';

const adresse = (name, extra = {}) => ({ name, strasse: 'Testweg 1', plz: '00000', ort: 'Musterstadt', land: 'Germany', ...extra });

test('U21#0: Packstation/Postfiliale ohne Postnummer fehlt am Adressaufkleber, mit Postnummer nicht', () => {
  assert.deepEqual(adressEtikett(adresse('Anna Test', { strasse: 'Packstation 112' })).fehlt, ['Postnummer']);
  assert.deepEqual(adressEtikett(adresse('Anna Test', { strasse: 'Postfiliale 502' })).fehlt, ['Postnummer']);
  assert.deepEqual(adressEtikett(adresse('Anna Test', { strasse: '12345678, Packstation 112' })).fehlt, []);
  assert.deepEqual(adressEtikett(adresse('Anna Test', { strasse: 'Packstation 112, 511 378 38' })).fehlt, []);
  assert.deepEqual(adressEtikett(adresse('Anna Test', { strasse: 'Testweg 12' })).fehlt, [], 'normale Strasse unveraendert');
  // Leere Strasse meldet nur "Straße", nicht zusaetzlich "Postnummer".
  assert.deepEqual(adressEtikett({ name: 'X', strasse: '–' }).fehlt, ['Straße', 'PLZ/Ort']);
  // Die Adresspruefung beim Bestelleingang nutzt dieselben Regeln.
  assert.equal(istPackstationOps, istPackstation);
  assert.equal(findePostnummerOps, findePostnummer);
});

test('U21#0: Umschlag an Packstation ohne Postnummer steht unter "Zu klaeren", Grossbrief verlangt die Anschrift', () => {
  const boden = { handle: 'testvelours-teppichboden', titel: 'Testvelours Teppichboden', eigenschaften: {},
    varianten: [{ id: 'gid://shopify/ProductVariant/101', sku: 'TV-SA', farbe: 'Sand (011)', einkauf: { produktname: 'Lieferantenware SAND 400', farbnummer: '11', url: 'https://lieferant-a.example/sand' } }] };
  const produkte = new Map([[boden.handle, boden]]);
  const position = { lineItemId: 'gid://shopify/LineItem/11', istMuster: true, titel: 'Muster Testvelours', farbe: 'Sand', menge: 1, mengeBestellt: 1,
    handle: 'kostenloses-muster', sku: 'TP-MUSTER-0', musterQuelle: { quellvariante: '101', produktHandle: boden.handle } };
  const auftrag = lieferadresse => ({ id: 'gid://shopify/Order/1', name: '#T1', datum: '2026-10-20T09:00:00Z', offen: true, storniert: false, testbestellung: false,
    bezahlt: 'PAID', erfuellt: 'UNFULFILLED', details: { kunde: { name: 'Anna Test' }, lieferadresse }, positionen: [position], kundeKey: 'k:Anna Test' });
  const liste = lieferadresse => musterPackliste({ produkte, schluesselVon: a => a.kundeKey, jetzt: new Date('2026-10-21T12:00:00Z'),
    haken: { [position.lineItemId]: { zeit: '2026-10-21T08:00:00Z' } }, auftraege: [auftrag(lieferadresse)] }).kunden[0];
  const ohne = liste(adresse('Anna Test', { strasse: 'Packstation 112', plz: '16515' }));
  assert.deepEqual(ohne.adressFehlt, ['Postnummer']);
  assert.ok(ohne.fehlt.includes('Adresse: Postnummer'));
  assert.equal(ohne.bereich, 'klaeren');
  const messung = { gramm: '300', dickeMm: '18', laengeMm: '320', breiteMm: '230', vorOrt: true };
  assert.ok(pruefeGrossbrief(ohne, messung, { heute: '2026-10-21' }).fehlt.includes('Lieferanschrift vervollständigen.'));
  const mit = liste(adresse('Anna Test', { strasse: '12345678, Packstation 112', plz: '16515' }));
  assert.deepEqual(mit.adressFehlt, []);
  assert.equal(mit.bereich, 'packen');
});

test('U21#1: Gewicht mit Tausenderpunkt ("1.200") wird nicht als 1,2 g gelesen', () => {
  const kunde = { gepackt: { zeit: '2026-10-22' }, adresse: { land: 'Germany' }, adressAufkleber: { fehlt: [] }, fehlt: [] };
  const messung = { gramm: '300', dickeMm: '18', laengeMm: '320', breiteMm: '230', vorOrt: true };
  const r = pruefeGrossbrief(kunde, { ...messung, gramm: '1.200' }, { heute: '2026-12-01' });
  assert.equal(r.passt, false);
  assert.ok(r.fehlt.includes('Gewicht des fertigen Umschlags in g eintragen.'));
  assert.equal(r.porto.produkt, null);
  const w = portoWahl({ ...messung, gramm: '1.050' }, { heute: '2027-01-01' });
  assert.equal(w.gemessen, false);
  assert.equal(w.produkt, null);
  // Deutsche Dezimalwerte bleiben erlaubt.
  assert.equal(pruefeGrossbrief(kunde, { ...messung, gramm: '499,5' }, { heute: '2026-12-01' }).passt, true);
  assert.equal(portoWahl({ ...messung, gramm: '1,200' }, { heute: '2026-12-01' }).produkt.id, 'grossbrief');
});

test('U20#0: Blocker-Kurzform ersetzt nur ihre Zeile, Checkliste und Fingerprint bleiben - auch beim zweiten Blockieren', () => {
  const body = 'Blocker: Zugang fehlt\n- [ ] Kriterium A\n- [x] Kriterium B\n<!-- tp-ai-fingerprint:abc -->';
  const neu = mitBlockerAbschnitt(body, 'Warte auf Freigabe');
  assert.equal(neu, 'Blocker: Warte auf Freigabe\n- [ ] Kriterium A\n- [x] Kriterium B\n<!-- tp-ai-fingerprint:abc -->');
  const f = parseBody(neu);
  assert.equal(f.blocker, 'Warte auf Freigabe');
  assert.equal(f.fingerprint, 'abc');
  assert.deepEqual({ total: f.acceptance.total, done: f.acceptance.done }, { total: 2, done: 1 });
  const nochmal = mitBlockerAbschnitt(neu, 'Warte auf Lieferant A');
  assert.equal(parseBody(nochmal).blocker, 'Warte auf Lieferant A');
  assert.ok(nochmal.includes('- [ ] Kriterium A') && nochmal.includes('tp-ai-fingerprint:abc'));
  assert.ok(!nochmal.includes('Warte auf Freigabe'));
  // Abschnitt "## Blocker" wird weiter als Abschnitt ersetzt; ohne Blocker kommt er ans Ende.
  assert.equal(mitBlockerAbschnitt('## Blocker\nalt\n## Frist\n2026-10-20', 'neu'), '## Blocker\nneu\n\n## Frist\n2026-10-20');
  assert.equal(mitBlockerAbschnitt('## Ziel\nX', 'neu'), '## Ziel\nX\n\n## Blocker\nneu');
});

test('U20#1: "KW n" ohne Jahr landet am Jahreswechsel im naechstliegenden Jahr, echt Ueberfaelliges bleibt', () => {
  assert.equal(parseDate('KW 2', '2026-12-17'), '2027-01-11');
  assert.equal(parseDate('KW 52', '2027-01-05'), '2026-12-21');
  assert.equal(parseDate('KW 20', '2026-12-17'), '2026-05-11', 'rund 30 Wochen alt: bleibt ueberfaellig');
  assert.equal(parseDate('KW 37', '2026-09-08'), '2026-09-07');
  assert.equal(parseDate('KW 40', '2026-06-01'), '2026-09-28', 'langfristige Frist bleibt in der Zukunft');
  assert.equal(parseDate('KW 2 2026', '2026-12-17'), '2026-01-05', 'mit Jahr gilt das Jahr');
  const t = normalizeTask({ number: 7, title: 'Beispiel', state: 'open', labels: ['status:geplant', 'priority:p2', 'area:google'],
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-16T00:00:00Z', body: '## Frist\nKW 2' }, { now: new Date('2026-12-17T10:00:00Z') });
  assert.equal(t.due, '2027-01-11');
  assert.equal(t.daysToDue, 25);
  assert.equal(t.overdue, false);
});

test('U20#2: Liefertermin-Absprache zaehlt ab dem Berliner Kalendertag der Bestellung', () => {
  const rolle = { istMuster: false, eigenleistung: false, route: 'SUPPLIER_DIRECT', bestellmenge: { einheit: 'lfm', text: '5 lfm · 400 cm breit' } };
  const auftrag = { id: 'A1', name: '#9001', positionen: [{ ...rolle, orderId: 'A1', lineItemId: 'L1', titel: 'Testboden' }] };
  const statusAlle = { 'A1::L1': { status: 'bestellt', ueber: 'kunde', bestelltAm: '2026-12-10T23:30:00Z' } };
  const s = absprachestand(auftrag, statusAlle, null, '2026-12-13');
  assert.equal(s.alterTage, 2);
  assert.equal(s.rot, false);
  assert.equal(s.seit, '2026-12-10T23:30:00Z', 'gespeicherter Zeitpunkt bleibt unveraendert');
  assert.equal(absprachestand(auftrag, statusAlle, null, '2026-12-14').rot, true);
  // Ungueltiger Zeitpunkt: zaehlt ab Starttag.
  const kaputt = absprachestand(auftrag, { 'A1::L1': { status: 'bestellt', ueber: 'kunde', bestelltAm: 'kaputt' } }, null, '2026-12-06');
  assert.equal(kaputt.alterTage, 2);
});
