/**
 * Offene Forderungen und Zahlungsabgleich (Werkbank w-504) - nur lesendes Geruest.
 *
 * Die Datenquelle ist ein austauschbarer Adapter. Ein Adapter liefert
 *   { quelle, beispiel, stand, forderungen: [...], zahlungen: [...] }
 * Forderung: { id, kunde, rechnung, betrag, faellig: 'YYYY-MM-DD' }
 * Zahlung:   { id, wer, betrag, datum, verwendungszweck }
 * Spaeter kommen Adapter fuer Lexware und Bank dazu (lesend, Zugang ausserhalb des
 * Repositorys). Bis dahin liefert nur der Beispiel-Adapter erfundene Daten - deutlich
 * als Beispiel gekennzeichnet, keine echten Kunden.
 */

const cent = n => Math.round(Number(n) * 100);

export function beispielAdapter(heute = new Date()) {
  const tag = (d) => new Date(heute.getTime() + d * 86400000).toISOString().slice(0, 10);
  return {
    quelle: 'Beispieldaten',
    beispiel: true,
    stand: heute.toISOString(),
    forderungen: [
      { id: 'F1', kunde: 'Beispiel Wohnbau GmbH', rechnung: 'RE-BSP-001', betrag: 1250.5, faellig: tag(-35) },
      { id: 'F2', kunde: 'Muster Verwaltung', rechnung: 'RE-BSP-002', betrag: 480, faellig: tag(-9) },
      { id: 'F3', kunde: 'Max Mustermann', rechnung: 'RE-BSP-003', betrag: 329.9, faellig: tag(-2) },
      { id: 'F4', kunde: 'Erika Beispiel', rechnung: 'RE-BSP-004', betrag: 89, faellig: tag(6) },
      { id: 'F5', kunde: 'Beispiel Wohnbau GmbH', rechnung: 'RE-BSP-005', betrag: 2100, faellig: tag(20) },
    ],
    zahlungen: [
      { id: 'Z1', wer: 'Muster Verwaltung', betrag: 480, datum: tag(-1), verwendungszweck: 'RE-BSP-002' },
      { id: 'Z2', wer: 'Erika Beispiel', betrag: 89, datum: tag(-3), verwendungszweck: 'Rechnung BSP-004' },
      { id: 'Z3', wer: 'Unbekannt Beispiel', betrag: 75.25, datum: tag(-4), verwendungszweck: 'ohne Angabe' },
    ],
  };
}

/** Adapter-Register: spaeter { lexware: ..., bank: ... } ergaenzen. */
export const ADAPTER = { beispiel: beispielAdapter };

export function ladeQuelle(name = 'beispiel', heute = new Date()) {
  const a = ADAPTER[name];
  if (!a) return { fehler: `Unbekannte Datenquelle: ${name}` };
  return a(heute);
}

const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Zahlung passt zur Forderung: gleicher Betrag und Rechnungsnummer (ohne Sonderzeichen) im Zweck. */
export function passt(f, z) {
  if (cent(f.betrag) !== cent(z.betrag)) return false;
  const nummer = norm(f.rechnung).replace(/^RE/, '');
  return nummer.length > 0 && norm(z.verwendungszweck).includes(nummer);
}

export function tageUeberfaellig(faellig, heute = new Date()) {
  const a = Date.parse(`${faellig}T00:00:00Z`);
  const b = Date.parse(`${heute.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export function auswerten(daten, heute = new Date()) {
  if (!daten || daten.fehler) return { fehler: daten?.fehler || 'Keine Daten' };
  const frei = [...daten.zahlungen];
  const offen = [], bezahlt = [];
  for (const f of daten.forderungen) {
    const i = frei.findIndex(z => passt(f, z));
    if (i >= 0) bezahlt.push({ ...f, zahlung: frei.splice(i, 1)[0] });
    else offen.push({ ...f, tage: tageUeberfaellig(f.faellig, heute) });
  }
  offen.sort((x, y) => y.tage - x.tage);
  const summe = l => l.reduce((s, x) => s + cent(x.betrag), 0) / 100;
  const ueberfaellig = offen.filter(f => f.tage > 0);
  return {
    quelle: daten.quelle, beispiel: !!daten.beispiel, stand: daten.stand,
    offen, bezahlt, unzugeordnet: frei, ueberfaellig,
    summen: { offen: summe(offen), ueberfaellig: summe(ueberfaellig), unzugeordnet: summe(frei) },
  };
}
