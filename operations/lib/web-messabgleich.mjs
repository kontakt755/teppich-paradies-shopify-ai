// ShopifyQL sales und GA4 purchase, identische abgeschlossene Berliner Kalendertage.
// In der API ausschließlich die Positivliste der Summen verwenden, nie einzelne Zeilen.
const datum = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const zone = 'Europe/Berlin';
const zahl = v => Number.isSafeInteger(v) && v >= 0;
const felder = ['web', 'treffer', 'ohneTreffer', 'importiert', 'nichtGesetzt', 'mehrdeutig', 'mitQuelle', 'gaOhneWeb', 'shopOhneQuelle'];
export function pruefeMessung(d, jetzt = new Date()) {
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(jetzt);
  if (!d || d.version !== 1 || d.zone !== zone || !datum(d.von) || !datum(d.bis)
      || d.von > d.bis || d.bis >= heute || !felder.every(k => zahl(d[k]))
      || (d.web > 0 && d.treffer === 0 && d.gaOhneWeb === 0)
      || d.treffer + d.ohneTreffer !== d.web || d.shopOhneQuelle > d.web
      || d.importiert + d.nichtGesetzt + d.mehrdeutig + d.mitQuelle !== d.treffer) return null;
  return { version: 1, zone, von: d.von, bis: d.bis, ...Object.fromEntries(felder.map(k => [k, d[k]])) };
}

function quelle(s) {
  const v = String(s ?? '').trim().toLowerCase();
  const teil = v.split(/\s*\/\s*/, 1)[0].replace(/^\((.*)\)$/, '$1').trim();
  if (teil === 'unassigned imported') return 'importiert';
  if (!teil || ['not set', 'other', 'unassigned', 'data not available', 'unknown'].includes(teil)) return 'nichtGesetzt';
  return 'mitQuelle';
}
function id(v) {
  if (typeof v !== 'string' || !/^[1-9]\d*$/.test(v)) throw Error('Bestellkennung fehlt oder ist nicht eindeutig.');
  return v;
}

export function abgleich(shop, ga, jetzt = new Date()) {
  if (!shop || !ga || shop.zone !== zone || ga.zone !== zone || shop.von !== ga.von || shop.bis !== ga.bis
      || shop.vollstaendig !== true || ga.vollstaendig !== true || ga.event !== 'purchase'
      || !Array.isArray(shop.rows) || shop.rows.length !== shop.rowCount
      || !Array.isArray(ga.rows) || ga.rows.length !== ga.rowCount)
    throw Error('Beide vollständigen Berichte für denselben Berliner Zeitraum erforderlich.');
  for (const meta of [ga, ga.metadata]) {
    if (meta?.dataLossFromOtherRow || meta?.subjectToThresholding || meta?.samplingMetadatas?.length
        || (meta?.timeZone !== undefined && meta.timeZone !== zone))
      throw Error('GA4-Bericht eingeschränkt oder Zeitzone abweichend.');
  }
  const web = new Map(), kanaele = new Map(), kaeufer = new Map();
  for (const r of shop.rows) {
    if (!['0', '1'].includes(String(r.orders))) throw Error('Bestellzahl je Kennung prüfen.');
    if (Number(r.orders) === 0) continue;
    const k = id(r.order_id);
    if (!['Online Store', 'POS'].includes(r.sales_channel) || (kanaele.has(k) && kanaele.get(k) !== r.sales_channel)) throw Error('Kanal nicht eindeutig.');
    kanaele.set(k, r.sales_channel);
    if (r.sales_channel === 'Online Store') web.set(k, web.get(k) || Boolean(String(r.order_referrer_source ?? '').trim()));
  }
  for (const r of ga.rows) {
    if ('eventCount' in r && !(typeof r.eventCount === 'string' && /^[1-9][0-9]*$/.test(r.eventCount))
        && !(Number.isSafeInteger(r.eventCount) && r.eventCount > 0))
      throw Error('Ereigniszahl muss positiv und ganzzahlig sein.');
    const plattform = String(r.platform).toLowerCase();
    if (['android', 'ios'].includes(plattform)) continue;
    if (plattform !== 'web') throw Error('GA4-Plattform nicht eindeutig.');
    const k = id(r.transactionId);
    if (!kaeufer.has(k)) kaeufer.set(k, new Set());
    const wert = String(r.sessionSourceMedium ?? '').trim().toLowerCase();
    kaeufer.get(k).add(quelle(wert) === 'nichtGesetzt' ? '' : wert);
  }
  const d = { version: 1, zone, von: shop.von, bis: shop.bis, web: web.size, treffer: 0,
    ohneTreffer: 0, importiert: 0, nichtGesetzt: 0, mehrdeutig: 0, mitQuelle: 0, gaOhneWeb: 0, shopOhneQuelle: 0 };
  for (const [k, ref] of web) {
    if (!ref) d.shopOhneQuelle++;
    const quellen = kaeufer.get(k);
    if (!quellen) { d.ohneTreffer++; continue; }
    d.treffer++;
    d[quellen.size > 1 ? 'mehrdeutig' : quelle([...quellen][0])]++;
  }
  d.gaOhneWeb = kaeufer.size - d.treffer;
  const ergebnis = pruefeMessung(d, jetzt);
  if (!ergebnis) throw Error('Bericht unplausibel oder Zeitraum noch offen.');
  return ergebnis;
}
