/**
 * Pruefung der Auftragsbestaetigung und des Lieferscheins auf dem Kettler-Weg (Benutzer 09./10.12.2026, Issue #2927).
 *
 * Seit 09.12.2026 steht in der Bestellmail je Position eine eigene Zeile "Bestellmass: ..." (Zuschnitt) und darunter die
 * Etikett-Referenz "#1292-1 Info Kettler 200x300" (Fertigmass fuer unseren Kettler). Gefahr: der Lieferant uebernimmt
 * das Kettelmass als Schnittmass. Diese Pruefung vergleicht die Masse, die im PDF von AB und Lieferschein stehen, mit dem
 * Bestellmass, das beim Vermerk "bestellt" gespeichert wurde - nie mit spaeter neu gerechneten Daten.
 *
 * Grundsaetze (3 Pruefrunden mit Codex und Gemini):
 * - Das Kettelmass hinter "Info Kettler" ist Kennzeichnung, kein Befund: es wird vor dem Lesen aus dem Text entfernt.
 * - Nur Seitenmasse zaehlen (Breite x Laenge, Durchmesser), nie eine Flaeche allein.
 * - Ergebnis je Position: passt | kettelmass (Kettelmass statt Bestellmass) | abweichung | ungeprueft. Nur "passt" ist gruen;
 *   was nicht eindeutig zuzuordnen ist, bleibt "ungeprueft".
 * Gespeichert werden nur Zahlen (Masse in cm, Referenz), nie Belegtext. Reine Funktionen, keine Lieferantennamen.
 */

export const BEFUNDE = Object.freeze(['kettelmass', 'abweichung', 'passt', 'ungeprueft']);
/** So viel duerfen zwei Seitenmasse auseinanderliegen und gelten doch als gleich (Rundung im Beleg). */
export const TOLERANZ_CM = 1;
const MIN_CM = 20;
const MAX_CM = 3000;
const MASSE_MAX = 40;

// "2,03" und "2.03" sind Dezimalzahlen; ein Punkt vor genau drei Ziffern ohne Komma ist ein Tausenderpunkt ("1.234").
// Mit Metereinheit ist auch "2.000" eine Dezimalzahl (2 m), nie 2000 m.
const zahl = (t, meter = false) => {
  const s = String(t);
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  return !meter && /^\d+\.\d{3}$/.test(s) ? Number(s.replace('.', '')) : Number(s);
};
const cm1 = n => Math.round(n * 10) / 10;

/** Referenzen im Text ("#1292-1", auch "1292-1" hinter Referenz/Kommission) - nur fuer die Zuordnung je Zeile. */
const REF_RE = /(?:#\s?|(?:referenz|kommission|komm\.)[^\d\n]{0,12})(\d{4,6})-(\d{1,3})(?!\d)/i;

// Breite x Laenge mit optionaler Einheit: "203 x 303 cm", "2,03 x 3,03 m", "203x303", "4,00 × 4,22 m".
const PAAR_RE = /(?<![\d,.])(\d{1,4}(?:[.,]\d{1,3})?)\s*(cm|m)?\s*[x×*]\s*(\d{1,4}(?:[.,]\d{1,3})?)\s*(cm|mm|m(?![a-zäöü²2]))?/gi;
const RUND_RE = /(?:Ø|ø|durchm(?:esser|\.)?)\s*:?\s*(\d{1,4}(?:[.,]\d{1,3})?)\s*(cm|m(?![a-zäöü²2]))?/gi;

/** Wert in cm; Meter nur mit ausdruecklichem "m", Zahlen ohne Einheit nur als ganze Zentimeter. null = kein Mass. */
function inCm(wert, einheit, roh) {
  const e = String(einheit || '').toLowerCase();
  if (e === 'mm') return null;
  let v;
  if (e === 'm') v = wert * 100;
  else if (e === 'cm') v = wert;
  else if (/^\d+$/.test(roh)) v = wert;
  else return null;
  return v >= MIN_CM && v <= MAX_CM ? cm1(v) : null;
}

/**
 * Seitenmasse aus dem PDF-Text eines Belegs. Die Etikett-Referenz ("Info Kettler 200x300") wird vorher entfernt.
 * @returns {Array<{b:number, l:number, ref?:string}>}  cm; ref = "#1292-1", wenn in derselben Zeile genannt
 */
export function masseAusText(text) {
  const aus = [];
  for (const zeileRoh of String(text ?? '').slice(0, 200000).split(/\r?\n/)) {
    const zeile = zeileRoh.replace(/info\s*kettler[\s:]*(?:Ø\s*)?\d[\d.,]*(?:\s*[x×*]\s*\d[\d.,]*)?(?:\s*(?:cm|rund|oval))*/gi, ' ');
    const r = zeile.match(REF_RE);
    const ref = r ? `#${r[1]}-${Number(r[2])}` : null;
    for (const m of zeile.matchAll(PAAR_RE)) {
      // Einheit gilt fuer beide Zahlen, wenn sie nur hinten steht ("2,03 x 3,03 m").
      const e2 = m[4] || m[2];
      const e1 = m[2] || m[4];
      const istM = e => String(e || '').toLowerCase() === 'm';
      const b = inCm(zahl(m[1], istM(e1)), e1, m[1]);
      const l = inCm(zahl(m[3], istM(e2)), e2, m[3]);
      if (b && l) aus.push({ b, l, ...(ref ? { ref } : {}) });
    }
    for (const m of zeile.matchAll(RUND_RE)) {
      const d = inCm(zahl(m[1], String(m[2] || '').toLowerCase() === 'm'), m[2], m[1]);
      if (d) aus.push({ b: d, l: d, ...(ref ? { ref } : {}) });
    }
    if (aus.length >= MASSE_MAX) break;
  }
  const gesehen = new Set();
  return aus.filter(x => { const k = `${x.b}|${x.l}|${x.ref || ''}`; if (gesehen.has(k)) return false; gesehen.add(k); return true; }).slice(0, MASSE_MAX);
}

/** Nur die feste Form ablegen: Zahlen und Referenz, nichts sonst. */
export function saubereMasse(liste) {
  if (!Array.isArray(liste)) return [];
  return liste.map(x => ({ b: Number(x?.b), l: Number(x?.l), ref: typeof x?.ref === 'string' && /^#\d{4,6}-\d{1,3}$/.test(x.ref) ? x.ref : null }))
    .filter(x => x.b >= MIN_CM && x.b <= MAX_CM && x.l >= MIN_CM && x.l <= MAX_CM)
    .map(x => (x.ref ? x : { b: x.b, l: x.l })).slice(0, MASSE_MAX);
}

const MASS_RE = /^(Ø)?\s*(\d+(?:[.,]\d+)?)(?:\s*×\s*(\d+(?:[.,]\d+)?))?\s*cm$/u;
function seiten(text) {
  const m = String(text ?? '').trim().match(MASS_RE);
  if (!m) return null;
  const a = zahl(m[2]);
  return m[1] ? { b: a, l: a, rund: true } : m[3] ? { b: a, l: zahl(m[3]) } : null;
}

/**
 * Was beim Vermerk "bestellt" auf dem Kettler-Weg gespeichert wird - aus dem Zuschnitt, mit dem die Bestellmail
 * geschrieben wurde (zuschnittFuer in lieferanten.mjs).
 * @param {object} z         kettelZuschnitt/volleBreiteZuschnitt
 * @param {{referenz?:string|null, stueck?:number}} [o]
 */
export function bestellmassAusZuschnitt(z, { referenz = null, stueck = 1 } = {}) {
  if (!z || z.fehler) return null;
  const kettel = seiten(z.fertig);
  if (!kettel) return null;
  const bestellt = z.volleBreite ? { b: Number(z.rolleCm), l: Number(z.laengeCm) } : { b: Number(z.breiteCm), l: Number(z.laengeCm) };
  if (!(bestellt.b > 0 && bestellt.l > 0)) return null;
  return {
    v: 1,
    referenz: typeof referenz === 'string' ? referenz.slice(0, 60) : null,
    stueck: Math.max(1, Math.round(Number(stueck) || 1)),
    bestellt: { b: cm1(bestellt.b), l: cm1(bestellt.l) },
    kettel: { b: cm1(kettel.b), l: cm1(kettel.l) },
    ...(z.volleBreite ? { volleBreite: true, lfm: Number(z.lfm) || null } : {}),
    text: String(z.zuschnitt || '').slice(0, 80),
  };
}

/** Gespeichertes Bestellmass pruefen (Schreibweg auftragsstatus.mjs): nur Zahlen, sonst null. */
export function sauberesBestellmass(x) {
  if (!x || typeof x !== 'object') return null;
  const paar = p => (p && Number(p.b) > 0 && Number(p.l) > 0 ? { b: cm1(Number(p.b)), l: cm1(Number(p.l)) } : null);
  const bestellt = paar(x.bestellt);
  const kettel = paar(x.kettel);
  if (!bestellt || !kettel) return null;
  return {
    v: 1,
    referenz: typeof x.referenz === 'string' ? x.referenz.slice(0, 60) : null,
    stueck: Math.max(1, Math.round(Number(x.stueck) || 1)),
    bestellt, kettel,
    ...(x.volleBreite === true ? { volleBreite: true, lfm: Number(x.lfm) || null } : {}),
    text: typeof x.text === 'string' ? x.text.slice(0, 80) : '',
    ...(x.einzige === true ? { einzige: true } : {}),
    // Gemeinsamer Zuschnitt (14.12.2026): ein Stueck fuer mehrere Positionen; Fertigmasse der Mitglieder sind kein Fehler.
    ...(x.gemeinsam === true ? {
      gemeinsam: true,
      gruppenRefs: Array.isArray(x.gruppenRefs) ? x.gruppenRefs.map(r => String(r).slice(0, 30)).slice(0, 30) : [],
      gruppeIds: Array.isArray(x.gruppeIds) ? x.gruppeIds.map(r => String(r).slice(0, 40)).slice(0, 30) : [],
      lage: typeof x.lage === 'string' ? x.lage.slice(0, 500000) : null,
      mitglieder: (Array.isArray(x.mitglieder) ? x.mitglieder : []).map(paar).filter(Boolean).slice(0, 30),
    } : {}),
  };
}

/**
 * Bestellmass, das die Bestellmail dem Dialog mitgegeben hat (Mail.bestellmasse je Position, inkl. gemeinsamem Zuschnitt):
 * gilt nur beim Klick im Bestellmail-Dialog (ueberQuelle "bestellnachricht"), nur als bereinigte Zahlen. Sonst null.
 */
export function bestellmassAusMail(payload, ueberQuelle) {
  return ueberQuelle === 'bestellnachricht' ? sauberesBestellmass(payload?.bestellmass) : null;
}

/**
 * Stimmt das vom Browser mitgeschickte Bestellmass (bereinigt) mit der Server-Rechnung ueberein? (Issue #3050 Punkt 3)
 * Verglichen wird, was die Pruefung von AB und Lieferschein auswertet: Bestell- und Kettelmass, volle Breite, Gruppe und
 * deren Mitglieder. Referenz, Lage und Text sind reine Anzeige. Ein Mass, das davon abweicht, wird nie gespeichert.
 */
export function bestellmassPasstZurRechnung(vomBrowser, vomServer) {
  if (!vomBrowser || !vomServer) return false;
  const gleichPaar = (a, b) => Boolean(a && b) && Math.abs(a.b - b.b) < 0.05 && Math.abs(a.l - b.l) < 0.05;
  const ids = x => [...(x.gruppeIds ?? [])].map(String).sort().join('|');
  return gleichPaar(vomBrowser.bestellt, vomServer.bestellt) && gleichPaar(vomBrowser.kettel, vomServer.kettel)
    && (vomBrowser.volleBreite === true) === (vomServer.volleBreite === true)
    && (vomBrowser.gemeinsam === true) === (vomServer.gemeinsam === true)
    && ids(vomBrowser) === ids(vomServer)
    && vomBrowser.stueck === vomServer.stueck;
}

const gleich = (a, b) => {
  const s = p => [p.b, p.l].sort((x, y) => x - y);
  const [a1, a2] = s(a); const [b1, b2] = s(b);
  return Math.abs(a1 - b1) <= TOLERANZ_CM && Math.abs(a2 - b2) <= TOLERANZ_CM;
};
const fmt = p => `${String(p.b).replace('.', ',')} × ${String(p.l).replace('.', ',')} cm`;

/**
 * Befund eines Belegs fuer eine Position.
 * @param {object} bm      gespeichertes Bestellmass (sauberesBestellmass)
 * @param {Array} masse    Masse aus dem Beleg (saubereMasse)
 */
export function befundBeleg(bm, masse) {
  if (!bm || !Array.isArray(masse) || !masse.length) return { ergebnis: 'ungeprueft', grund: 'keine Maße im Beleg gelesen' };
  const eigeneRef = String(bm.referenz || '').split(' ')[0];
  const eigeneRefs = new Set([eigeneRef, ...(bm.gemeinsam ? bm.gruppenRefs ?? [] : [])].filter(Boolean));
  const eigene = eigeneRefs.size ? masse.filter(m => m.ref && eigeneRefs.has(m.ref)) : [];
  // Masse mit fremder Referenz (andere Position oder andere Bestellung) zaehlen nie fuer diese Position.
  const ohneRef = masse.filter(m => !m.ref);
  // Gemeinsamer Zuschnitt: das Gesamtmass steht oft ohne Referenz neben Massen mit Referenz der Mitglieder.
  const kandidaten = bm.gemeinsam === true ? [...eigene, ...ohneRef] : eigene.length ? eigene : ohneRef;
  const eindeutig = eigene.length > 0 || bm.einzige === true;
  const hatBestellt = kandidaten.some(m => gleich(m, bm.bestellt));
  // Gemeinsamer Zuschnitt: nennt der Beleg das Bestellmass, sind die Fertigmasse der Mitglieder nur Zusatzinfo.
  const mitgliedMass = m => bm.gemeinsam === true && (bm.mitglieder ?? []).some(x => gleich(m, x));
  const hatKettel = !(bm.gemeinsam === true && hatBestellt) && kandidaten.some(m => (bm.gemeinsam === true ? mitgliedMass(m) : gleich(m, bm.kettel)));
  // Widerspruch (Codex-Review #2935): ein passendes Mass darf die Kettelmass-Warnung nie ueberdecken.
  if (hatBestellt && hatKettel) {
    return { ergebnis: 'abweichung', grund: `Beleg nennt Bestellmaß ${fmt(bm.bestellt)} und Kettelmaß ${fmt(bm.kettel)} – bitte prüfen` };
  }
  if (hatKettel) return { ergebnis: 'kettelmass', grund: `Beleg nennt ${fmt(bm.kettel)} = Kettelmaß, bestellt war ${fmt(bm.bestellt)}` };
  // "passt" nur bei eindeutiger Zuordnung und ohne weiteres Mass fuer diese Position (Codex-Review #2935, Runde 2).
  const andere = kandidaten.filter(m => !gleich(m, bm.bestellt) && !mitgliedMass(m));
  if (hatBestellt && eindeutig && andere.length) {
    return { ergebnis: 'abweichung', grund: `Beleg nennt neben dem Bestellmaß ${fmt(bm.bestellt)} auch ${andere.slice(0, 3).map(fmt).join(', ')} – bitte prüfen` };
  }
  if (hatBestellt && eindeutig) return { ergebnis: 'passt', grund: `Bestellmaß ${fmt(bm.bestellt)} bestätigt` };
  if (hatBestellt) return { ergebnis: 'ungeprueft', grund: `Bestellmaß ${fmt(bm.bestellt)} im Beleg, Zuordnung zur Position nicht eindeutig` };
  if (eindeutig && kandidaten.length) {
    return { ergebnis: 'abweichung', grund: `Beleg nennt ${kandidaten.slice(0, 3).map(fmt).join(', ')}, bestellt war ${fmt(bm.bestellt)}` };
  }
  return { ergebnis: 'ungeprueft', grund: 'Maß im Beleg nicht eindeutig dieser Position zuzuordnen' };
}

const RANG = { kettelmass: 0, abweichung: 1, passt: 2, ungeprueft: 3 };
const BELEG_WORT = { ab: 'AB', versand: 'Lieferschein' };

/**
 * Befund einer Position aus ihrem Auftragsfluss-Eintrag: gespeichertes Bestellmass gegen die Masse, die der Belegdienst
 * aus AB und Lieferschein an die Belegvermerke gehaengt hat. null, wenn es nichts zu pruefen gibt (nicht ueber den
 * Kettler bestellt oder Bestellung vor dem 10.12.2026 ohne gespeichertes Bestellmass).
 * @returns {null|{ergebnis:string, text:string, kurz:string, belege:Array<{art:string, belegId:string, ergebnis:string, grund:string}>}}
 */
export function kettelmassBefund(eintrag) {
  const bm = sauberesBestellmass(eintrag?.bestellmass);
  if (!bm || eintrag?.ueber !== 'kettler') return null;
  const belege = ['ab', 'versand'].map(art => {
    const v = eintrag.belegvermerke?.[art];
    if (!v || v.gesperrt) return null;
    return { art, belegId: v.belegId, ...befundBeleg(bm, saubereMasse(v.masse)) };
  }).filter(Boolean);
  if (!belege.length) return { ergebnis: 'ungeprueft', text: 'Maßprüfung: noch kein Beleg', kurz: 'Maß ungeprüft', belege };
  const schlimmster = [...belege].sort((a, b) => RANG[a.ergebnis] - RANG[b.ergebnis])[0];
  const wo = BELEG_WORT[schlimmster.art] || 'Beleg';
  const text = schlimmster.ergebnis === 'kettelmass' ? `Achtung ${wo}: Lieferant hat das Kettelmaß statt des Bestellmaßes übernommen – ${schlimmster.grund}`
    : schlimmster.ergebnis === 'abweichung' ? `Achtung ${wo}: Maß weicht vom Bestellmaß ab – ${schlimmster.grund}`
      : schlimmster.ergebnis === 'passt' ? `Maß laut ${wo} passt: ${schlimmster.grund}`
        : `Maßprüfung ${wo}: ${schlimmster.grund}`;
  const kurz = { kettelmass: 'Kettelmaß statt Bestellmaß!', abweichung: 'Maß weicht ab!', passt: 'Maß passt', ungeprueft: 'Maß ungeprüft' }[schlimmster.ergebnis];
  return { ergebnis: schlimmster.ergebnis, text, kurz, belege };
}
