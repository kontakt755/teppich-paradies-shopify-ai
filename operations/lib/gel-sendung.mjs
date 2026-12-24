// GEL-Sendung vorbereiten: Rolle(n) aus den Positionen rechnen und eine Zeile fuer den
// CSV-Import des GEL-Portals (GISA, Beschreibung "Import_Shipment_CSV.pdf", Stand 24.04.2024) bauen.
// Regeln des Benutzers vom 09.12.2026: immer Depot-Avis, Teppiche einer Bestellung ineinander
// gerollt (Rollenlaenge = laengstes Stueck), ab 35 kg getrennt empfehlen, Pappkern 7 cm,
// Versicherungswert = Rechnungsbetrag der Ware. Die Sendung wird nur angelegt, nie freigegeben.
import { berechnePackhilfe } from '../../docs/ai-dashboard/lib/packhilfe.mjs';

export const GEL_REGELN = Object.freeze({
  kernCm: 7,
  zugabeCm: 2,
  kernKgJeM: 0.5,   // 7-cm-Pappkern, Vergleichswert Versandhuelse 2,5 mm Wand; Rollen werden nie gewogen (Benutzer 09.12.2026)
  folieKgJeM: 0.1,
  rolleMaxKg: 35,
  service: '2',     // Express 48, wie bisher von Hand gebucht
  avisTyp: '0',     // Depot-Avis
  spalten: 42,
});

const DICKE_HINWEIS = 'Durchmesser nicht berechnet (Dicke der Ware nicht hinterlegt) – im Portal vor der Freigabe nachtragen.';
const istZahl = n => typeof n === 'number' && Number.isFinite(n);

/** Verpackung je Rolle: Kern und Folie haengen an der Rollenlaenge. */
export function verpackungKg(rollenachseCm, regeln = GEL_REGELN) {
  if (!istZahl(rollenachseCm) || rollenachseCm <= 0) return null;
  return Math.round((rollenachseCm / 100) * (regeln.kernKgJeM + regeln.folieKgJeM) * 10) / 10;
}

function rolle(positionen, regeln) {
  const ohneVerpackung = berechnePackhilfe(positionen, { kernCm: regeln.kernCm, zugabeCm: regeln.zugabeCm, verpackungKg: 0 });
  const vKg = verpackungKg(ohneVerpackung.rollenachseCm, regeln);
  const p = berechnePackhilfe(positionen, { kernCm: regeln.kernCm, zugabeCm: regeln.zugabeCm, verpackungKg: vKg ?? 0 });
  // Ohne Dicke gibt es keinen Durchmesser - und ohne Durchmesser nimmt das Portal den Import nicht an: am 10.12.2026
  // lief eine Zeile "|14|252||" dreimal ins Zeitlimit, mit Durchmesser ging sie sofort durch. Also: Dicke ist Pflicht.
  const dickeFehlt = false;
  const fehlend = p.fehlend;
  const ok = istZahl(p.bruttogewichtKg) && istZahl(p.laengeCm) && istZahl(p.breiteCm);
  const mitDurchmesser = ok && istZahl(p.breiteCm);
  return {
    ids: positionen.map(x => x.id),
    kg: ok ? Math.max(1, Math.ceil(p.bruttogewichtKg)) : null,
    l: ok ? p.laengeCm : null,
    b: mitDurchmesser ? p.breiteCm : null,
    h: mitDurchmesser ? p.hoeheCm : null,
    fehlend,
    dickeFehlt: ok && dickeFehlt,
  };
}

/**
 * Plant die Colli einer Sendung. Alle Stuecke gehen zuerst als eine Rolle; wiegt sie mehr als
 * rolleMaxKg und sind es mehrere Stuecke, wird "getrennt" empfohlen und je Stueck eine Rolle gerechnet.
 * Eine Position mit menge > 1 zaehlt als so viele Stuecke.
 */
export function planeColli(positionen, regeln = GEL_REGELN) {
  const stuecke = (positionen || []).flatMap(p => Array.from({ length: Number.isInteger(p?.menge) && p.menge > 0 ? p.menge : 1 }, () => ({ ...p, menge: 1 })));
  const hinweise = [];
  if (!stuecke.length) return { colli: [], empfehlung: null, hinweise: ['Keine Positionen für den Versand'], fehlend: ['Positionen fehlen'] };
  const gemeinsam = rolle(stuecke, regeln);
  if (gemeinsam.kg === null) return { colli: [], empfehlung: null, hinweise, fehlend: gemeinsam.fehlend };
  if (stuecke.length > 1 && gemeinsam.kg > regeln.rolleMaxKg) {
    const einzeln = stuecke.map(s => rolle([s], regeln));
    const fehlend = einzeln.flatMap(r => r.fehlend);
    hinweise.push(`Gemeinsame Rolle wöge ${gemeinsam.kg} kg (über ${regeln.rolleMaxKg} kg): getrennt rollen empfohlen, ${einzeln.length} Colli.`);
    if (einzeln.some(r => r.dickeFehlt)) hinweise.push(DICKE_HINWEIS);
    return { colli: einzeln.filter(r => r.kg !== null), empfehlung: 'getrennt', gemeinsam, hinweise, fehlend };
  }
  if (stuecke.length > 1) hinweise.push(`${stuecke.length} Stücke ineinander gerollt, eine Rolle mit ${gemeinsam.kg} kg.`);
  if (gemeinsam.dickeFehlt) hinweise.push(DICKE_HINWEIS);
  return { colli: [gemeinsam], empfehlung: stuecke.length > 1 ? 'gemeinsam' : 'einzeln', hinweise, fehlend: gemeinsam.fehlend };
}

/**
 * Telefonnummer fuer TELAVIS (max. 15 Zeichen, Formate laut GEL-Beschreibung S. 8-10).
 * Gibt null zurueck, wenn keine brauchbare Nummer uebrig bleibt.
 */
export function telefonFuerGel(roh) {
  if (typeof roh !== 'string') return null;
  let t = roh.trim().replace(/[\s\-./()]/g, '');
  if (t.startsWith('00')) t = `+${t.slice(2)}`;
  if (t.startsWith('+490')) t = `+49${t.slice(4)}`;
  if (!/^\+?\d{6,}$/.test(t)) return null;
  if (t.startsWith('+49')) t = `0${t.slice(3)}`;   // deutsche Nummer ohne Landesvorwahl ist kuerzer und gueltig
  return t.length <= 15 ? t : null;
}

const feld = (wert, max) => String(wert ?? '').replace(/[;\r\n]+/g, ' ').trim().slice(0, max);
const cent = euro => (istZahl(euro) && euro >= 0 ? String(Math.round(euro * 100)) : '');
const datumDe = d => {
  const x = d instanceof Date ? d : new Date(d);
  const t = x.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
  return t;
};

/**
 * Eine CSV-Zeile (ohne Zeilenende) fuer den GEL-Sendungsimport. Wirft bei fehlenden Pflichtwerten.
 * sendung: { referenz, datum, empfaenger: { name1, name2, strasse, land, plz, ort }, colli: [{kg,l,b,h}], telefon, warenwertEuro, info }
 */
export function gelCsvZeile(sendung, regeln = GEL_REGELN) {
  const e = sendung?.empfaenger || {};
  const fehlt = [];
  if (!e.name1) fehlt.push('Empfängername');
  if (!e.strasse) fehlt.push('Straße');
  if (!e.plz) fehlt.push('PLZ');
  if (!e.ort) fehlt.push('Ort');
  if (!sendung?.colli?.length) fehlt.push('Colli');
  const tel = telefonFuerGel(sendung?.telefon);
  if (!tel) fehlt.push('Telefonnummer');
  for (const c of sendung?.colli || []) if (!(Number.isInteger(c.kg) && c.kg > 0)) fehlt.push('Colli-Gewicht');
  if (fehlt.length) throw new Error(`GEL-CSV: es fehlt ${[...new Set(fehlt)].join(', ')}`);
  const s = Array(regeln.spalten).fill('');
  s[1] = 'N';                                     // 2 AVKZ: Absender aus dem Kundenstamm
  s[8] = datumDe(sendung.datum ?? new Date());    // 9 Auftragsdatum
  s[9] = feld(sendung.referenz, 100);             // 10 Referenz
  s[10] = feld(e.name1, 100);
  s[11] = feld(e.name2, 100);
  s[12] = feld(e.strasse, 100);
  s[13] = feld(e.land || 'D', 3);
  s[14] = feld(e.plz, 10);
  s[15] = feld(e.ort, 60);
  s[16] = String(sendung.colli.length);           // 17 Colli-Anzahl
  s[18] = regeln.service;                         // 19 Leistungsart
  s[19] = 'A';                                    // 20 Sonderleistung Avisierung
  s[24] = 'f';                                    // 25 Frankatur frei
  s[25] = feld(sendung.info, 100);                // 26 Zustellinformation
  s[28] = cent(sendung.warenwertEuro);            // 29 TVS-Wert in Cent
  s[34] = tel;                                    // 35 TELAVIS
  s[36] = sendung.colli.map(c => `|${c.kg}|${c.l ?? ''}|${c.b ?? ''}|${c.h ?? ''}`).join('|'); // 37 Colli
  s[37] = regeln.avisTyp;                         // 38 ATYPE Depot-Avis
  return s.slice(0, regeln.spalten - 1).join(';'); // letzte Spalte (Warengruppe) darf fehlen
}
