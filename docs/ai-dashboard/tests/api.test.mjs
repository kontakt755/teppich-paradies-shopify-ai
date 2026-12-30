// Zuerst: $TP_PRIVAT_DIR auf einen Wegwerf-Ordner - merke() schreibt ins Protokoll dort,
// sonst landeten Testeintraege in ~/teppich-paradies-analyse/protokoll.jsonl.
import { PRIVAT_DIR } from './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';
import { createApi, ApiError, buildComment, readJsonGecacht } from '../../../scripts/dashboard-api.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';

/** Fake-gh: merkt sich Aufrufe, liefert Issue/Labels/User. */
function fakeGh({ issue, labels = ['status:geplant', 'status:in-arbeit', 'status:review', 'status:blockiert', 'status:fertig', 'reviewer:mensch'], user = 'tobias' } = {}) {
  const calls = [];
  const gh = async args => {
    calls.push(args);
    const a = args.join(' ');
    if (a === 'api user --jq .login') return `${user}\n`;
    if (/api --paginate repos\/.*\/labels/.test(a)) return JSON.stringify(labels.map(name => ({ name })));
    if (/^api repos\/[^ ]+\/issues\/\d+$/.test(a)) return JSON.stringify(issue);
    if (/issues\/\d+\/events/.test(a)) return JSON.stringify([{ event: 'labeled', label: { name: 'status:in-arbeit' }, actor: { login: 'tobias' }, created_at: '2026-09-07T10:00:00Z' }]);
    if (/issues\/\d+\/comments/.test(a)) return JSON.stringify([{ body: 'Hallo <!-- tp-control-center -->', user: { login: 'tobias' }, created_at: '2026-09-07T11:00:00Z' }]);
    return '';
  };
  return { gh, calls };
}

const baseIssue = (over = {}) => ({
  number: 41, title: '[SHP-015] Live-Collection-Zuordnungen', state: 'open', html_url: 'https://github.com/x/y/issues/41',
  labels: [{ name: 'status:geplant' }, { name: 'priority:p1' }, { name: 'area:produktseite' }],
  assignee: null, assignees: [], comments: 0,
  body: '## Akzeptanzkriterien\n- [ ] Nur belegte Zuordnungen\n- [ ] Preise unverändert\n\n## Nächster Schritt\nIDs genehmigen',
  created_at: '2026-09-03T00:00:00Z', updated_at: '2026-09-03T00:00:00Z', closed_at: null, ...over,
});

function tmpRoot() { return wegwerfOrdner('cc-api-'); }

test('capabilities meldet lokalen Modus mit Nutzer und Labels', async () => {
  const { gh } = fakeGh({});
  const api = createApi({ gh, root: tmpRoot() });
  const c = await api.capabilities();
  assert.equal(c.mode, 'local');
  assert.equal(c.user, 'tobias');
  assert.equal(c.actions, true);
  assert.ok(c.labelsAvailable.includes('status:geplant'));
  // Ohne Adressen in der Umgebung keine Links "Weitere Dashboards" - nie eine Adresse aus dem Repository.
  assert.deepEqual(c.dashboards, { werkbank: null, laden: null, montage: null });
  const mit = await createApi({ gh, root: tmpRoot(), env: { TP_ENV_LOCAL: path.join(tmpRoot(), 'fehlt.env'), WERKBANK_URL: 'https://claude.ai/artifact/TEST', AUFTRAGS_APP_URL: 'https://script.google.com/macros/s/TEST/exec' } }).capabilities();
  assert.deepEqual(mit.dashboards, { werkbank: 'https://claude.ai/artifact/TEST', laden: 'https://script.google.com/macros/s/TEST/exec?ansicht=laden', montage: 'https://script.google.com/macros/s/TEST/exec' });
});

test('transition lehnt fehlende Pflichtangaben serverseitig ab', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue() });
  const api = createApi({ gh, root: tmpRoot() });
  await assert.rejects(() => api.transition(41, { target: 'in-arbeit' }), e => e instanceof ApiError && e.status === 400 && e.extra.missing[0].includes('Owner'));
  await assert.rejects(() => api.transition(41, { target: 'fertig' }), e => e.status === 400 && /nicht vorgesehen/.test(e.extra.missing[0]));
  await assert.rejects(() => api.transition(41, { target: 'unsinn' }), e => e.status === 400);
  assert.ok(!calls.some(c => c[0] === 'issue' && c[1] === 'edit'), 'kein Schreibzugriff bei Ablehnung');
});

test('transition setzt Labels, Assignee und Kommentar und protokolliert', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue() });
  const root = tmpRoot();
  let rebuilt = 0;
  const api = createApi({ gh, root, rebuild: async () => { rebuilt += 1; } });
  const r = await api.transition(41, { target: 'in-arbeit', owner: 'ahmet' });
  assert.equal(r.ok, true);
  assert.equal(r.to, 'in-arbeit');
  const edit = calls.find(c => c[0] === 'issue' && c[1] === 'edit');
  assert.ok(edit.includes('--remove-label') && edit.includes('status:geplant'));
  assert.ok(edit.includes('--add-label') && edit.includes('status:in-arbeit'));
  assert.ok(edit.includes('--add-assignee') && edit.includes('ahmet'));
  const comment = calls.find(c => c[0] === 'issue' && c[1] === 'comment');
  assert.match(comment[comment.length - 1], /Control Center: Status Geplant → In Arbeit/);
  assert.match(comment[comment.length - 1], /Owner: @ahmet/);
  assert.equal(rebuilt, 1, 'issues.json wird nach dem Schreiben neu erzeugt');
  const audit = fs.readFileSync(process.env.TP_AUDIT_PATH || path.join(root, '.router/control-center-audit.jsonl'), 'utf8');
  assert.match(audit, /"action":"transition"/);
});

test('transition nach Freigabe nutzt die Uebergangsregel, wenn status:freigabe fehlt', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue({ labels: [{ name: 'status:in-arbeit' }, { name: 'priority:p1' }, { name: 'area:produktseite' }], assignee: { login: 'ahmet' }, assignees: [{ login: 'ahmet' }] }) });
  const api = createApi({ gh, root: tmpRoot() });
  const r = await api.transition(41, { target: 'freigabe', reason: 'Scopes write_products freigeben?' });
  assert.deepEqual(r.labels.add, ['status:blockiert', 'reviewer:mensch']);
  assert.match(r.note, /Übergangsregel/);
  const comment = calls.find(c => c[0] === 'issue' && c[1] === 'comment');
  assert.match(comment[comment.length - 1], /write_products/);
});

test('Freigabe erteilen: Legacy-Marker wird entfernt, Entscheidung im Kommentar benannt', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue({ labels: [{ name: 'status:blockiert' }, { name: 'reviewer:mensch' }, { name: 'priority:p1' }, { name: 'area:produktseite' }], assignee: { login: 'ahmet' }, assignees: [{ login: 'ahmet' }] }) });
  const api = createApi({ gh, root: tmpRoot() });
  const r = await api.transition(41, { target: 'bereit', decision: 'approve', reason: 'Option 2' });
  assert.equal(r.from, 'freigabe');
  const edit = calls.find(c => c[0] === 'issue' && c[1] === 'edit');
  assert.ok(edit.includes('reviewer:mensch'), 'Legacy-Marker entfernt');
  const comment = calls.find(c => c[0] === 'issue' && c[1] === 'comment');
  assert.match(comment[comment.length - 1], /Freigabe erteilt/);
});

test('Erledigt schliesst das Issue nur mit Bestaetigung', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue({ labels: [{ name: 'status:review' }, { name: 'priority:p1' }, { name: 'area:produktseite' }], assignee: { login: 'ahmet' }, assignees: [{ login: 'ahmet' }] }) });
  const api = createApi({ gh, root: tmpRoot() });
  await assert.rejects(() => api.transition(41, { target: 'fertig' }), e => /0\/2/.test(e.extra.missing[0]));
  await api.transition(41, { target: 'fertig', confirmAcceptance: true });
  assert.ok(calls.some(c => c[0] === 'issue' && c[1] === 'close'));
});

test('assign und comment schreiben ueber gh; ohne Login gesperrt', async () => {
  const { gh, calls } = fakeGh({ issue: baseIssue() });
  const api = createApi({ gh, root: tmpRoot() });
  await api.assign(41, { owner: '@ahmet' });
  assert.ok(calls.some(c => c.includes('--add-assignee') && c.includes('ahmet')));
  await assert.rejects(() => api.comment(41, { body: '  ' }), e => e.status === 400);
  await api.comment(41, { body: 'Rückfrage: welche IDs?', decision: 'question' });
  assert.match(calls.at(-1).at(-1), /Rückfrage/);
  const noUser = createApi({ gh: fakeGh({ issue: baseIssue(), user: '' }).gh, root: tmpRoot() });
  await assert.rejects(() => noUser.comment(41, { body: 'x' }), e => e.status === 403);
});

test('activityForTask mischt Events und Kommentare, erkennt Control-Center-Kommentare', async () => {
  const { gh } = fakeGh({ issue: baseIssue() });
  const api = createApi({ gh, root: tmpRoot() });
  const a = await api.activityForTask(41);
  assert.equal(a.events.length, 2);
  assert.equal(a.events[0].type, 'Control Center');
  assert.match(a.events[1].text, /status:in-arbeit/);
});

test('agentRuns liest Steuerzentrale-State und Ledger read-only', () => {
  const dir = tmpRoot();
  fs.writeFileSync(path.join(dir, 'dashboard-state.json'), JSON.stringify({ current: null, history: [{ id: 'DASH-1', state: 'PASS', task: 'Mega Menu', issue: { number: 92, title: 'Mega Menu' }, startedAt: '2026-09-04T05:00:00Z', finishedAt: '2026-09-04T05:10:00Z', result: { status: 'PASS', costUsd: 0.42, summary: 'Fertig', findings: [{}, {}] } }] }));
  const ledger = path.join(dir, 'ledger.jsonl');
  fs.writeFileSync(ledger, `${JSON.stringify({ timestamp: '2026-09-08T13:26:06Z', provider: 'GEMINI_FREE', model: 'g', usage: { costUsd: 0 } })}\n${JSON.stringify({ timestamp: '2026-09-08T12:00:00Z', provider: 'OPENROUTER', model: 'x', usage: { costUsd: 0.05 } })}\n`);
  const api = createApi({ gh: async () => '', root: dir, stateDir: dir, ledgerPath: ledger });
  const r = api.agentRuns();
  assert.equal(r.runs.length, 1);
  assert.equal(r.runs[0].issue.number, 92);
  assert.equal(r.runs[0].findings, 2);
  assert.equal(r.usage.requests, 2);
  assert.equal(r.usage.last.provider, 'GEMINI_FREE');
});

test('buildComment traegt Marker und Actor', () => {
  const c = buildComment({ actor: 'tobias', heading: 'Kommentar', text: 'Hallo' });
  assert.match(c, /^## Control Center: Kommentar/);
  assert.match(c, /@tobias/);
  assert.match(c, /tp-control-center/);
});

// ---------------------------------------------------------------------------
// Einkauf: Bestelluebersicht und Produktdaten-Status (synthetische Fixtures,
// keine echten Kunden-/Lieferantendaten)
// ---------------------------------------------------------------------------
function privatFixture(root) {
  const dir = path.join(root, 'privat');
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'einkauf-dryrun'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'einkauf-klaerung'), { recursive: true });
  const orders = {
    exportiertAm: '2026-09-22T10:00:00Z',
    orders: [{
      id: 'gid://shopify/Order/1', name: '#2001', createdAt: '2026-09-20T08:00:00Z', cancelledAt: null,
      displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [],
      lineItems: { nodes: [{
        id: 'gid://shopify/LineItem/1', sku: 'TEST-1', title: 'Testboden', variantTitle: 'Blau', quantity: 500,
        currentQuantity: 500, unfulfilledQuantity: 500, customAttributes: [],
        variant: {
          id: 'gid://shopify/ProductVariant/1', sku: 'TEST-1', title: 'Blau',
          metafields: { nodes: [{ namespace: 'einkauf', key: 'bestelleinheit', value: 'paket' }, { namespace: 'lieferant', key: 'a_artikelnummer', value: 'A-123' }] },
          product: { id: 'gid://shopify/Product/1', handle: 'testboden', title: 'Testboden', metafields: { nodes: [{ namespace: 'custom', key: 'qm_pro_paket', value: '2' }] }, grosshandel: { nodes: [] } },
        },
      }] },
    }],
    quellvarianten: [],
  };
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify(orders));
  const plan = [
    { gid: 'gid://shopify/ProductVariant/1', product_gid: 'gid://shopify/Product/1', handle: 'testboden', product_title: 'Testboden', variant_title: 'Blau', sku: 'TEST-1', gruppe: 'Rollenware', fields: {
      lieferant: { value: 'A', confidence: 'SICHER', source: 'lieferant.a_artikelnummer belegt' },
      artikelnummer: { value: 'A-123', confidence: 'SICHER', source: 'lieferant.a_artikelnummer' },
      bestelleinheit: { value: 'paket', confidence: 'SICHER', source: 'custom.qm_pro_paket' },
    } },
    { gid: 'gid://shopify/ProductVariant/2', product_gid: 'gid://shopify/Product/2', handle: 'offener-artikel', product_title: 'Offener Artikel', variant_title: 'Default Title', sku: null, grosshandel_sku: 'Lieferant B Muster 42', gruppe: 'Klebevinyl', fields: {
      lieferant: { value: null, confidence: 'UNKLAR', source: 'Lieferant nicht belegt' },
      artikelnummer: { value: null, confidence: 'UNKLAR', source: 'keine Artikelnummer' },
      bestelleinheit: { value: null, confidence: 'UNKLAR', source: 'Bestelleinheit fehlt' },
    } },
    { gid: 'gid://shopify/ProductVariant/3', product_gid: 'gid://shopify/Product/3', handle: 'nur-kollektion-offen', product_title: 'Nur Kollektion offen', variant_title: 'Default Title', sku: 'TEST-3', gruppe: 'Rollenware', fields: {
      lieferant: { value: 'A', confidence: 'SICHER', source: 'lieferant.a_artikelnummer belegt' },
      artikelnummer: { value: 'A-999', confidence: 'SICHER', source: 'lieferant.a_artikelnummer' },
      bestelleinheit: { value: 'paket', confidence: 'SICHER', source: 'custom.qm_pro_paket' },
      lieferant_kollektion: { value: null, confidence: 'UNKLAR', source: 'keine strukturierte Quelle' },
    } },
  ];
  fs.writeFileSync(path.join(dir, 'einkauf-dryrun', 'plan.json'), JSON.stringify(plan));
  const offen = [
    { gid: 'gid://shopify/ProductVariant/2', field: 'lieferant', reason: 'Lieferant nicht belegt', next_step: 'siehe Methodennotiz im Bericht' },
    { gid: 'gid://shopify/ProductVariant/2', field: 'artikelnummer', reason: 'keine Artikelnummer (Lieferant unklar)', next_step: 'siehe Methodennotiz im Bericht' },
    { gid: 'gid://shopify/ProductVariant/3', field: 'lieferant_kollektion', reason: 'keine strukturierte Quelle', next_step: 'siehe Methodennotiz im Bericht' },
  ];
  fs.writeFileSync(path.join(dir, 'einkauf-klaerung', 'offen.json'), JSON.stringify(offen));
  return dir;
}

test('einkaufBestellungen liest orders.json und liefert das Bestelluebersicht-Modell', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufBestellungen();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.auftraege.length, 1);
  assert.equal(r.zahlen.offeneAuftraege, 1);
});

test('einkaufBestellungen meldet fehlende Datei statt zu werfen', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends') });
  const r = api.einkaufBestellungen();
  assert.equal(r.verfuegbar, false);
  assert.match(r.hinweis, /orders\.json/);
});

test('einkaufProduktstatus fasst je PRODUKT zusammen (nicht je Variante/Feld) und paginiert', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufProduktstatus({ page: 1, pageSize: 10 });
  assert.equal(r.verfuegbar, true);
  assert.equal(r.gesamt.anzahl, 3);
  assert.equal(r.gesamt.vollstaendig, 1, 'Testboden hat keine offenen Felder');
  assert.equal(r.gesamt.handarbeit, 1, 'Offener Artikel braucht einen Menschen (Lieferant)');
  assert.equal(r.gesamt.automatisch, 1, 'Nur Kollektion offen fuellt sich automatisch, blockiert nichts');
  assert.equal(r.offen.count, 2);
  // Dringlichkeit: blockierendes Produkt zuerst
  assert.equal(r.offen.items[0].handle, 'offener-artikel');
  assert.equal(r.offen.items[0].status, 'handarbeit');
  assert.equal(r.offen.items[0].blockiertBestellung, true);
  const lieferantFeld = r.offen.items[0].offeneFelder.find(f => f.feld === 'lieferant');
  assert.ok(lieferantFeld);
  assert.equal(lieferantFeld.klartext, 'Lieferant');
  assert.equal(lieferantFeld.blockierend, true);
  // Kaskade: artikelnummer-Grund nennt "Lieferant unklar" und wird nicht doppelt gelistet
  assert.ok(!r.offen.items[0].offeneFelder.some(f => f.feld === 'artikelnummer'));

  const zweitesProdukt = r.offen.items[1];
  assert.equal(zweitesProdukt.handle, 'nur-kollektion-offen');
  assert.equal(zweitesProdukt.status, 'automatisch');
  assert.equal(zweitesProdukt.blockiertBestellung, false);
  assert.equal(zweitesProdukt.offeneFelder[0].feld, 'lieferant_kollektion');
  assert.equal(zweitesProdukt.offeneFelder[0].klartext, 'Kollektion');
  assert.match(zweitesProdukt.offeneFelder[0].naechsterSchritt, /automatisch/);
});

test('einkaufProduktstatus filtert nach Suche, Gruppe und Dringlichkeit (blockierend/handarbeit)', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal(api.einkaufProduktstatus({ q: 'offener' }).offen.count, 1);
  assert.equal(api.einkaufProduktstatus({ q: 'nichts-passt' }).offen.count, 0);
  assert.equal(api.einkaufProduktstatus({ gruppe: 'Rollenware' }).offen.count, 1);
  assert.equal(api.einkaufProduktstatus({ gruppe: 'Klebevinyl' }).offen.count, 1);
  assert.equal(api.einkaufProduktstatus({ filter: 'blockierend' }).offen.count, 1);
  assert.equal(api.einkaufProduktstatus({ filter: 'blockierend' }).offen.items[0].handle, 'offener-artikel');
  assert.equal(api.einkaufProduktstatus({ filter: 'handarbeit' }).offen.count, 1);
  assert.equal(api.einkaufProduktstatus({}).offen.count, 2, 'ohne Filter: alle offenen Produkte');
});

test('einkaufProduktstatus meldet fehlendes offen.json statt nur plan.json zu nehmen', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-nur-plan');
  fs.mkdirSync(path.join(dir, 'einkauf-dryrun'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'einkauf-dryrun', 'plan.json'), JSON.stringify([]));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufProduktstatus();
  assert.equal(r.verfuegbar, false);
  assert.match(r.hinweis, /offen\.json/);
});

test('einkaufKlaerung meldet fehlende Exporte statt zu werfen', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends') });
  const r = api.einkaufKlaerung();
  assert.equal(r.verfuegbar, false);
});

/**
 * Fixture fuer die drei-Gruppen-Einstufung: blockierend (Lieferant/Artikelnummer
 * fehlt bei bestellbarer Variante), nachtragen (Farbnummer, procurement_id
 * innerhalb Rollenware) und strukturell offen - zaehlt nirgends (Wunschmaß-
 * Variante, Umrechnung, procurement_id ausserhalb Rollenware).
 */
function privatFixtureGruppen(root) {
  const dir = path.join(root, 'privat-gruppen');
  fs.mkdirSync(path.join(dir, 'einkauf-dryrun'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'einkauf-klaerung'), { recursive: true });
  const plan = [
    { gid: 'gid://shopify/ProductVariant/10', product_gid: 'gid://shopify/Product/10', handle: 'nur-farbnummer-offen', product_title: 'Nur Farbnummer offen', variant_title: 'Rot', sku: 'F-1', gruppe: 'Teppiche', fields: {} },
    { gid: 'gid://shopify/ProductVariant/11', product_gid: 'gid://shopify/Product/11', handle: 'wunschmass-lieferant-offen', product_title: 'Wunschmaß-Teppichboden', variant_title: 'Blau / Wunschmaß', sku: null, gruppe: 'Rollenware', fields: {} },
    { gid: 'gid://shopify/ProductVariant/12', product_gid: 'gid://shopify/Product/12', handle: 'nur-umrechnung-offen', product_title: 'Nur Umrechnung offen', variant_title: 'Default Title', sku: 'U-1', gruppe: 'Zubehoer', fields: {} },
    { gid: 'gid://shopify/ProductVariant/13', product_gid: 'gid://shopify/Product/13', handle: 'einkaufs-id-ausserhalb-rollenware', product_title: 'Einkaufs-ID außerhalb Rollenware', variant_title: 'Default Title', sku: 'P-1', gruppe: 'Zubehoer', fields: {} },
    { gid: 'gid://shopify/ProductVariant/14', product_gid: 'gid://shopify/Product/14', handle: 'einkaufs-id-in-rollenware', product_title: 'Einkaufs-ID in Rollenware', variant_title: 'Grün', sku: 'P-2', gruppe: 'Rollenware', fields: {} },
  ];
  fs.writeFileSync(path.join(dir, 'einkauf-dryrun', 'plan.json'), JSON.stringify(plan));
  const offen = [
    { gid: 'gid://shopify/ProductVariant/10', field: 'farbnummer', reason: 'Farbnummer nicht in Preisliste gefunden', next_step: '' },
    { gid: 'gid://shopify/ProductVariant/11', field: 'lieferant', reason: 'Lieferant unklar', next_step: '' },
    { gid: 'gid://shopify/ProductVariant/12', field: 'umrechnung', reason: 'kein JSON-Schema festgelegt', next_step: '' },
    { gid: 'gid://shopify/ProductVariant/13', field: 'procurement_id', reason: 'Format nur fuer Rollenware mit Breite definiert', next_step: '' },
    { gid: 'gid://shopify/ProductVariant/14', field: 'procurement_id', reason: 'Format nur fuer Rollenware mit Breite definiert', next_step: '' },
  ];
  fs.writeFileSync(path.join(dir, 'einkauf-klaerung', 'offen.json'), JSON.stringify(offen));
  return dir;
}

test('einkaufProduktstatus trennt blockierend / nachtragen / strukturell offen ehrlich', () => {
  const root = tmpRoot();
  const dir = privatFixtureGruppen(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufProduktstatus({ pageSize: 20 });
  assert.equal(r.gesamt.anzahl, 5);
  // Farbnummer allein blockiert nichts - Nachtragen, nicht Handarbeit.
  const farbnummer = r.offen.items.find(e => e.handle === 'nur-farbnummer-offen');
  assert.equal(farbnummer.status, 'automatisch');
  assert.equal(farbnummer.blockiertBestellung, false);
  assert.equal(farbnummer.offeneFelder[0].feld, 'farbnummer');
  assert.equal(farbnummer.offeneFelder[0].blockierend, false);
  // Wunschmaß-Variante: Lieferant fehlt zaehlt nicht - Masse/Artikelnummer entstehen erst beim Zuschnitt.
  assert.equal(r.offen.items.some(e => e.handle === 'wunschmass-lieferant-offen'), false);
  // Umrechnung ist nie definiert - zaehlt nirgends.
  assert.equal(r.offen.items.some(e => e.handle === 'nur-umrechnung-offen'), false);
  // procurement_id ausserhalb Rollenware ist strukturell nicht vorgesehen - zaehlt nirgends.
  assert.equal(r.offen.items.some(e => e.handle === 'einkaufs-id-ausserhalb-rollenware'), false);
  // procurement_id innerhalb Rollenware ist eine echte, nicht-blockierende Luecke.
  const procRoll = r.offen.items.find(e => e.handle === 'einkaufs-id-in-rollenware');
  assert.ok(procRoll);
  assert.equal(procRoll.status, 'automatisch');
  assert.equal(procRoll.offeneFelder[0].feld, 'procurement_id');
  // Nur die zwei echten Luecken bleiben als "offen" stehen; drei sind faktisch vollstaendig.
  assert.equal(r.gesamt.vollstaendig, 3);
  assert.equal(r.gesamt.handarbeit, 0);
  assert.equal(r.gesamt.automatisch, 2);
});

// ---------------------------------------------------------------------------
// Einkauf: Shop-Kennzahlen (Startseite "Heute")
// ---------------------------------------------------------------------------

test('einkaufKennzahlen meldet fehlenden Export mit Befehl statt erfundener Zahlen', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends') });
  const r = api.einkaufKennzahlen();
  assert.equal(r.verfuegbar, false);
  assert.ok(r.befehl);
});

test('einkaufKennzahlen liest kennzahlen/shop-snapshot.json', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-kennzahlen-');
  fs.mkdirSync(path.join(dir, 'kennzahlen'), { recursive: true });
  const snapshot = {
    erstellt: '2026-09-23T06:00:00.000Z',
    zeitraeume: {
      7: { bestellungen: 12, umsatz: 4321.5, waehrung: 'EUR', durchschnitt: 360.13 },
      30: { bestellungen: 48, umsatz: 15234.9, waehrung: 'EUR', durchschnitt: 317.39 },
    },
    topProdukte: [{ titel: 'Beispielteppich', anzahl: 5 }],
  };
  fs.writeFileSync(path.join(dir, 'kennzahlen', 'shop-snapshot.json'), JSON.stringify(snapshot));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufKennzahlen();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.zeitraeume['7'].bestellungen, 12);
  assert.equal(r.zeitraeume['30'].umsatz, 15234.9);
  assert.equal(r.topProdukte.length, 1);
});

// ---------------------------------------------------------------------------
// Einkauf: Auftragsfluss-Status (lokal, nie im Repository)
// ---------------------------------------------------------------------------

test('einkaufAuftragsstatus liefert leere Liste, wenn die Datei fehlt', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends') });
  const r = api.einkaufAuftragsstatus();
  assert.equal(r.verfuegbar, true);
  assert.deepEqual(r.positionen, {});
});

test('einkaufAuftragsstatusSetzen lehnt ohne angemeldeten gh-Nutzer ab', async () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  await assert.rejects(
    () => api.einkaufAuftragsstatusSetzen({ orderId: '1', lineItemId: '1', status: 'bestellt' }),
    e => e instanceof ApiError && e.status === 403,
  );
});

test('einkaufAuftragsstatusSetzen lehnt fehlende Pflichtangaben und unbekannten Status ab', async () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  const { gh } = fakeGh({});
  const api = createApi({ gh, root, privatDirPath: dir });
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ status: 'bestellt' }), e => e instanceof ApiError && e.status === 400);
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ orderId: '1', lineItemId: '1', status: 'unsinn' }), e => e instanceof ApiError && e.status === 400);
});

test('einkaufBestellungen liest auch den Admin-API-Export {data:{orders:{nodes}}}', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-einkauf-');
  fs.mkdirSync(path.join(dir, 'bestelluebersicht'), { recursive: true });
  const order = {
    id: 'gid://shopify/Order/1', name: '#1001', createdAt: '2026-09-01T10:00:00Z',
    displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', customAttributes: [],
    lineItems: { nodes: [{ id: 'gid://shopify/LineItem/1', sku: 'ART-1', title: 'Testartikel', quantity: 1, customAttributes: [], variant: null }] },
  };
  fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify({ data: { orders: { nodes: [order] } } }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = await api.einkaufBestellungen();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.zahlen.auftraege, 1);
  assert.equal(r.zahlen.positionen, 1);
});

test('einkaufAuftragsstatusSetzen schreibt lokal und GET liest es danach', async () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  const { gh } = fakeGh({});
  const now = () => new Date('2026-09-23T09:00:00Z');
  const api = createApi({ gh, root, privatDirPath: dir, now });
  const r = await api.einkaufAuftragsstatusSetzen({ orderId: 'gid://shopify/Order/1', lineItemId: 'gid://shopify/LineItem/1', status: 'bestellt', lieferantBestellnummer: 'LB-42' });
  assert.equal(r.ok, true);
  assert.equal(r.eintrag.status, 'bestellt');
  assert.equal(r.eintrag.aktualisiertVon, 'tobias');

  const liste = api.einkaufAuftragsstatus();
  const key = 'gid://shopify/Order/1::gid://shopify/LineItem/1';
  assert.equal(liste.positionen[key].status, 'bestellt');
  assert.equal(liste.positionen[key].lieferantBestellnummer, 'LB-42');
});

test('einkaufAuftragsstatusSetzen: wiederOeffnen macht "Ohne Einkauf abschließen" rückgängig und protokolliert', async () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  const { gh } = fakeGh({});
  let jetzt = new Date('2026-09-23T09:00:00Z');
  const api = createApi({ gh, root, privatDirPath: dir, now: () => jetzt });
  const pos = { orderId: 'gid://shopify/Order/1', lineItemId: 'gid://shopify/LineItem/1' };
  await api.einkaufAuftragsstatusSetzen({ ...pos, status: 'erledigt', notiz: 'Testbestellung' });
  jetzt = new Date('2026-09-24T10:00:00Z');
  const r = await api.einkaufAuftragsstatusSetzen({ ...pos, aktion: 'wiederOeffnen', notiz: 'doch echt' });
  assert.equal(r.ok, true);
  assert.equal(r.eintrag.status, null, 'ohne vorherigen Schritt wieder "noch nicht bestellt"');
  assert.equal(r.eintrag.wiederGeoeffnetVon, 'tobias');
  assert.equal(r.eintrag.wiederGeoeffnetAm, '2026-09-24T10:00:00.000Z');
  assert.equal(r.eintrag.verlauf.at(-1).abschlussGrund, 'Testbestellung');

  const key = `${pos.orderId}::${pos.lineItemId}`;
  assert.equal(api.einkaufAuftragsstatus().positionen[key].status, null);
  const audit = fs.readFileSync(process.env.TP_AUDIT_PATH || path.join(root, '.router', 'control-center-audit.jsonl'), 'utf8');
  assert.match(audit, /auftragsstatus-wieder-geoeffnet/);
  const protokoll = fs.readFileSync(path.join(PRIVAT_DIR, 'protokoll.jsonl'), 'utf8');
  assert.match(protokoll, /Auftragsstatus wieder geöffnet/);

  // Nicht erledigte Position und unbekannte Aktion werden abgelehnt.
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ ...pos, aktion: 'wiederOeffnen' }), e => e instanceof ApiError && e.status === 400);
  await assert.rejects(() => api.einkaufAuftragsstatusSetzen({ ...pos, aktion: 'loeschen' }), e => e instanceof ApiError && e.status === 400);
});

function lexikonFixture(root) {
  const dir = wegwerfOrdner('tp-lexikon-');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  const produkte = [
    {
      handle: 'traum-teppich-grau', titel: 'Traum-Teppich Grau', shopUrl: 'https://www.teppich-paradies.net/products/traum-teppich-grau',
      adminUrl: 'https://admin.shopify.com/store/sjjyq1-6w/products/111', status: 'active', produktgruppe: 'Teppichboden',
      bild: 'https://cdn.example/bild1.jpg',
      eigenschaften: { material: 'Wolle', rollenbreite: '400', qmProPaket: '2.5' },
      muster: { vorhanden: true, handle: 'muster-traum-teppich-grau' },
      varianten: [
        { id: 'gid://shopify/ProductVariant/1', titel: 'Grau', sku: 'TT-GR-01', farbe: 'Grau', preis: 49.9, waehrung: 'EUR', verfuegbar: true,
          preisJeEinheit: { betrag: 19.96, einheit: 'm2' },
          einkauf: { lieferant: 'Lieferant A', artikelnummer: 'A-4711', farbnummer: '023', produktname: 'Traumteppich', url: 'https://lieferant-a.example/artikel/4711', kollektion: 'Trend', marke: 'Hausmarke von A', hersteller: null, bestelleinheit: 'paket', procurementId: 'p1' },
          link: { status: 'vorhanden', grund: null, suchlink: null } },
        { id: 'gid://shopify/ProductVariant/2', titel: 'Beige', sku: 'TT-BE-01', farbe: 'Beige', preis: 39.9, waehrung: 'EUR', verfuegbar: false,
          preisJeEinheit: { betrag: 15.96, einheit: 'm2' },
          einkauf: { lieferant: 'Lieferant A', artikelnummer: 'A-4712', farbnummer: '024', produktname: 'Traumteppich', url: 'https://lieferant-a.example/artikel/4712', kollektion: 'Trend', marke: 'Hausmarke von A', hersteller: null, bestelleinheit: 'paket', procurementId: 'p2' },
          link: { status: 'vorhanden', grund: null, suchlink: null } },
      ],
    },
    {
      handle: 'vinyl-clic-eiche', titel: 'Vinyl Clic Eiche', shopUrl: 'https://www.teppich-paradies.net/products/vinyl-clic-eiche',
      adminUrl: 'https://admin.shopify.com/store/sjjyq1-6w/products/222', status: 'active', produktgruppe: 'Vinylboden',
      bild: null, eigenschaften: {}, muster: { vorhanden: false, handle: null },
      varianten: [
        { id: 'gid://shopify/ProductVariant/3', titel: 'Eiche', sku: 'VC-EI-01', farbe: 'Eiche', preis: null, waehrung: null, verfuegbar: true,
          einkauf: { lieferant: 'Lieferant B', artikelnummer: 'B-9001', farbnummer: null, produktname: 'Clic Eiche', url: null, kollektion: 'Holzoptik', marke: null, hersteller: null, bestelleinheit: 'paket', procurementId: 'p3' },
          link: { status: 'fehlt', grund: 'Artikelnummer bei Lieferant B fehlt noch', suchlink: null } },
      ],
    },
    {
      handle: 'muster-traum-teppich-grau', titel: 'Muster Traum-Teppich Grau', shopUrl: 'https://www.teppich-paradies.net/products/muster-traum-teppich-grau',
      adminUrl: 'https://admin.shopify.com/store/sjjyq1-6w/products/333', status: 'active', produktgruppe: 'Muster',
      bild: null, eigenschaften: {}, muster: { vorhanden: true, handle: 'muster-traum-teppich-grau' },
      varianten: [
        { id: 'gid://shopify/ProductVariant/4', titel: 'Muster', sku: 'M-9099', farbe: null, preis: 4.9, waehrung: 'EUR', verfuegbar: true,
          einkauf: { lieferant: null, artikelnummer: null, farbnummer: null, produktname: null, url: null, kollektion: null, marke: null, hersteller: null, bestelleinheit: null, procurementId: null },
          original: { gefunden: true, quelle: 'sku', artikelnummer: 'A-4711', farbnummer: '023', lieferant: 'Lieferant A', url: 'https://lieferant-a.example/artikel/4711', kollektion: 'Trend', hersteller: null, produktTitel: 'Traum-Teppich Grau', produktHandle: 'traum-teppich-grau' } },
      ],
    },
  ];
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ erstellt: '2026-09-23T08:00:00Z', anzahl: produkte.length, produkte }));
  return dir;
}

test('lexikonListe meldet fehlende Datei mit Exportbefehl statt zu werfen', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends') });
  const r = api.lexikonListe({});
  assert.equal(r.verfuegbar, false);
  assert.equal(r.befehl, 'npm run lexikon:export');
});

test('lexikonListe liefert Trefferliste mit Bild, Produktgruppe und Farbanzahl', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonListe({});
  assert.equal(r.verfuegbar, true);
  assert.equal(r.anzahl, 3);
  assert.equal(r.treffer.count, 3);
  const grau = r.treffer.items.find(i => i.handle === 'traum-teppich-grau');
  assert.equal(grau.farbenAnzahl, 2);
  assert.equal(grau.produktgruppe, 'Teppichboden');
});

test('lexikonListe liefert Preis ab und Link-Zeichen in der Trefferliste', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonListe({});
  const grau = r.treffer.items.find(i => i.handle === 'traum-teppich-grau');
  assert.equal(grau.preisAb, 15.96);
  assert.equal(grau.preisEinheit, 'm2');
  assert.equal(grau.linkVorhanden, true, 'beide Varianten haben einen Link');

  const vinyl = r.treffer.items.find(i => i.handle === 'vinyl-clic-eiche');
  assert.equal(vinyl.linkVorhanden, false, 'Variante ohne Artikelnummer hat keinen Link');

  const muster = r.treffer.items.find(i => i.handle === 'muster-traum-teppich-grau');
  assert.equal(muster.linkVorhanden, true, 'Mustervariante hat ein gefundenes Original');
});

test('lexikonListe: Bestellampel je Treffer, Kopfzahlen und Filter "Nur gelb"/"Nur rot"', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  // Ohne Bildverzeichnis: Raumbild unbekannt, also nur die Lieferbarkeit.
  let r = api.lexikonListe({});
  assert.deepEqual(r.ampel, { rot: 0, gelb: 1, ruhig: 1, filter: '' }, 'Musterprodukt zaehlt nicht mit');
  const grau = r.treffer.items.find(i => i.handle === 'traum-teppich-grau');
  assert.deepEqual(grau.ampel, { stufe: 'gelb', wort: 'Teilweise lieferbar', text: '1 von 2 Farben nicht lieferbar' });
  assert.equal(r.treffer.items.find(i => i.handle === 'muster-traum-teppich-grau').ampel, null);
  // Mit Bildverzeichnis: Vinyl hat erfasste Bilder, aber kein Raumbild; ein Bild ohne Bildtyp beim Teppich bleibt unbekannt.
  fs.mkdirSync(path.join(dir, 'bildrechte'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bildrechte', 'bildrechte.csv'), 'media_id;produkt_handle;bildtyp;status\nm1;vinyl-clic-eiche;detail;geprueft\nm2;traum-teppich-grau;;ungeklaert\nm3;vinyl-clic-eiche;raum;entfernt\n');
  r = api.lexikonListe({});
  assert.deepEqual(r.ampel, { rot: 0, gelb: 2, ruhig: 0, filter: '' });
  assert.deepEqual(r.treffer.items.find(i => i.handle === 'vinyl-clic-eiche').ampel, { stufe: 'gelb', wort: 'Kein Raumbild', text: '' }, 'entferntes Raumbild zaehlt nicht');
  const gelb = api.lexikonListe({ ampel: 'gelb' });
  assert.deepEqual([gelb.treffer.count, gelb.ampel.filter], [2, 'gelb'], 'Zahl am Knopf = Laenge der Liste');
  assert.equal(api.lexikonListe({ ampel: 'rot' }).treffer.count, 0);
  assert.equal(api.lexikonListe({ ampel: 'quatsch' }).treffer.count, 3, 'unbekannter Filter: alle');
  assert.deepEqual(api.lexikonListe({ q: 'vinyl', ampel: 'gelb' }).ampel, { rot: 0, gelb: 1, ruhig: 0, filter: 'gelb' }, 'Kopfzahlen folgen der Suche');
  assert.deepEqual(api.lexikonProdukt('vinyl-clic-eiche').ampel, { stufe: 'gelb', wort: 'Kein Raumbild', text: '' });
});

test('lexikonListe sucht ueber Produktname, Handle, SKU, Lieferanten-Artikelnummer, Farbe und Kollektion', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.deepEqual(api.lexikonListe({ q: 'traum-teppich-grau' }).treffer.items.map(i => i.handle).sort(), ['muster-traum-teppich-grau', 'traum-teppich-grau']);
  assert.equal(api.lexikonListe({ q: 'vinyl-clic-eiche' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'TT-BE-01' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'A-4712' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'Beige' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'Holzoptik' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'nichts-passt-hier' }).treffer.count, 0);
});

test('lexikonListe: mehrere Woerter und angeklebte Nummer, Karte nennt passende Farbe und Lieferantennamen', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonListe({ q: 'Traumteppich Trend024' });
  assert.equal(r.treffer.count, 1);
  const karte = r.treffer.items[0];
  assert.equal(karte.handle, 'traum-teppich-grau');
  assert.deepEqual(karte.passend, [{ farbe: 'Beige', farbnummer: '024', artikelnummer: 'A-4712' }]);
  assert.equal(karte.lieferantName, 'Traumteppich', 'Treffer kam ueber den Lieferantennamen');
  // Farbnummer 023 trifft die Farbe Grau und das Muster dazu (ueber das Original)
  assert.deepEqual(api.lexikonListe({ q: 'trend 23' }).treffer.items.map(i => i.handle).sort(), ['muster-traum-teppich-grau', 'traum-teppich-grau']);
  // Ohne Farbnummer passen alle Farben - bei wenigen Farben stehen sie trotzdem samt Nummer da
  const alle = api.lexikonListe({ q: 'Traumteppich Trend' }).treffer.items.find(i => i.handle === 'traum-teppich-grau');
  assert.deepEqual(alle.passend.map(f => f.farbnummer), ['023', '024']);
  // ueber den Shop-Titel gesucht: keine Farbliste
  assert.deepEqual(api.lexikonListe({ q: 'Traum-Teppich' }).treffer.items.find(i => i.handle === 'traum-teppich-grau').passend, []);
  // Ueber den Shop-Titel gefunden: kein Lieferantenname noetig
  assert.equal(api.lexikonListe({ q: 'traum-teppich grau' }).treffer.items.find(i => i.handle === 'traum-teppich-grau').lieferantName, null);
});

test('lexikonListe paginiert serverseitig', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonListe({ page: 1, pageSize: 1 });
  assert.equal(r.treffer.items.length, 1);
  assert.equal(r.treffer.pages, 3);
});

test('lexikonProdukt liefert das volle Produkt inkl. Varianten und Einkaufsdaten', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonProdukt('traum-teppich-grau');
  assert.equal(r.verfuegbar, true);
  assert.equal(r.produkt.varianten.length, 2);
  assert.equal(r.produkt.varianten[0].einkauf.artikelnummer, 'A-4711');
  assert.equal(r.produkt.muster.vorhanden, true);
});

test('lexikonProdukt: Variante ohne Direkt- und Suchlink bekommt den Bestellweg des Lieferanten als Schnellzugriff', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  fs.mkdirSync(path.join(dir, 'lieferanten'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lieferanten', 'stammdaten.json'), JSON.stringify({
    lieferanten: { B: { kundennummer: 'K-7', ware: { weg: 'mail', mail: 'order@lieferant-b.example', telefon: '+49 30 2222222' } } },
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const sz = api.lexikonProdukt('vinyl-clic-eiche').produkt.varianten[0].link.schnellzugriff;
  assert.equal(sz.lieferant, 'B');
  assert.deepEqual(sz.aktionen.map(a => a.label), ['Bestellmail an Lieferant B', 'Anrufen']);
  assert.match(sz.aktionen[0].text, /Art\.-Nr\. B-9001/);
  assert.match(sz.aktionen[0].mailto, /^mailto:order@lieferant-b\.example\?subject=Bestellung/);
  // Varianten mit Link bleiben, wie sie sind.
  assert.equal(api.lexikonProdukt('traum-teppich-grau').produkt.varianten[0].link.schnellzugriff, undefined);
});

test('lexikonProdukt ohne Stammdaten: Schnellzugriff sagt, dass der Bestellweg fehlt', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const sz = api.lexikonProdukt('vinyl-clic-eiche').produkt.varianten[0].link.schnellzugriff;
  assert.deepEqual(sz.aktionen, []);
  assert.match(sz.hinweis, /Bestellweg von Lieferant B nicht hinterlegt/);
});

test('lexikonProdukt meldet unbekanntes Handle statt zu werfen', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonProdukt('gibt-es-nicht');
  assert.equal(r.verfuegbar, false);
});

test('einkaufProduktstatus liest den Lexikon-Export statt der Septemberdateien', () => {
  // Die Septemberdateien (plan.json/offen.json) wurden nie erneuert - der Reiter
  // meldete "0 von 509 vollstaendig" und laengst geschlossene Luecken.
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  const v = (id, einkauf, extra = {}) => ({ id: `gid://shopify/ProductVariant/${id}`, titel: 'Grau', farbe: 'Grau', sku: `S-${id}`, einkauf, link: {}, ...extra });
  const voll = { lieferant: 'A', artikelnummer: 'A-1', farbnummer: '1', bestelleinheit: 'paket', url: 'https://lieferant-a.example/p/1', produktname: 'X' };
  const produkte = [
    { handle: 'vollstaendig', titel: 'Vollständig', produktgruppe: 'Klickvinyl', varianten: [v(1, voll)] },
    { handle: 'ohne-lieferant', titel: 'Ohne Lieferant', produktgruppe: 'Teppichboden', varianten: [v(2, { ...voll, lieferant: null, artikelnummer: null })] },
    { handle: 'nur-link-fehlt', titel: 'Nur Link fehlt', produktgruppe: 'Wohnteppich', varianten: [v(3, { ...voll, lieferant: 'B', url: null })] },
    // Bestellbezeichnung ersetzt die Artikelnummer (Teppich nach Mass vom Hersteller)
    { handle: 'tnm-hersteller', titel: 'TnM', produktgruppe: 'Teppich nach Maß', varianten: [v(4, { ...voll, artikelnummer: null })] },
    // Wunschmass entsteht beim Zuschnitt - keine Aufgabe
    { handle: 'mit-wunschmass', titel: 'Mit Wunschmaß', produktgruppe: 'Teppichboden', varianten: [v(5, voll), v(6, { lieferant: 'A' }, { titel: 'Grau / Wunschmaß', wunschmass: true })] },
    { handle: 'muster-vollstaendig', titel: 'Muster', produktgruppe: 'Musterservice', varianten: [v(7, {}, { original: { gefunden: true } })] },
    { handle: 'kettelservice', titel: 'Kettelservice', produktgruppe: 'Service', varianten: [v(8, {})] },
    { handle: 'test-irgendwas', titel: 'Test', produktgruppe: 'Teppichboden', varianten: [v(9, {})] },
    { handle: 'rolle-sonderposten', titel: 'Restrolle', produktgruppe: 'Teppichboden', varianten: [v(10, {})] },
  ];
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ erstellt: '2026-10-12T13:50:00Z', anzahl: produkte.length, produkte }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.einkaufProduktstatus({ page: 1, pageSize: 50 });
  assert.equal(r.verfuegbar, true);
  assert.equal(r.stand, '2026-10-12T13:50:00Z');
  assert.deepEqual(r.gesamt, { anzahl: 5, vollstaendig: 3, handarbeit: 1, automatisch: 1, offen: 2 });
  const ohne = r.offen.items.find(e => e.handle === 'ohne-lieferant');
  assert.equal(ohne.status, 'handarbeit');
  assert.ok(ohne.offeneFelder.some(f => f.feld === 'lieferant' && f.blockierend));
  const link = r.offen.items.find(e => e.handle === 'nur-link-fehlt');
  assert.equal(link.status, 'automatisch');
  assert.equal(link.blockiertBestellung, false);
  assert.match(link.offeneFelder[0].naechsterSchritt, /Produktseite beim Lieferanten/);
});

test('lexikonMengenhilfe rechnet Paketware ueber operations/lib/umrechnung.mjs', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonMengenhilfe({ handle: 'traum-teppich-grau', variantenId: 'gid://shopify/ProductVariant/1', kundenmengeM2: '6' });
  assert.equal(r.verfuegbar, true);
  assert.equal(r.ergebnis.pakete, 3); // ceil(6/2.5)
  assert.equal(r.ergebnis.qmGesamt, 7.5);
  assert.match(r.ergebnis.text, /7,50 m² gesamt/, 'deutsches Komma, nicht "7.5"');
});

test('lexikonMengenhilfe meldet ehrlich UNGEKLAERT statt zu schaetzen, wenn eine Angabe fehlt', () => {
  const root = tmpRoot();
  const dir = lexikonFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.lexikonMengenhilfe({ handle: 'vinyl-clic-eiche', variantenId: 'gid://shopify/ProductVariant/3', kundenmengeM2: '10' });
  assert.equal(r.verfuegbar, true);
  assert.equal(r.ergebnis, null);
  assert.match(r.grund, /m² pro Paket.*nicht hinterlegt/);
});

test('lexikonMengenhilfe: Rollenbreite in Metern je Variante, m²-Ware direkt, Teppich nach Mass mit Hinweis', () => {
  // Shopify fuehrt custom.rollenbreite in Metern ("2.0", "4.0") - frueher wurde
  // pauschal durch 100 geteilt: 20 m² auf einer 2-m-Rolle ergaben 1000 lfm.
  const root = tmpRoot();
  const dir = path.join(root, 'privat');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  const variante = (id, extra = {}) => ({ id: `gid://shopify/ProductVariant/${id}`, titel: 'x', sku: `S-${id}`, einkauf: { bestelleinheit: 'lfm' }, ...extra });
  const produkte = [
    { handle: 'lino-200', titel: 'Lino', produktgruppe: 'Linoleumboden', eigenschaften: { rollenbreite: '2.0' }, varianten: [variante(1)] },
    { handle: 'tb-400-500', titel: 'TB', produktgruppe: 'Teppichboden', eigenschaften: {}, varianten: [variante(2, { rollenbreiteM: 4 }), variante(3, { rollenbreiteM: 5 })] },
    { handle: 'alt-cm', titel: 'Alt', produktgruppe: 'Teppichboden', eigenschaften: { rollenbreite: '400' }, varianten: [variante(4)] },
    { handle: 'tnm-m2', titel: 'TnM', produktgruppe: 'Teppich nach Maß', eigenschaften: {}, varianten: [variante(5, { einkauf: { bestelleinheit: 'm2' } })] },
    { handle: 'tnm-lfm', titel: 'TnM A', produktgruppe: 'Teppich nach Maß', eigenschaften: {}, varianten: [variante(6)] },
    { handle: 'unterlage', titel: 'Unterlage', produktgruppe: 'Verlege- u. Dämmunterlagen', eigenschaften: {}, varianten: [variante(7, { titel: '3 mm, 80 cm breit (je lfm)' })] },
  ];
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ erstellt: '2026-10-12T08:00:00Z', anzahl: produkte.length, produkte }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const mh = (handle, id, m2) => api.lexikonMengenhilfe({ handle, variantenId: `gid://shopify/ProductVariant/${id}`, kundenmengeM2: m2 });
  assert.equal(mh('lino-200', 1, '20').ergebnis.lfm, 10);
  assert.equal(mh('tb-400-500', 2, '20').ergebnis.lfm, 5);
  assert.equal(mh('tb-400-500', 3, '20').ergebnis.lfm, 4);
  assert.equal(mh('alt-cm', 4, '20').ergebnis.lfm, 5, 'Zentimeterwert bleibt lesbar');
  const m2 = mh('tnm-m2', 5, '6,004');
  assert.equal(m2.ergebnis.m2, 6.01);
  assert.match(m2.ergebnis.text, /6,01 m²/);
  const tnm = mh('tnm-lfm', 6, '6');
  assert.equal(tnm.ergebnis, null);
  assert.match(tnm.grund, /Teppich nach Maß/);
  assert.equal(mh('unterlage', 7, '4').ergebnis.lfm, 5, 'Breite aus "80 cm breit" im Variantentitel');
});

// ---------------------------------------------------------------------------
// Datenstand: aktualisierung.json (operations/scripts/aktualisieren.mjs)
// ---------------------------------------------------------------------------

test('aktualisierung meldet fehlende Datei mit Befehl statt erfundenem Stand', () => {
  const root = tmpRoot();
  const api = createApi({ gh: async () => '', root, privatDirPath: path.join(root, 'nirgends'), env: {} });
  const r = api.aktualisierung();
  assert.equal(r.verfuegbar, false);
  assert.ok(r.befehl.includes('daten:aktualisieren'));
  assert.equal(r.manuellVerfuegbar, false);
});

test('aktualisierung berechnet Alter und Veraltet-Flag je Teil', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  const jetzt = new Date('2026-09-23T12:00:00.000Z');
  const frisch = new Date(jetzt.getTime() - 2 * 60 * 60 * 1000).toISOString(); // vor 2h
  const alt = new Date(jetzt.getTime() - 30 * 60 * 60 * 1000).toISOString(); // vor 30h
  fs.writeFileSync(path.join(dir, 'aktualisierung.json'), JSON.stringify({
    aktualisiertAm: frisch,
    teile: {
      lexikon: { zeitpunkt: frisch, dauerMs: 1200, erfolg: true, anzahl: 50, meldung: null },
      bestellungen: { zeitpunkt: alt, dauerMs: 900, erfolg: true, anzahl: 50, meldung: null },
      kennzahlen: { zeitpunkt: frisch, dauerMs: 300, erfolg: false, anzahl: null, meldung: 'Kein Zugang in .env.local' },
    },
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, now: () => jetzt });
  const r = api.aktualisierung();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.teile.lexikon.veraltet, false);
  assert.equal(r.teile.bestellungen.veraltet, true);
  assert.equal(r.teile.kennzahlen.erfolg, false);
  assert.equal(r.teile.kennzahlen.meldung, 'Kein Zugang in .env.local');
});

test('aktualisierung: Grenze je Quelle - Bestellungen nach 30 Minuten veraltet, Lexikon erst nach einem Tag', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  const jetzt = new Date('2026-10-21T12:00:00.000Z');
  const vor40 = new Date(jetzt.getTime() - 40 * 60_000).toISOString();
  fs.writeFileSync(path.join(dir, 'aktualisierung.json'), JSON.stringify({ aktualisiertAm: vor40, teile: {
    bestellungen: { zeitpunkt: vor40, erfolg: true }, lexikon: { zeitpunkt: vor40, erfolg: true } } }));
  const r = createApi({ gh: async () => '', root, privatDirPath: dir, now: () => jetzt }).aktualisierung();
  assert.equal(r.teile.bestellungen.veraltet, true);
  assert.equal(r.teile.bestellungen.grenzeMs, 30 * 60_000);
  assert.equal(r.teile.lexikon.veraltet, false);
});

test('aktualisierung: fehlender Zeitpunkt eines Teils liefert veraltet=null statt zu werfen', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fs.writeFileSync(path.join(dir, 'aktualisierung.json'), JSON.stringify({ aktualisiertAm: null, teile: { lexikon: { erfolg: false, meldung: 'x' } } }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.aktualisierung();
  assert.equal(r.teile.lexikon.veraltet, null);
});

// ---------------------------------------------------------------------------
// Knopf "Jetzt aktualisieren" (aktualisierungStarten/aktualisierungStatus)
// ---------------------------------------------------------------------------

/** Legt unter root/operations/scripts/aktualisieren.mjs ein Fake-Skript ab, das
 * kurz "laeuft" (setTimeout) und dann eine eigene aktualisierung.json schreibt -
 * ohne echten Shopify-Zugang, aber mit demselben Vertrag wie das echte Skript. */
function fakeAktualisierenSkript(root, privatDir, { verzoegerungMs = 150, wirftFehler = false, argsDatei = null } = {}) {
  const dir = path.join(root, 'operations', 'scripts');
  fs.mkdirSync(dir, { recursive: true });
  const datei = path.join(dir, 'aktualisieren.mjs');
  fs.writeFileSync(datei, `
    import fs from 'node:fs';
    ${argsDatei ? `fs.writeFileSync(${JSON.stringify(argsDatei)}, JSON.stringify(process.argv.slice(2)));` : ''}
    setTimeout(() => {
      ${wirftFehler ? "throw new Error('absichtlicher Testfehler');" : `
      fs.mkdirSync(${JSON.stringify(privatDir)}, { recursive: true });
      fs.writeFileSync(${JSON.stringify(path.join(privatDir, 'aktualisierung.json'))}, JSON.stringify({
        aktualisiertAm: new Date().toISOString(),
        teile: { lexikon: { zeitpunkt: new Date().toISOString(), dauerMs: 5, erfolg: true, anzahl: 3, meldung: null } },
      }));`}
    }, ${verzoegerungMs});
  `);
  return datei;
}

/**
 * Wartet, bis der Kindprozess fertig ist, statt eine feste Zeit zu schlafen. Unter Last (Probekopie des
 * Nachziehens, parallele Suiten) brauchte allein der Start von node laenger als die frueheren 500 ms -
 * der Test war dann rot und hielt das Nachziehen des Dashboards an (05.11.).
 */
async function warteAufLaufende(api, hoechstensMs = 15000) {
  const bis = Date.now() + hoechstensMs;
  while (api.aktualisierungStatus().laeuft && Date.now() < bis) await new Promise(r => setTimeout(r, 25));
}

test('aktualisierungStarten: ohne Zugang kein leerer Lauf, alter Datenstand bleibt erhalten', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fs.writeFileSync(path.join(dir, 'aktualisierung.json'), JSON.stringify({ teile: { lexikon: { erfolg: true, anzahl: 3 } } }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: {} });
  assert.equal(api.aktualisierungStatus().manuellVerfuegbar, false);
  assert.throws(() => api.aktualisierungStarten(), e => e instanceof ApiError && e.status === 503);
  assert.equal(api.aktualisierungStatus().teile.lexikon.anzahl, 3);
});

test('aktualisierungStarten: startet den Kindprozess und meldet gestartet:true', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fakeAktualisierenSkript(root, dir, { verzoegerungMs: 100 });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  const r = api.aktualisierungStarten();
  assert.equal(r.gestartet, true);
  assert.equal(r.laeuft, true);
  assert.ok(r.seit);
});

test('aktualisierungStarten: holt nur die schnellen Teile (kein lexikon, kein bestand)', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  const argsDatei = path.join(dir, 'args.json');
  fakeAktualisierenSkript(root, dir, { verzoegerungMs: 10, argsDatei });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  api.aktualisierungStarten();
  await warteAufLaufende(api);
  assert.deepEqual(JSON.parse(fs.readFileSync(argsDatei, 'utf8')), ['--nur', 'bestellungen,kennzahlen,kunden,angebote,warenkoerbe']);
});

test('aktualisierungStarten: zweiter Aufruf waehrend eines Laufs startet nichts neu ("laeuft bereits")', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fakeAktualisierenSkript(root, dir, { verzoegerungMs: 300 });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  const erster = api.aktualisierungStarten();
  assert.equal(erster.gestartet, true);
  const zweiter = api.aktualisierungStarten();
  assert.equal(zweiter.gestartet, false);
  assert.equal(zweiter.laeuft, true);
  assert.equal(zweiter.seit, erster.seit);
});

test('aktualisierungStatus: laeuft waehrend des Laufs, danach fertig mit neuem Stand', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fakeAktualisierenSkript(root, dir, { verzoegerungMs: 150 });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  const vorher = api.aktualisierungStatus();
  assert.equal(vorher.laeuft, false);
  assert.equal(vorher.manuellVerfuegbar, true);
  api.aktualisierungStarten();
  const waehrend = api.aktualisierungStatus();
  assert.equal(waehrend.laeuft, true);
  await warteAufLaufende(api);
  const danach = api.aktualisierungStatus();
  assert.equal(danach.laeuft, false);
  assert.equal(danach.verfuegbar, true);
  assert.equal(danach.teile.lexikon.erfolg, true);
  assert.equal(danach.teile.lexikon.anzahl, 3);
});

test('kundenSuche ergaenzt fehlende Telefonnummern aus dem Kundenstamm', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  // Die Bestellung der Fixture traegt keine Telefonnummer; der Kundenstamm schon.
  fs.mkdirSync(path.join(dir, 'kunden'), { recursive: true });
  const kundeName = api0KundenName(createApi({ gh: async () => '', root, privatDirPath: dir }));
  fs.writeFileSync(path.join(dir, 'kunden', 'kunden.json'), JSON.stringify({
    erstellt: '2026-09-24T10:00:00Z', anzahl: 1,
    kunden: [{ name: kundeName, email: null, telefon: '+4930999888', telefonQuelle: 'lieferadresse' }],
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const treffer = api.kundenSuche({ filter: 'alle' }).treffer;
  const mitTelefon = treffer.find(t => t.name === kundeName);
  assert.equal(mitTelefon.telefon, '+4930999888');
  assert.equal(mitTelefon.telefonQuelle, 'lieferadresse');
});

/** Name, unter dem die Fixture-Bestellung gefuehrt wird - der Stamm muss darauf passen. */
function api0KundenName(api) {
  const t = api.kundenSuche({ filter: 'alle' }).treffer;
  return t[0]?.name;
}

test('kundenSuche zeigt auch Shopify-Kunden ohne Bestellung in dieser Datei', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  fs.mkdirSync(path.join(dir, 'kunden'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'kunden', 'kunden.json'), JSON.stringify({
    erstellt: '2026-09-24T10:00:00Z', anzahl: 1,
    kunden: [{
      name: 'Erika Musterfrau', email: 'erika@example.test', telefon: '+4930111222',
      telefonQuelle: 'lieferadresse', anzahlBestellungen: 0, gesamtumsatz: 0, waehrung: 'EUR',
      anschrift: { ort: 'Oranienburg' },
    }],
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const treffer = api.kundenSuche({ filter: 'alle' }).treffer;
  const neu = treffer.find(t => t.name === 'Erika Musterfrau');
  assert.ok(neu, 'Kunde ohne Bestellung fehlt in der Liste');
  assert.equal(neu.nurStammdaten, true);
  assert.equal(neu.telefon, '+4930111222');
  // Freitextsuche erfasst ihn ebenfalls
  assert.ok(api.kundenSuche({ q: 'erika', filter: 'alle' }).treffer.some(t => t.name === 'Erika Musterfrau'));
});

test('kundenSuche: Zahlen je Filterknopf passen zur Laenge der jeweiligen Liste', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  fs.mkdirSync(path.join(dir, 'kunden'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'kunden', 'kunden.json'), JSON.stringify({
    erstellt: '2026-09-24T10:00:00Z', anzahl: 1,
    kunden: [{ name: 'Erika Musterfrau', email: 'erika@example.test', telefon: '+4930111222', anschrift: { ort: 'Oranienburg' } }],
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const { zahlen } = api.kundenSuche({ filter: '' });
  for (const f of ['alle', 'in_arbeit', 'fertig', 'rueckruf_offen', 'muster', 'test']) {
    assert.equal(zahlen[f], api.kundenSuche({ filter: f === 'alle' ? '' : f }).treffer.length, `Filter ${f}`);
  }
  assert.ok(zahlen.alle >= 1);
  const gesucht = api.kundenSuche({ q: 'erika', filter: '' });
  assert.equal(gesucht.zahlen.alle, 1, 'Zahlen gelten fuer die aktuelle Suche');
});

test('kundenDetail zeigt auch einen Kunden ohne Bestellung in dieser Datei', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  fs.mkdirSync(path.join(dir, 'kunden'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'kunden', 'kunden.json'), JSON.stringify({
    erstellt: '2026-09-24T10:00:00Z', anzahl: 1,
    kunden: [{
      name: 'Erika Musterfrau', email: 'erika@example.test', telefon: '+4930111222',
      anzahlBestellungen: 2, gesamtumsatz: 250, waehrung: 'EUR',
      anschrift: { name: 'Erika Musterfrau', strasse: 'Musterweg 1', plz: '16515', ort: 'Oranienburg', land: 'DE', telefon: null },
    }],
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = api.kundenDetail({ key: 'email:erika@example.test' });
  assert.equal(r.verfuegbar, true);
  assert.equal(r.nurStammdaten, true);
  assert.equal(r.kunde.kunde.name, 'Erika Musterfrau');
  assert.equal(r.kunde.lieferadresse.ort, 'Oranienburg');
  assert.match(r.kunde.hinweis, /ausserhalb der hier exportierten Daten/);
  // Links tragen nur den Kurzwert; er fuehrt zur selben Akte und nennt den echten Schluessel
  const ueberLink = api.kundenDetail({ key: kundenLinkWert('email:erika@example.test') });
  assert.equal(ueberLink.kunde.kunde.name, 'Erika Musterfrau');
  assert.equal(ueberLink.kunde.key, 'email:erika@example.test');
  assert.equal(api.kundenDetail({ key: kundenLinkWert('email:gibtsnicht@example.test') }).verfuegbar, false);
  // Unbekannter Schluessel bleibt eine ehrliche Fehlanzeige
  assert.equal(api.kundenDetail({ key: 'email:gibtsnicht@example.test' }).verfuegbar, false);
});

test('shopwacheStatus liest das Pruefergebnis und meldet sonst ehrlich nichts', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api0 = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal((await api0.shopwacheStatus()).verfuegbar, false);

  fs.mkdirSync(path.join(dir, 'shopwache'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'shopwache', 'status.json'), JSON.stringify({
    geprueftAm: '2026-09-24T12:00:00Z', basis: 'https://shop.example', ampel: 'gelb',
    kritisch: 0, warnungen: 1, seiten: [], preise: [], befunde: [{ art: 'warnung', titel: 'Suche laedt langsam', text: '3.4 s' }],
    speicher: { ampel: 'gelb', freiGiB: 23, belegtProzent: 95, gemessenAm: '2026-09-24T12:00:00Z' },
  }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const r = await api.shopwacheStatus();
  assert.equal(r.verfuegbar, true);
  assert.equal(r.ampel, 'gelb');
  assert.equal(r.befunde.length, 1);
  assert.equal(r.speicher.freiGiB, 23, 'der freie Speicher (Shop-Wache) kommt unveraendert mit');
  // Im Test fragt niemand den Rechner (TP_TAILSCALE_PRUEFEN=0 in _testumgebung.mjs).
  assert.equal(r.tailscale.status, 'nicht-geprueft');
});

test('shopwacheStatus: Stand des Monatslaufs Google-Bewertung faehrt mit, ohne Datei null', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal((await api.shopwacheStatus()).googleBewertung, null);
  fs.mkdirSync(path.join(dir, 'google-bewertung'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'google-bewertung', 'status.json'), JSON.stringify({
    geprueftAm: '2026-11-01T05:40:00Z', ampel: 'rot', meldung: 'Quelle antwortet mit HTTP 400', letzterErfolg: '2026-10-01T05:40:00Z',
  }));
  assert.deepEqual((await api.shopwacheStatus()).googleBewertung, {
    geprueftAm: '2026-11-01T05:40:00Z', ampel: 'rot', meldung: 'Quelle antwortet mit HTTP 400', letzterErfolg: '2026-10-01T05:40:00Z',
  });
});

test('shopwacheStatus: Stand des Antwort-Dienstes Google-Bewertungen faehrt mit, ohne Datei null', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal((await api.shopwacheStatus()).googleAntworten, null);
  fs.mkdirSync(path.join(dir, 'google-antworten'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'google-antworten', 'status.json'), JSON.stringify({
    geprueftAm: '2026-12-03T08:40:00Z', zustand: 'ok', ampel: 'gelb', meldung: '0 gepostet, 1 neue Entwürfe', letzterErfolg: '2026-12-03T08:40:00Z',
    entwuerfe: [{ id: 'r1', sterne: 1, auszug: 'x', entwurf: 'Guten Tag, …', grund: '1 Stern', autor: 'nicht weitergeben' }],
  }));
  assert.deepEqual((await api.shopwacheStatus()).googleAntworten, {
    geprueftAm: '2026-12-03T08:40:00Z', zustand: 'ok', meldung: '0 gepostet, 1 neue Entwürfe', letzterErfolg: '2026-12-03T08:40:00Z',
    entwuerfe: [{ id: 'r1', sterne: 1, auszug: 'x', entwurf: 'Guten Tag, …', grund: '1 Stern' }],
  });
});

test('shopwacheStatus: Stand der Google-Ads-Beobachtung faehrt mit, ohne Datei null', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal((await api.shopwacheStatus()).werbung, null);
  const stand = { geprueftAm: '2026-12-25T08:00:00Z', datenBis: '2026-12-24', messung: { zustand: 'ok', text: '' }, ohneKauf: [{ name: 'A', kosten14: 160, kaeufe14: 0 }] };
  fs.mkdirSync(path.join(dir, 'ads-beobachtung'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ads-beobachtung', 'status.json'), JSON.stringify({ ...stand, kampagnen: [] }));
  assert.deepEqual((await api.shopwacheStatus()).werbung, stand);
});

test('shopwacheStatus: Auslauf-Befunde archivierter Produkte (nicht mehr im Lexikon) fallen weg', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  fs.mkdirSync(path.join(dir, 'auslauf'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'auslauf', 'status.json'), JSON.stringify({
    geprueftAm: '2026-10-26T04:23:00Z', ampel: 'rot', ausfaelle: [], befunde: [
      { lieferant: 'D', ergebnis: 'fehlt', handles: ['testlinie-gobi', 'muster-testlinie-gobi'] },
      { lieferant: 'D', ergebnis: 'fehlt', handles: ['testlinie-puna'] },
      { lieferant: 'A', ergebnis: 'hinweis', handles: ['testboden-eiche'] },
    ],
  }));
  // Ohne Lexikon-Export bleibt alles stehen.
  let r = (await api.shopwacheStatus()).auslauf;
  assert.equal(r.befunde.length, 3);
  assert.equal(r.archiviert, 0);
  assert.equal(r.ampel, 'rot');

  // gobi: das Hauptprodukt ist archiviert, das Musterprodukt noch nicht -> bleibt offen. puna ist ganz weg.
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  const lexikon = handles => fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({ produkte: handles.map(handle => ({ handle, status: 'ACTIVE' })) }));
  lexikon(['muster-testlinie-gobi', 'testboden-eiche', 'anderes-produkt']);
  r = (await api.shopwacheStatus()).auslauf;
  assert.deepEqual(r.befunde.map(b => b.handles[0]), ['testlinie-gobi', 'testboden-eiche']);
  assert.equal(r.archiviert, 1);
  assert.equal(r.ampel, 'rot');

  // Alles Fehlende archiviert: nur der Hinweis bleibt, die Ampel wird gelb; ohne Befunde gruen.
  lexikon(['testboden-eiche']);
  r = (await api.shopwacheStatus()).auslauf;
  assert.deepEqual([r.befunde.length, r.archiviert, r.ampel], [1, 2, 'gelb']);
  lexikon(['ein-ganz-anderes-produkt']);   // andere Dateigroesse: der Lexikon-Zwischenspeicher prueft Groesse und Zeit
  r = (await api.shopwacheStatus()).auslauf;
  assert.deepEqual([r.befunde.length, r.archiviert, r.ampel], [0, 3, 'gruen']);
});

test('shopwacheStatus: Stand der Produktdaten-Pruefung faehrt mit, ohne Datei null', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal((await api.shopwacheStatus()).produktpruefung, null);
  fs.mkdirSync(path.join(dir, 'produktpruefung'), { recursive: true });
  const befunde = [{ schluessel: 'bild|x', regel: 'bild', handle: 'testboden', titel: 'Testboden', seit: '2026-11-30T07:00:00.000Z' }];
  fs.writeFileSync(path.join(dir, 'produktpruefung', 'status.json'), JSON.stringify({ geprueftAm: '2026-11-30T08:00:00.000Z', produkte: 1, varianten: 1, befunde }));
  assert.deepEqual((await api.shopwacheStatus()).produktpruefung, { geprueftAm: '2026-11-30T08:00:00.000Z', befunde });
});

test('shopwacheStatus liefert den Stand der Routinen (Mac-Dienst) mit - auch ohne Shop-Wache, nur eingerichtete', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const agents = path.join(root, 'LaunchAgents');
  fs.mkdirSync(agents);
  const jetzt = new Date('2026-10-26T09:40:00Z');
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, launchAgentsDir: agents, now: () => jetzt });
  fs.mkdirSync(path.join(dir, 'routinen', 'postfach'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'routinen', 'postfach', 'status-lieferbelege.json'), JSON.stringify({
    schema: 1, id: 'lieferbelege', ok: false, art: 'abgelehnt', meldung: 'Werkzeug abgelehnt: Write', zeit: '2026-10-26T09:35:00Z', seit: '2026-10-26T07:35:00Z',
  }));
  assert.deepEqual((await api.shopwacheStatus()).routinen, [], 'ohne Plist gilt der Dienst als nicht eingerichtet');
  fs.writeFileSync(path.join(agents, 'net.teppich-paradies.postfach.plist'), '<plist/>');
  const r = await api.shopwacheStatus();
  assert.equal(r.verfuegbar, false);
  assert.deepEqual(r.routinen.map(x => [x.id, x.ok, x.meldung, x.stumm]), [
    ['lieferbelege', false, 'Werkzeug abgelehnt: Write', false],
    ['serviceanfragen', true, '', false],
  ]);
});

test('shopwacheStatus liefert den Stand der Sicherung mit (fuer das To-do auf Heute)', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, now: () => new Date('2026-10-28T08:00:00Z') });
  fs.writeFileSync(path.join(dir, 'sicherungsstand.json'), JSON.stringify({ letzterErfolg: '2026-10-26T20:30:00Z', letzterFehler: { am: '2026-10-27T20:30:00Z', meldung: 'tar: Fehler' } }));
  const s = (await api.shopwacheStatus()).sicherung;
  assert.deepEqual([s.status, s.letzterErfolg, s.letzterFehler.meldung], ['alt', '2026-10-26T20:30:00.000Z', 'tar: Fehler']);
});

test('shopwacheStatus meldet Tailscale - auch wenn die Shop-Wache noch nie lief; hoechstens eine Abfrage je Minute', async () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  let abfragen = 0;
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, tailscale: async () => { abfragen += 1; return { status: 'gestoppt', zustand: 'Stopped' }; } });
  const [a, b] = await Promise.all([api.shopwacheStatus(), api.shopwacheStatus()]);
  assert.equal(a.verfuegbar, false);
  assert.deepEqual(a.tailscale, { status: 'gestoppt', zustand: 'Stopped' });
  assert.deepEqual(b.tailscale, a.tailscale);
  await api.shopwacheStatus();
  assert.equal(abfragen, 1, 'gleichzeitige und spaetere Abfragen innerhalb einer Minute teilen sich eine Antwort');
  // Eine kaputte Abfrage wird zu "unbekannt", nie zu einem Fehler der Shop-Wache.
  const kaputt = createApi({ gh: async () => '', root, privatDirPath: dir, tailscale: async () => { throw new Error('kein Zugriff'); } });
  assert.equal((await kaputt.shopwacheStatus()).tailscale.status, 'unbekannt');
});

// -- Aufgaben & Organisation: Rechte serverseitig --------------------------

function orgApi(root, dir) {
  return createApi({ gh: async () => '', root, privatDirPath: dir });
}

test('persönliche Notizen erreichen die API eines anderen Benutzers nicht', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org');
  const ahmet = { kuerzel: 'ahmet', name: 'Ahmet', rolle: 'inhaber' };
  const ben = { kuerzel: 'ben', name: 'Ben', rolle: 'mitarbeiter' };

  const api = orgApi(root, dir);
  api.orgNeu({ typ: 'NOTE', titel: 'Private Preisidee', sichtbarkeit: 'PRIVAT' }, { benutzer: ahmet });
  api.orgNeu({ typ: 'NOTE', titel: 'Musterrollen hinten links', sichtbarkeit: 'TEAM' }, { benutzer: ahmet });

  // Ben sieht nur die Team-Notiz - in JEDER Liste, auch in der Suche
  const teamNotizen = api.orgListe({ bereich: 'team-notizen', benutzer: ben });
  assert.deepEqual(teamNotizen.eintraege.map(e => e.titel), ['Musterrollen hinten links']);
  const suche = api.orgListe({ bereich: 'archiv', q: 'preisidee', benutzer: ben });
  assert.equal(suche.eintraege.length, 0);
  const eigene = api.orgListe({ bereich: 'meine-notizen', benutzer: ben });
  assert.equal(eigene.eintraege.length, 0);

  // Ahmet sieht seine eigene
  assert.equal(api.orgListe({ bereich: 'meine-notizen', benutzer: ahmet }).eintraege.length, 1);
});

test('fremde Einträge lassen sich nicht über die ID öffnen oder ändern', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org2');
  const ahmet = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };
  const api = orgApi(root, dir);
  const { eintrag } = api.orgNeu({ typ: 'NOTE', titel: 'Geheim', sichtbarkeit: 'PRIVAT' }, { benutzer: ahmet });

  assert.equal(api.orgEintrag({ id: eintrag.id, benutzer: ben }).verfuegbar, false);
  assert.throws(() => api.orgAendern({ id: eintrag.id, felder: { titel: 'gekapert' } }, { benutzer: ben }), /Berechtigung/);
  assert.throws(() => api.orgKommentar({ id: eintrag.id, text: 'hallo' }, { benutzer: ben }), /Berechtigung/);
});

test('Mitarbeiter darf eigene zugewiesene Aufgabe ändern, fremde nicht', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org3');
  const chef = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };
  const api = orgApi(root, dir);
  const meins = api.orgNeu({ titel: 'Muster prüfen', verantwortlich: 'ben' }, { benutzer: chef }).eintrag;
  const fremd = api.orgNeu({ titel: 'Buchhaltung', verantwortlich: 'thomas' }, { benutzer: chef }).eintrag;

  assert.equal(api.orgAendern({ id: meins.id, felder: { status: 'IN_PROGRESS' } }, { benutzer: ben }).ok, true);
  assert.throws(() => api.orgAendern({ id: fremd.id, felder: { status: 'DONE' } }, { benutzer: ben }), /Berechtigung/);
});

test('Analyse schlägt vor und meldet Doppelgänger, ohne zu speichern', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org4');
  const ahmet = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Neues Logo in Shopify einbauen' }, { benutzer: ahmet });

  const a = api.orgAnalyse({ text: 'Shop Logo austauschen', benutzer: ahmet });
  assert.equal(a.vorschlag.typ, 'TASK');
  assert.equal(a.doppelgaenger.length, 1);
  assert.match(a.doppelgaenger[0].titel, /Logo/);
  // nichts gespeichert
  assert.equal(api.orgListe({ bereich: 'team-aufgaben', ansicht: 'alle', benutzer: ahmet }).anzahl, 1);
});

test('Kennzahlen zählen nur, was der Benutzer sehen darf', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org5');
  const ahmet = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Für Ben', verantwortlich: 'ben', prioritaet: 'URGENT' }, { benutzer: ahmet });
  api.orgNeu({ titel: 'Für Ahmet', verantwortlich: 'ahmet', prioritaet: 'URGENT' }, { benutzer: ahmet });

  const k = api.orgKennzahlen({ benutzer: ben });
  assert.equal(k.meine.offen, 1, 'Ben sieht eine eigene Aufgabe');
  assert.equal(k.team.offen, 2, 'Team-Aufgaben sind für alle sichtbar');
});

test('"Meine Aufgaben" zeigt nur Zugewiesenes - Unzugewiesenes bleibt im Team', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org6');
  const ich = { kuerzel: 'tristan', rolle: 'inhaber' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Dashboard-Skript anpassen', verantwortlich: 'tristan', prioritaet: 'HIGH' }, { benutzer: ich });
  api.orgNeu({ titel: 'Muster beim Lieferanten bestellen' }, { benutzer: ich });   // ohne Namen

  const meine = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'fokus', benutzer: ich });
  assert.deepEqual(meine.eintraege.map(e => e.titel), ['Dashboard-Skript anpassen']);

  const team = api.orgListe({ bereich: 'team-aufgaben', ansicht: 'alle', person: 'unzugewiesen', benutzer: ich });
  assert.deepEqual(team.eintraege.map(e => e.titel), ['Muster beim Lieferanten bestellen']);

  assert.equal(api.orgKennzahlen({ benutzer: ich }).meine.offen, 1);

  // Technik ohne Namen darf nicht zwischen den Listen verschwinden: das Team
  // sieht sie nicht, also muss sie bei dem stehen, der die Technik macht.
  api.orgNeu({ titel: 'Produktseite reparieren', bereich: 'Online-Shop' }, { benutzer: ich });
  const nachher = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'offen', benutzer: ich });
  assert.ok(nachher.eintraege.some(e => e.titel === 'Produktseite reparieren'));
  const team2 = api.orgListe({ bereich: 'team-aufgaben', ansicht: 'offen', gruppe: '', benutzer: ich });
  assert.equal(team2.eintraege.some(e => e.titel === 'Produktseite reparieren'), false);
});

test('Aufgabenliste liefert die Dringlichkeitsabschnitte in derselben Reihenfolge wie die Einträge', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-dringlichkeit');
  const ich = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Später prüfen', verantwortlich: 'ahmet', prioritaet: 'LOW' }, { benutzer: ich });
  api.orgNeu({ titel: 'Heute entscheiden', verantwortlich: 'ahmet', prioritaet: 'URGENT' }, { benutzer: ich });
  const liste = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'offen', benutzer: ich });
  assert.deepEqual(liste.eintraege.map(e => [e.titel, e.dringlichkeit]), [
    ['Heute entscheiden', 'jetzt'], ['Später prüfen', 'weitere'],
  ]);
});

test('Prioritätsfilter fasst normale und alte niedrige Aufgaben zusammen und zählt Gruppen korrekt', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-prioritaetsfilter');
  const ich = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Sofortiger Shop-Fix', bereich: 'Online-Shop', verantwortlich: 'ahmet', prioritaet: 'URGENT' }, { benutzer: ich });
  api.orgNeu({ titel: 'Shop-Fix mit Termin', bereich: 'Online-Shop', verantwortlich: 'ahmet', prioritaet: 'HIGH' }, { benutzer: ich });
  api.orgNeu({ titel: 'Normale Shop-Aufgabe', bereich: 'Online-Shop', verantwortlich: 'ahmet', prioritaet: 'NORMAL' }, { benutzer: ich });
  api.orgNeu({ titel: 'Alte niedrige Aufgabe', bereich: 'Website & KI', verantwortlich: 'ahmet', prioritaet: 'LOW' }, { benutzer: ich });

  const dringend = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'offen', prioritaet: 'URGENT', benutzer: ich });
  assert.deepEqual(dringend.eintraege.map(e => e.titel), ['Sofortiger Shop-Fix']);
  const rest = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'offen', prioritaet: 'REST', benutzer: ich });
  assert.deepEqual(rest.eintraege.map(e => e.titel), ['Normale Shop-Aufgabe', 'Alte niedrige Aufgabe']);
  assert.equal(rest.anzahl, 2);
  assert.equal(rest.gruppen.reduce((summe, g) => summe + g.anzahl, 0), 2);
});

test('Stand für ChatGPT: offene Aufgaben mit Zuständigkeit und Erklärung, Erledigtes nicht', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-org7');
  const ich = { kuerzel: 'Inhaber', rolle: 'inhaber' };
  const api = orgApi(root, dir);
  api.orgNeu({ titel: 'Produktbilder ergänzen', bereich: 'Online-Shop', beschreibung: '45 Produkte ohne Bild' }, { benutzer: ich });
  api.orgNeu({ titel: 'Frau Meier zurückrufen', bereich: 'Kunden' }, { benutzer: ich });
  const fertig = api.orgNeu({ titel: 'Altes Angebot geschlossen', bereich: 'Angebote / Lexware' }, { benutzer: ich });
  api.orgAendern({ id: fertig.eintrag.id, felder: { status: 'DONE' } }, { benutzer: ich });

  const d = api.orgExportText({ benutzer: ich });
  assert.equal(d.anzahl, 2, 'Erledigtes zählt nicht mit');
  assert.match(d.text, /\[Online-Shop\] Produktbilder ergänzen \(ich\) :: 45 Produkte ohne Bild/);
  assert.match(d.text, /\[Kunden\] Frau Meier zurückrufen \(Team\)/);
  assert.equal(/Altes Angebot/.test(d.text), false);
  assert.match(d.text, /Leg nichts davon noch einmal an/);
});

test('Baustellenfotos: Eingang legt Eintrag mit Bildern und Produktzuordnung an', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-fotos');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), JSON.stringify({
    produkte: [{ handle: 'selene-linoleumboden-620', titel: 'Selene Linoleumboden Farbe 620' }],
  }));
  const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };
  const api = orgApi(root, dir);
  const bild = Buffer.from('foto').toString('base64');

  // Ohne Zustimmung entsteht gar nichts - auch keine Datei auf der Platte
  assert.throws(
    () => api.fotosNeu({ auftrag: '1042', fotos: [{ name: 'a.png', typ: 'image/png', daten: bild }] }, { benutzer: ben }),
    /Zustimmung/,
  );
  assert.equal(api.fotosListe({ benutzer: ben }).anzahl, 0);

  const r = api.fotosNeu({
    auftrag: '1042', boden: 'Selene 620', notiz: 'Wohnzimmer 4 × 5 m', einwilligung: true,
    fotos: [{ name: 'raum.png', typ: 'image/png', daten: bild }],
  }, { benutzer: ben });

  assert.equal(r.anzahl, 1);
  assert.equal(r.produkt.handle, 'selene-linoleumboden-620');
  assert.equal(r.eintrag.bereich, 'Baustelle', 'landet in einer Liste, die jemand ansieht');
  assert.match(r.eintrag.beschreibung, /Wohnzimmer 4 × 5 m/);

  const liste = api.fotosListe({ benutzer: ben });
  assert.equal(liste.anzahl, 1);
  assert.equal(liste.eintraege[0].produkt, 'selene-linoleumboden-620');
  assert.equal(liste.eintraege[0].fotos.length, 1);

  // Das Bild ist über den vorhandenen Anhangweg abrufbar
  const gelesen = api.orgAnhangLesen({ id: r.id, datei: liste.eintraege[0].fotos[0].datei, benutzer: ben });
  assert.equal(fs.readFileSync(gelesen.pfad).toString(), 'foto');

  // Fotos gehören ins Team, nicht in die persönliche Liste des Inhabers -
  // sichtbar sind sie dort unter "Kunden & Aufträge".
  const meine = api.orgListe({ bereich: 'meine-aufgaben', ansicht: 'offen', benutzer: { kuerzel: 'Inhaber', rolle: 'inhaber' } });
  assert.equal(meine.eintraege.some(e => e.id === r.id), false);
  const team = api.orgListe({ bereich: 'team-aufgaben', ansicht: 'offen', gruppe: 'kunden', benutzer: ben });
  assert.equal(team.eintraege.some(e => e.id === r.id), true, 'Baustellenfotos stehen in der Team-Liste');
});

test('Team verwalten: anlegen, Rolle, sperren - mit Schutz für den letzten Inhaber', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-team');
  fs.mkdirSync(dir, { recursive: true });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  const chef = { kuerzel: 'ahmet', rolle: 'inhaber' };
  const ben = { kuerzel: 'ben', rolle: 'mitarbeiter' };

  assert.equal(api.teamListe().eingerichtet, false, 'ohne Zugänge läuft alles als Inhaber');

  api.teamAendern({ was: 'anlegen', name: 'Ahmet', kuerzel: 'ahmet', passwort: 'geheim12345', rolle: 'inhaber' }, { benutzer: chef });
  api.teamAendern({ was: 'anlegen', name: 'Ben', kuerzel: 'ben', passwort: 'geheim12345', rolle: 'mitarbeiter' }, { benutzer: chef });
  assert.equal(api.teamListe().benutzer.length, 2);

  // Passwörter verlassen den Server nicht und liegen nicht im Klartext
  const roh = fs.readFileSync(path.join(dir, 'benutzer.json'), 'utf8');
  assert.equal(roh.includes('geheim12345'), false, 'nur der Hash wird gespeichert');
  assert.equal(JSON.stringify(api.teamListe()).toLowerCase().includes('hash'), false, 'kein Hash an die Oberfläche');

  // Ein Mitarbeiter kommt hier nicht durch - serverseitig, nicht nur im Frontend
  assert.throws(() => api.teamAendern({ was: 'rolle', kuerzel: 'ben', rolle: 'inhaber' }, { benutzer: ben }), /Nur der Inhaber/);

  // Der letzte Inhaber kann sich nicht selbst aussperren
  assert.throws(() => api.teamAendern({ was: 'rolle', kuerzel: 'ahmet', rolle: 'mitarbeiter' }, { benutzer: chef }), /einzige Inhaber/);
  assert.throws(() => api.teamAendern({ was: 'sperren', kuerzel: 'ahmet' }, { benutzer: chef }), /einzige Inhaber/);

  // Zu kurze Passwörter lehnt schon die Fachlogik ab
  assert.throws(() => api.teamAendern({ was: 'anlegen', name: 'X', kuerzel: 'x', passwort: 'kurz', rolle: 'lesen' }, { benutzer: chef }), /mindestens 8/);

  const nachher = api.teamAendern({ was: 'sperren', kuerzel: 'ben' }, { benutzer: chef });
  assert.equal(nachher.benutzer.find(b => b.kuerzel === 'ben').aktiv, false);
  assert.equal(api.teamAendern({ was: 'entsperren', kuerzel: 'ben' }, { benutzer: chef }).benutzer.find(b => b.kuerzel === 'ben').aktiv, true);
});

test('Rechte: Mitarbeiter kommt nicht an Inhaber-Endpunkte, Notzugang bleibt Inhaber', async () => {
  const { handleApi } = await import('../../../scripts/serve-dashboard.mjs');
  const antwort = () => {
    const res = { code: null, body: null, writeHead(c) { this.code = c; return this; }, end(b) { this.body = b; },
      setHeader() {}, getHeader() { return null; } };
    return res;
  };
  const anfrage = (pfad, { method = 'GET', host = 'localhost:8001' } = {}) => ({ method, url: pfad, headers: { host } });

  const chef = { name: 'Ahmet', kuerzel: 'ahmet', rolle: 'inhaber' };
  const ben = { name: 'Ben', kuerzel: 'ben', rolle: 'mitarbeiter' };

  // Mitarbeiter darf GitHub-Aufgaben nicht umhängen - das schreibt öffentlich
  let res = antwort();
  await handleApi(anfrage('/api/tasks/92/transition', { method: 'POST' }), res, '/api/tasks/92/transition', ben);
  assert.equal(res.code, 403);

  // ... und die Zugangsverwaltung sieht er auch nicht
  res = antwort();
  await handleApi(anfrage('/api/team/liste'), res, '/api/team/liste', ben);
  assert.equal(res.code, 403);

  // Fremder Host wird abgewiesen, auch lesend (DNS-Rebinding)
  res = antwort();
  await handleApi(anfrage('/api/kunden/liste', { host: 'boese.example' }), res, '/api/kunden/liste', chef);
  assert.equal(res.code, 403);

  // Der Notzugang (kein Mehrbenutzerbetrieb) bleibt Inhaber
  res = antwort();
  await handleApi(anfrage('/api/team/liste'), res, '/api/team/liste', null);
  assert.notEqual(res.code, 403);
});

test('Der erste Zugang muss der Inhaber sein - sonst sperrt sich niemand wieder auf', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-erster');
  fs.mkdirSync(dir, { recursive: true });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });

  assert.throws(
    () => api.teamAendern({ was: 'anlegen', name: 'Ben', kuerzel: 'ben', passwort: 'geheim12345', rolle: 'mitarbeiter' }, { benutzer: null }),
    /erste Zugang muss dein eigener sein/,
  );
  // Ohne ausdrückliche Rolle wird der erste Zugang zum Inhaber statt zum Mitarbeiter
  const r = api.teamAendern({ was: 'anlegen', name: 'Ahmet', kuerzel: 'ahmet', passwort: 'geheim12345' }, { benutzer: null });
  assert.equal(r.benutzer[0].rolle, 'inhaber');
  // Danach sind Mitarbeiter normal anlegbar
  const r2 = api.teamAendern({ was: 'anlegen', name: 'Ben', kuerzel: 'ben', passwort: 'geheim12345', rolle: 'mitarbeiter' }, { benutzer: { kuerzel: 'ahmet', rolle: 'inhaber' } });
  assert.equal(r2.benutzer.find(b => b.kuerzel === 'ben').rolle, 'mitarbeiter');
});

test('Eigenes Passwort: nur mit dem bisherigen, und nur für sich selbst', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-pw');
  fs.mkdirSync(dir, { recursive: true });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  api.teamAendern({ was: 'anlegen', name: 'Ahmet', kuerzel: 'ahmet', passwort: 'alt12345678', rolle: 'inhaber' }, { benutzer: null });
  const ich = { name: 'Ahmet', kuerzel: 'ahmet', rolle: 'inhaber' };

  assert.throws(() => api.eigenesPasswort({ alt: 'falsch1234', neu: 'neu12345678' }, { benutzer: ich }), /bisherige Passwort stimmt nicht/);
  assert.throws(() => api.eigenesPasswort({ alt: 'alt12345678', neu: 'kurz' }, { benutzer: ich }), /mindestens 8/);
  assert.throws(() => api.eigenesPasswort({ alt: 'alt12345678', neu: 'neu12345678' }, { benutzer: null }), /angemeldet/);

  assert.equal(api.eigenesPasswort({ alt: 'alt12345678', neu: 'neu12345678' }, { benutzer: ich }).ok, true);
  // Das neue Passwort gilt, das alte nicht mehr
  assert.throws(() => api.eigenesPasswort({ alt: 'alt12345678', neu: 'noch12345678' }, { benutzer: ich }), /stimmt nicht/);
  assert.equal(api.eigenesPasswort({ alt: 'neu12345678', neu: 'noch12345678' }, { benutzer: ich }).ok, true);
});

test('Notizen zum Kunden: nur die verknüpften, neueste zuerst', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-kundennotiz');
  const ich = { kuerzel: 'ben', rolle: 'mitarbeiter' };
  const api = orgApi(root, dir);

  api.orgNeu({ titel: 'Frau Meier: Muster Beige nachschicken', verknuepft: { art: 'kunde', id: 'meier@example.de', titel: 'Frau Meier' } }, { benutzer: ich });
  api.orgNeu({ titel: 'Frau Meier: Termin am Freitag', verknuepft: { art: 'kunde', id: 'meier@example.de', titel: 'Frau Meier' } }, { benutzer: ich });
  api.orgNeu({ titel: 'Herr Krause: Rechnung offen', verknuepft: { art: 'kunde', id: 'krause@example.de', titel: 'Herr Krause' } }, { benutzer: ich });
  api.orgNeu({ titel: 'Ohne Kundenbezug' }, { benutzer: ich });

  const d = api.orgZuKunde({ key: 'meier@example.de', benutzer: ich });
  assert.equal(d.anzahl, 2);
  assert.equal(d.eintraege[0].titel, 'Frau Meier: Termin am Freitag', 'neueste zuerst');
  assert.equal(api.orgZuKunde({ key: 'krause@example.de', benutzer: ich }).anzahl, 1);
  assert.equal(api.orgZuKunde({ key: '', benutzer: ich }).anzahl, 0);

  // Private Notizen einer anderen Person tauchen nicht in fremden Akten auf
  const anna = { kuerzel: 'anna', rolle: 'mitarbeiter' };
  api.orgNeu({ typ: 'NOTE', titel: 'Privat zu Meier', sichtbarkeit: 'PRIVAT', verknuepft: { art: 'kunde', id: 'meier@example.de' } }, { benutzer: anna });
  assert.equal(api.orgZuKunde({ key: 'meier@example.de', benutzer: ich }).anzahl, 2);
  assert.equal(api.orgZuKunde({ key: 'meier@example.de', benutzer: anna }).anzahl, 3);
});

test('Kaputte Datei sieht nicht mehr aus wie eine fehlende', () => {
  const root = tmpRoot();
  const dir = path.join(root, 'privat-kaputt');
  fs.mkdirSync(path.join(dir, 'lexikon'), { recursive: true });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });

  // Fehlt sie, bleibt es der ruhige Normalfall
  const fehlt = api.lexikonListe({});
  assert.equal(fehlt.verfuegbar, false);
  assert.equal(fehlt.fehler, false);
  assert.match(fehlt.hinweis, /Noch keine Lexikon-Daten/);

  // Ist sie beschädigt, wird das gesagt - vorher stand dort "noch nicht exportiert"
  fs.writeFileSync(path.join(dir, 'lexikon', 'produkte.json'), '{ das ist kein json');
  const kaputt = api.lexikonListe({});
  assert.equal(kaputt.verfuegbar, false);
  assert.equal(kaputt.fehler, true);
  assert.match(kaputt.hinweis, /beschädigt/);
});

// ---------------------------------------------------------------------------
// Robustheit (Pruefung 2026-10-12)
// ---------------------------------------------------------------------------

test('Blockieren schreibt den Grund in "## Blocker" im Issue - dort liest ihn die Oberflaeche', async () => {
  const issue = baseIssue({ labels: [{ name: 'status:in-arbeit' }, { name: 'priority:p1' }, { name: 'area:produktseite' }], assignee: { login: 'ahmet' }, assignees: [{ login: 'ahmet' }] });
  const { gh, calls } = fakeGh({ issue });
  const api = createApi({ gh, root: tmpRoot() });
  await api.transition(41, { target: 'blockiert', reason: 'Warte auf Freigabe vom Inhaber' });
  const edit = calls.find(c => c[0] === 'issue' && c[1] === 'edit');
  const body = edit[edit.indexOf('--body') + 1];
  assert.match(body, /## Blocker\nWarte auf Freigabe vom Inhaber$/);
  assert.ok(body.startsWith(issue.body), 'der bisherige Body bleibt stehen');
  assert.ok(edit.includes('status:blockiert'));
  // Ein anderer Statuswechsel fasst den Body nicht an.
  const { gh: gh2, calls: calls2 } = fakeGh({ issue: baseIssue() });
  await createApi({ gh: gh2, root: tmpRoot() }).transition(41, { target: 'in-arbeit', owner: 'ahmet' });
  assert.ok(!calls2.find(c => c[1] === 'edit').includes('--body'));
});

test('readJsonGecacht: dieselbe Datei wird erst nach einer Aenderung neu gelesen', () => {
  const dir = wegwerfOrdner('cc-lexikon-cache-');
  const datei = path.join(dir, 'produkte.json');
  assert.equal(readJsonGecacht(datei), null, 'fehlt -> null');
  fs.writeFileSync(datei, JSON.stringify({ produkte: [{ handle: 'a' }] }));
  const erst = readJsonGecacht(datei);
  assert.equal(readJsonGecacht(datei), erst, 'unveraendert -> derselbe Stand ohne neues Lesen');
  fs.writeFileSync(datei, JSON.stringify({ produkte: [{ handle: 'a' }, { handle: 'b' }] }));
  fs.utimesSync(datei, new Date(), new Date(Date.now() + 5000));
  assert.equal(readJsonGecacht(datei).produkte.length, 2, 'neue Fassung wird gelesen');
  fs.rmSync(datei);
  assert.equal(readJsonGecacht(datei), null, 'geloescht -> null, kein alter Stand');
});

test('Lexikon-Suche nutzt den Zwischenspeicher und sieht einen neuen Export sofort', () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('cc-lexikon-');
  fs.mkdirSync(path.join(dir, 'lexikon'));
  const datei = path.join(dir, 'lexikon', 'produkte.json');
  fs.writeFileSync(datei, JSON.stringify({ erstellt: '2026-10-12T10:00:00Z', produkte: [{ handle: 'kontura', titel: 'Kontura', varianten: [] }] }));
  const api = createApi({ gh: async () => '', root, privatDirPath: dir });
  assert.equal(api.lexikonListe({ q: 'kontura' }).treffer.count, 1);
  assert.equal(api.lexikonListe({ q: 'serena' }).treffer.count, 0);
  fs.writeFileSync(datei, JSON.stringify({ erstellt: '2026-10-12T11:00:00Z', produkte: [{ handle: 'kontura', titel: 'Kontura', varianten: [] }, { handle: 'serena', titel: 'Serena', varianten: [] }] }));
  fs.utimesSync(datei, new Date(), new Date(Date.now() + 5000));
  assert.equal(api.lexikonListe({ q: 'serena' }).treffer.count, 1);
  assert.equal(api.lexikonProdukt('serena').produkt.titel, 'Serena');
});

test('"Jetzt aktualisieren": ein abgebrochener Lauf bleibt als letzterKnopfLauf sichtbar, Teilfehler nicht', async () => {
  const root = tmpRoot();
  const dir = wegwerfOrdner('tp-aktualisierung-');
  fakeAktualisierenSkript(root, dir, { verzoegerungMs: 20, wirftFehler: true });
  const api = createApi({ gh: async () => '', root, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  const vorher = console.error; const zeilen = []; console.error = z => zeilen.push(z);
  try {
    const start = api.aktualisierungStarten();
    await warteAufLaufende(api);
    const s = api.aktualisierungStatus();
    assert.equal(s.laeuft, false);
    assert.equal(s.letzterKnopfLauf.seit, start.seit);
    assert.match(s.letzterKnopfLauf.fehler, /absichtlicher Testfehler/);
    assert.deepEqual(api.aktualisierung().letzterKnopfLauf, s.letzterKnopfLauf);
    assert.match(zeilen.join('\n'), /\[aktualisierung\] Knopf-Lauf seit .* abgebrochen/);
  } finally { console.error = vorher; }

  // Exit 1 mit vollstaendigem Bericht: einzelne Quellen scheiterten - kein Abbruch.
  const root2 = tmpRoot();
  const skript = path.join(root2, 'operations', 'scripts');
  fs.mkdirSync(skript, { recursive: true });
  fs.writeFileSync(path.join(skript, 'aktualisieren.mjs'), "console.log('Aktualisierung: /tmp/x'); console.log('  bestand: FEHLER · Kein Zugang'); process.exitCode = 1;");
  const api2 = createApi({ gh: async () => '', root: root2, privatDirPath: dir, env: { SHOPIFY_ADMIN_TOKEN: 'test-only' } });
  console.error = () => {};
  try {
    api2.aktualisierungStarten();
    await warteAufLaufende(api2);
  } finally { console.error = vorher; }
  assert.equal(api2.aktualisierungStatus().letzterKnopfLauf.fehler, null);
});

test('aktualisierung meldet ungepushte Commits im Gedaechtnis-Vault nur mit gesetztem Ordner', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  const vault = path.join(root, 'vault');
  fs.mkdirSync(path.join(vault, '.git'), { recursive: true }); // kein echtes Repository: Stand nicht lesbar
  const mit = createApi({ gh: async () => '', root, privatDirPath: dir, gedaechtnisDir: vault });
  assert.equal(mit.aktualisierung().betrieb.gedaechtnis.status, 'fehler');
  assert.equal(mit.aktualisierungStatus().betrieb.gedaechtnis.status, 'fehler');
  assert.equal(createApi({ gh: async () => '', root, privatDirPath: dir }).aktualisierung().betrieb.gedaechtnis, undefined);
});

test('kundenSuche meldet einen gültigen, aber leeren Bestellexport (für die Ladenpost), sonst nicht', () => {
  const root = tmpRoot();
  const dir = privatFixture(root);
  assert.equal(createApi({ gh: async () => '', root, privatDirPath: dir }).kundenSuche({ q: '#2001' }).ohneBestellungen, undefined);
  for (const leer of [[], { exportiertAm: '2026-09-22T10:00:00Z', orders: [] }]) {
    fs.writeFileSync(path.join(dir, 'bestelluebersicht', 'orders.json'), JSON.stringify(leer));
    const r = createApi({ gh: async () => '', root, privatDirPath: dir }).kundenSuche({ q: '#2001' });
    assert.deepEqual([r.verfuegbar, r.ohneBestellungen], [true, true], JSON.stringify(leer));
  }
});
