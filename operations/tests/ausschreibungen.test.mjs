import test from 'node:test';
import assert from 'node:assert/strict';
import { tedAbfrage, ausTed, ausOcds, ausRss, ausBundHtml, ausDtvp, imUmkreis, bereinigen, neuSeit, behalteVorherige } from '../lib/ausschreibungen.mjs';

// Nur erfundene Daten.
const release = (cpv, region, titel = 'Bodenbelag Kita') => ({
  ocid: `ocds-${cpv}-${region}`, buyer: { id: 'K1', name: 'Testbau GmbH' },
  parties: [{ id: 'K1', address: { locality: 'Oranienburg', region } }],
  tender: { title: titel, tenderPeriod: { endDate: '2026-11-02T10:00:00+01:00' }, items: [{ classification: { id: cpv }, deliveryAddress: { region } }] },
});

test('TED-Abfrage traegt CPV, Regionen und Fristbeginn', () => {
  const q = tedAbfrage('2026-10-19').query;
  assert.match(q, /454321\*/);
  assert.match(q, /DE40A/);
  assert.match(q, />=20261019$/);
});

test('TED-Antwort: deutscher Titel bevorzugt', () => {
  const [t] = ausTed({ notices: [{ 'publication-number': '1-2026', 'notice-title': { hun: 'x', deu: 'Boden' }, 'buyer-name': { deu: ['Amt'] }, 'deadline-receipt-tender-date-lot': ['2026-11-01+01:00'] }] });
  assert.equal(t.titel, 'Boden');
  assert.equal(t.auftraggeber, 'Amt');
  assert.equal(t.frist, '2026-11-01');
});

test('OCDS: nur passende CPV im Umkreis', () => {
  assert.equal(ausOcds(release('45432100-5', 'DE40A')).ort, 'Oranienburg');
  assert.equal(ausOcds(release('72000000', 'DE40A', 'Software Kita')), null);
  assert.ok(ausOcds(release('45000000', 'DE40A')), 'Sammel-CPV: der Titel entscheidet');
  assert.equal(ausOcds(release('45432100', 'DEB35')), null);
});

test('OCDS: nationale Bekanntmachung mit grober Region und PLZ im Ort', () => {
  const national = (ort, extra = {}) => ({
    ocid: `ocds-${ort}`, tag: ['tender'], buyer: { name: 'Testamt' }, parties: [{ name: 'Testamt' }],
    tender: { title: 'Schule, Maler- und Bodenbelagsarbeiten', procurementMethodDetails: 'Public announcement',
      items: [{ classification: { id: '45442100-8' }, deliveryAddress: { locality: ort, region: 'DE4' } }], ...extra },
  });
  const t = ausOcds(national('16515 Oranienburg'));
  assert.equal(t.ort, '16515 Oranienburg');
  assert.equal(t.verfahren, 'Öffentliche Ausschreibung');
  assert.equal(t.frist, null);
  assert.equal(ausOcds(national('03050 Cottbus')), null, 'Lausitz liegt nicht im Umkreis');
  assert.ok(ausOcds(national('Musterdorf')), 'ohne PLZ lieber zeigen');
  assert.equal(ausOcds(national('16515 Oranienburg', { title: 'Schule, Malerarbeiten' })), null, 'weder CPV noch Titel passen');
  assert.equal(ausOcds({ ...national('16515 Oranienburg'), tag: ['award'] }), null, 'Zuschlag ist keine Ausschreibung');
  assert.equal(ausOcds({ ...national('16515 Oranienburg'), tag: ['planning'] }), null, 'Vorinformation ist noch keine Ausschreibung');
});

test('Links aus den Feeds: nur http(s), javascript: & Co. fallen weg', () => {
  const mitDoks = documents => { const r = release('45432100', 'DE40A'); r.tender.documents = documents; return ausOcds(r); };
  assert.equal(mitDoks([{ url: 'javascript:alert(1)' }]).link, null);
  assert.equal(mitDoks([{ url: ' JavaScript:alert(1)' }, { url: 'data:text/html,x' }]).link, null);
  assert.equal(mitDoks([{ url: 'javascript:alert(1)' }, { url: 'https://vergabe.example/doku' }]).link, 'https://vergabe.example/doku');
  assert.equal(mitDoks([{ url: 'https://vergabe.example/a' }]).link, 'https://vergabe.example/a');
  assert.equal(mitDoks(undefined).link, null);
  const ted = deu => ausTed({ notices: [{ 'publication-number': '1-2026', links: { html: { DEU: deu } } }] })[0].link;
  assert.equal(ted('javascript:alert(1)'), 'https://ted.europa.eu/de/notice/-/detail/1-2026');
  assert.equal(ted('https://ted.europa.eu/de/notice/-/detail/1-2026'), 'https://ted.europa.eu/de/notice/-/detail/1-2026');
});

test('bereinigen und neuSeit', () => {
  const a = { id: 'a', titel: 'X', auftraggeber: 'Y', frist: '2026-11-01' };
  const alt = { id: 'b', titel: 'Z', auftraggeber: 'Y', frist: '2026-10-01' };
  const doppelt = { ...a, id: 'c' };
  assert.deepEqual(bereinigen([a, alt, doppelt], '2026-10-19').map(t => t.id), ['a']);
  assert.deepEqual(neuSeit([a], [{ id: 'a' }]), []);
  // Doppel ohne Auftraggeber (Berliner Feed) faellt zusammen und ergaenzt die fehlende Frist.
  const [e, e2] = bereinigen([{ id: 'o', titel: 'Boden Kita', auftraggeber: 'Amt', frist: null }, { id: 'r', titel: 'boden kita', auftraggeber: '', frist: '2026-11-20', verfahren: 'UVgO' }, { id: 'u', titel: 'Boden  Kita', auftraggeber: 'Amt\n', frist: null }], '2026-10-19');
  assert.equal(e2, undefined);
  assert.deepEqual([e.id, e.frist, e.verfahren], ['o', '2026-11-20', 'UVgO']);
  // Kleine und nahe zuerst: Oberhavel vor Berlin, EU-Verfahren ans Ende - auch mit der fruehesten Frist.
  assert.deepEqual(bereinigen([
    { id: 'eu', titel: 'A', quelle: 'TED', ort: 'Berlin', frist: '2026-10-20' },
    { id: 'berlin', titel: 'B', verfahren: 'Öffentliche Ausschreibung', ort: '13086 Berlin', frist: '2026-10-25' },
    { id: 'nah', titel: 'C', verfahren: 'Beschränkte Ausschreibung', ort: '16515 Oranienburg', frist: '2026-11-30' },
    { id: 'ohne-frist', titel: 'D', verfahren: 'Öffentliche Ausschreibung', ort: 'Potsdam', frist: null },
    { id: 'eu-klartext', titel: 'E', verfahren: 'Offenes Verfahren (EU)', ort: '16515 Oranienburg', frist: '2026-10-21' },
  ], '2026-10-19').map(t => t.id), ['nah', 'berlin', 'ohne-frist', 'eu-klartext', 'eu']);
});

test('Umkreis: PLZ bis 50 km, sonst NUTS-3, Berlin als Land', () => {
  assert.equal(imUmkreis('DE40A', ''), true);
  assert.equal(imUmkreis('DE409', ''), false, 'Maerkisch-Oderland liegt ueberwiegend weiter als 50 km');
  assert.equal(imUmkreis('DE402', '16515'), true, 'die PLZ ist genauer als der Kreis');
  assert.equal(imUmkreis('DE4', '15344'), true, 'Strausberg 47 km');
  assert.equal(imUmkreis('DE4', '14770'), false, 'Brandenburg an der Havel 60 km');
  assert.equal(imUmkreis('DE4', '15526'), false, 'Bad Saarow ueber 70 km');
  assert.equal(imUmkreis('DE3', ''), true);
  assert.equal(imUmkreis('DE4', '16515'), true);
  assert.equal(imUmkreis('DE4', '03046'), false);
  assert.equal(imUmkreis('', '16515'), true);
  assert.equal(imUmkreis('', '80331'), false);
  assert.equal(imUmkreis('', ''), false);
});

test('OCDS: Lieferung zaehlt, Fliesen nicht; Wert und Umfang aus den Losen', () => {
  const mit = (cpv, titel) => ausOcds({ ocid: 'x', tag: ['tender'], buyer: { name: 'Testamt' },
    tender: { title: titel, items: [{ classification: { id: cpv }, deliveryAddress: { locality: '16515 Oranienburg', region: 'DE4' } }],
      lots: [{ title: titel, description: 'ca. 180 m2 Linoleum', value: { amount: 12000 } }] } });
  assert.deepEqual([mit('39531400-7', 'Lieferung').wert, mit('44112200-0', 'Lieferung').umfang], [12000, 'ca. 180 m2 Linoleum']);
  assert.equal(mit('45431000-7', 'Fliesenarbeiten'), null);
});

test('RSS bund.de und Berlin: Suchwort im Titel, PLZ im Umkreis, Frist und Verfahren', () => {
  const bund = `<rss><channel><item><title>Rathaus - Bodenbelagsarbeiten</title><link>https://bund.example/a.html#track=feed</link>
    <description><![CDATA[ Erf&uuml;llungsort: <strong>16515 Oranienburg</strong><br />Vergabestelle: <strong>Stadt M&#252;sterstadt</strong><br />
    <br />Angebotsfrist:  <strong>25.11.2026 09:03</strong> <br />Veröffentlichungsende:  <strong>24.11.2026 23:59</strong>]]></description></item>
    <item><title>Bodenbelagsarbeiten</title><link>https://bund.example/b.html</link><description><![CDATA[Erf&uuml;llungsort: <strong>80331 München</strong>]]></description></item>
    <item><title>Tischlerarbeiten</title><link>https://bund.example/c.html</link><description><![CDATA[Erf&uuml;llungsort: <strong>16515 Oranienburg</strong>]]></description></item></channel></rss>`;
  const [t, ...rest] = ausRss(bund, 'service.bund.de');
  assert.equal(rest.length, 0);
  assert.deepEqual([t.id, t.auftraggeber, t.ort, t.frist], ['https://bund.example/a.html', 'Stadt Müsterstadt', '16515 Oranienburg', '2026-11-25']);
  const berlin = `<rss><channel><item><title>Schule: Linoleum</title><description><![CDATA[Verfahrensart: Öffentliche Ausschreibung (VOB/A)<br>
    Ausführungsort: 13507, Berlin<br> Ablauf Angebotsfrist: 01.12.2026, 11:00 Uhr<br> Online seit: 12.11.2026 ]]></description>
    <link>javascript:alert(1)</link></item></channel></rss>`;
  const [b] = ausRss(berlin, 'berlin.de');
  assert.deepEqual([b.verfahren, b.ort, b.frist, b.link], ['Öffentliche Ausschreibung (VOB/A)', '13507 Berlin', '2026-12-01', null]);
  const [e] = ausRss(`<rss><channel><item><title>Maler- und Bodenlegerarbeiten</title><description><![CDATA[Ausführungsort: 13086, Berlin<br>
    Eröffnungstermin: 14.12.2026<br> Online seit: 12.11.2026 ]]></description><link>https://berlin.example/x</link></item></channel></rss>`, 'berlin.de');
  assert.deepEqual([e.ort, e.frist], ['13086 Berlin', '2026-12-14']);
});

test('dtvp.de: offene Ausschreibungen mit Berlin/Brandenburg im Namen, Frist, Link ohne Sitzungskennung', () => {
  // Aufbau wie die Antwort der oeffentlichen CPV-Liste vom 13.11.2026 (gekuerzt), Inhalte erfunden.
  const zeile = (seit, frist, titel, typ, stelle, pid, art = 'secured') => `<tr>
    <td style="width: 120px; text-align: center;"><abbr title='${seit} um 13:33 Uhr'>
      ${seit} </abbr></td>
    <td style="width: 140px; text-align: center;">${frist ? `<abbr title='${frist} um 12:00 Uhr'> ${frist} </abbr>` : '<abbr title="Die Frist ist bei diesem Verfahren nicht vorhanden">nv</abbr>'}</td>
    <td class="word-break">
      ${titel}
    </td>
    <td style="width: 120px;">VOB/A<br />${typ}</td>
    <td style="min-width:200px;">${stelle}</td>
    <td style="width: 80px;text-align:center;"><a class="noTextDecorationLink" href="https://www.dtvp.de/Center/${art}/company/projectForwarding.do;jsessionid=abc.node1?pid=${pid}" target="_blank"><img alt="Projektraum"></a></td>
  </tr>`;
  const seite = (...zeilen) => `<table><thead><tr><th>Ver&ouml;ffentlicht</th><th>Kurzbezeichnung</th></tr></thead><tbody>${zeilen.join('')}</tbody></table>
    <table><tr><td>Auftragsgegenstand</td><td>Anzahl Bekanntmachungen</td></tr></table>`;
  const html = seite(
    zeile('12.11.2026', '26.11.2026', 'Rahmenvereinbarung Gewerk 08 Bodenbelags- und Parkettarbeiten &quot;Nord&quot;', 'Ausschreibung', 'Bezirksamt Musterbezirk von Berlin', 101),
    zeile('12.11.2026', null, 'Bodenbelagsarbeiten Rathaus', 'Vergebener Auftrag', 'Stadt Potsdam', 102),
    zeile('11.11.2026', null, 'Bodenbelagsarbeiten Kita', 'Beabsichtigte Ausschreibung', 'Stadt Bernau bei Berlin', 103),
    zeile('11.11.2026', '01.12.2026', 'Bodenbelagsarbeiten Schule, Berliner Str. 5', 'Ausschreibung', 'Stadt Musterstadt am Rhein', 104),
    zeile('10.11.2026', '02.12.2026', 'Hochschule, Maler- und Bodenbelagsarbeiten', 'Ausschreibung', 'Brandenburgischer Landesbetrieb für Bauen', 105, 'public'),
    zeile('10.11.2026', '03.12.2026', 'Los 11 Bodenbelagsarbeiten', 'Ausschreibung', 'Neubrandenburger Wohnungsgesellschaft mbH', 106),
  );
  const { treffer, fertig } = ausDtvp(html, '2026-11-06');
  assert.equal(fertig, false, 'alles neuer als der Stichtag: weiterblaettern');
  assert.deepEqual(treffer.map(t => t.id.split('pid=')[1]), ['101', '105']);
  const [t, b] = treffer;
  assert.deepEqual([t.quelle, t.titel, t.auftraggeber, t.frist, t.verfahren, t.ort],
    ['dtvp.de', 'Rahmenvereinbarung Gewerk 08 Bodenbelags- und Parkettarbeiten "Nord"', 'Bezirksamt Musterbezirk von Berlin', '2026-11-26', 'VOB/A Ausschreibung', '']);
  assert.equal(t.link, 'https://www.dtvp.de/Center/secured/company/projectForwarding.do?pid=101');
  assert.equal(b.link, 'https://www.dtvp.de/Center/public/company/projectForwarding.do?pid=105');
  // Stichtag mitten in der Seite: aeltere Zeilen fallen weg, danach ist Schluss. Leere Seite ebenso.
  const alt = ausDtvp(html, '2026-11-11');
  assert.deepEqual([alt.fertig, alt.treffer.length], [true, 1]);
  assert.deepEqual(ausDtvp('<html>Wartung</html>', '2026-11-06'), { treffer: [], fertig: true });
  // Doppel aus dem Export des Bundes (ohne Frist): faellt zusammen, die Frist kommt von dtvp.de.
  const [e, e2] = bereinigen([{ quelle: 'oeffentlichevergabe.de', id: 'ocds-1', titel: t.titel, auftraggeber: t.auftraggeber, ort: '13437 Berlin', frist: null }, t], '2026-11-13');
  assert.equal(e2, undefined);
  assert.deepEqual([e.id, e.ort, e.frist], ['ocds-1', '13437 Berlin', '2026-11-26']);
});

test('behalteVorherige: Treffer einer ausgefallenen Quelle bleiben stehen und kommen danach nicht wieder als neu', () => {
  const vorher = [
    { quelle: 'TED', id: 'ted-1', titel: 'Bodenbelag Schule', auftraggeber: 'Bezirk', frist: '2026-12-20' },
    { quelle: 'oeffentlichevergabe.de', id: 'ocds-1', titel: 'Teppich Rathaus', auftraggeber: 'Stadt', frist: null },
    { quelle: 'berlin.de', id: 'b-1', titel: 'Boden Kita', auftraggeber: '', frist: '2026-12-15' },
    { quelle: 'berlin.de', id: 'b-2', titel: 'Boden ohne Frist', auftraggeber: '', frist: null },
    { quelle: 'service.bund.de', id: 's-1', titel: 'Linoleum Amt', auftraggeber: 'Amt', frist: null },
  ];
  const ausfaelle = [{ quelle: 'TED', grund: 'Timeout' }, { quelle: 'oeffentlichevergabe.de 2026-12-06', grund: 'HTTP 503' }];
  assert.deepEqual(behalteVorherige(vorher, ausfaelle).map(t => t.id), ['ted-1', 'ocds-1', 'b-1']);
  // Ohne Ausfall bleibt es bei der bisherigen Regel: berlin.de und dtvp.de mit Frist.
  assert.deepEqual(behalteVorherige(vorher, []).map(t => t.id), ['b-1']);
  assert.deepEqual(behalteVorherige(null, ausfaelle), []);
  // TED fiel aus, die anderen Quellen liefern wie zuvor: nichts davon ist "neu".
  const lauf = [vorher[1], vorher[4]];
  const treffer = bereinigen([...lauf, ...behalteVorherige(vorher, [ausfaelle[0]])], '2026-12-07');
  assert.deepEqual(neuSeit(treffer, vorher), []);
});

// Aufbau der Suchseite von service.bund.de (Stand 12/2026), Daten erfunden.
const bundEintrag = (uid, titel, stelle, ort, frist) => `
<li class="results-list__item"><div class="results-list__content"><h3 class="results-list__title">
<a href="/ausschreibungen/ausschreibungen-detail?tx_tenders_tenders%5Baction%5D=tenderShow&amp;tx_tenders_tenders%5Bcontroller%5D=Tender&amp;tx_tenders_tenders%5BtenderUid%5D=${uid}&amp;cHash=abc">${titel}</a></h3>
<p class="results-list__meta results-list__meta--provider">${stelle}</p>
<ul class="results-list__meta-list">
<li class="results-list__meta"><span class="results-list__meta-label">Vergabeart:</span> VOB </li>
<li class="results-list__meta"><span class="results-list__meta-label">Ort:</span> ${ort} </li></ul></div>
<div class="results-list__aside"><span class="results-list__deadline"><span class="results-list__meta-label">Angebotsfrist:</span> ${frist} </span></div></li>`;

test('service.bund.de-Trefferliste: Boden-Titel im Umkreis mit Frist, Rest faellt weg', () => {
  const html = `<ul>${[
    bundEintrag(1, 'Bodenbelagsarbeiten Rathaus', 'Stadt Beispielhausen', '16515 Oranienburg', '15.12.2026'),
    bundEintrag(2, 'Parkett Schule', 'Gemeinde Weitweg', '66629 Freisen', '12.10.2026'),
    bundEintrag(3, 'Baureinigung Neubau', 'Amt Nah', '16515 Oranienburg', '20.12.2026'),
  ].join('')}</ul>`;
  const { treffer, anzahl } = ausBundHtml(html);
  assert.equal(anzahl, 3);
  assert.equal(treffer.length, 1);
  const [t] = treffer;
  assert.deepEqual([t.quelle, t.titel, t.auftraggeber, t.ort, t.frist, t.verfahren],
    ['service.bund.de', 'Bodenbelagsarbeiten Rathaus', 'Stadt Beispielhausen', '16515 Oranienburg', '2026-12-15', 'VOB']);
  assert.match(t.link, /^https:\/\/service\.bund\.de\/ausschreibungen\/ausschreibungen-detail\?.*tenderUid%5D=1$/);
  assert.deepEqual(ausBundHtml('<html>nichts</html>'), { treffer: [], anzahl: 0 });
});
