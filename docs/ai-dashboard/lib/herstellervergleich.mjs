/**
 * Herstellervergleich im Lexikon: "dasselbe Produkt gibt es beim Hersteller als …".
 *
 * Inhaber 08.12.2026: nur eindeutige Zuordnungen zeigen, jeder technische Wert muss zu 100 %
 * passen (Florhoehe 11 mm gegen 12,5 mm ist NICHT dasselbe Produkt). Die Schreibweise des
 * Materials darf abweichen ("recycelt PES", "RPES", "PES" = Polyester), Farben muessen nicht
 * zugeordnet sein. Unklares faellt weg, statt geraten zu werden.
 *
 * Die Herstellerseite kommt aus der privaten Recherche (`hersteller/vergleiche.json`, je
 * Produkt genau ein Herstellerprodukt mit Kennwerten aus dessen Datenblatt). Unsere Seite
 * sind die Lexikon-Eigenschaften des Shop-Produkts. Gilt in Browser und Server.
 */

/** Felder, die verglichen werden, mit Anzeige-Namen. Reihenfolge = Reihenfolge der Anzeige. */
export const KENNWERTE = Object.freeze([
  ['florhoehe', 'Florhöhe', 'mm'],
  ['gesamtstaerke', 'Gesamthöhe', 'mm'],
  ['nutzschicht', 'Nutzschicht', 'mm'],
  ['polgewicht', 'Poleinsatzgewicht', 'g'],
  ['gesamtgewicht', 'Gesamtgewicht', 'g'],
  ['material', 'Material', 'material'],
  ['ruecken', 'Rücken', 'ruecken'],
  ['breiten', 'Breiten', 'breiten'],
  ['format', 'Format', 'format'],
]);

/** Mindestens so viele Kennwerte muessen auf beiden Seiten stehen und gleich sein. */
export const MINDEST_GEPRUEFT = 2;

const text = (v) => (v === null || v === undefined ? '' : String(v)).replace(/ /g, ' ').trim();

/** "1.250" / "1,25" / "6.5" -> Zahl. Punkt mit genau drei Ziffern danach ist ein Tausenderpunkt. */
function zahl(s) {
  let t = s.replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const runden = (n) => Math.round(n * 1000) / 1000;

/**
 * Laenge in mm oder Flaechengewicht in g/m². Bereiche ("6-7 mm") bleiben als Bereich,
 * Toleranzen ("6,5 mm ± 10 %") zaehlen mit dem Nennwert. Unlesbar -> null.
 */
export function messwert(wert, art) {
  const t = text(wert).toLowerCase().replace(/^(ca\.?|c\.|circa|etwa|approx\.?|±)\s*/, '').replace(/\s*[±+]\s*[-\d.,]+\s*(%|mm|g)?.*$/, '');
  const m = t.match(/^([\d.,]+)(?:\s*[-–]\s*([\d.,]+))?\s*([a-zµ²/0-9.]*)/);
  if (!m) return null;
  const a = zahl(m[1]); const b = m[2] ? zahl(m[2]) : null;
  if (a === null || (m[2] && b === null)) return null;
  const einheit = m[3].replace(/\.$/, '');
  let faktor;
  if (art === 'mm') faktor = { mm: 1, '': 1, cm: 10, m: 1000 }[einheit];
  else faktor = { 'g/m²': 1, 'g/m2': 1, 'g/qm': 1, g: 1, 'gr/m²': 1, 'gr/m2': 1, gr: 1, 'kg/m²': 1000, 'kg/m2': 1000, kg: 1000 }[einheit];
  if (!faktor) return null;
  return b === null ? `${runden(a * faktor)}` : `${runden(a * faktor)}-${runden(b * faktor)}`;
}

// Stoffe mit allen Schreibweisen, die in Shop- und Herstellerdaten vorkommen. Reihenfolge zaehlt:
// "Polyurethan" vor "PU", "Polypropylen" vor "PP" usw.
const STOFFE = [
  ['polyamid', /\b(polyamide?|nylon|econyl|pa)\s*(6[.,]?6|66|6)?\b/],
  ['polyester', /\b(r?polyester|r?pes|r?pet|polyethylenterephthalat)\b/],
  ['polypropylen', /\b(polypropylen|polypropylene|olefin|pp)\b/],
  ['polyethylen', /\b(polyethylen|polyethylene|pe)\b/],
  ['polyurethan', /\b(polyurethan|polyurethane|pur|pu)\b/],
  ['ziegenhaar', /(ziegenhaar|kaschmir|cashmere)/],
  ['wolle', /(schurwolle|wolle|wool)/],
  ['sisal', /sisal/],
  ['kokos', /(kokos|\bcoir|\bcoco)/],
  ['viskose', /\b(viskose|viscose)\b/],
  ['baumwolle', /\b(baumwolle|cotton)\b/],
  ['jute', /\bjute\b/],
  ['linoleum', /\blinoleum\b/],
  ['kautschuk', /\b(kautschuk|rubber|gummi)\b/],
  ['pvc', /\b(pvc|polyvinylchlorid|vinyl)\b/],
];

/**
 * Material als Liste von Bestandteilen ({ stoff, art, anteil }). Schreibweise egal:
 * "recycelt PES", "RPES", "PES", "100 % Polyester" sind alle Polyester. Zusaetze wie "Heatset",
 * "Friese", "Shaggy" sind Machart, kein Material, und fallen weg. Ohne erkannten Stoff -> null.
 */
export function material(wert) {
  // "PA 6,6" vor dem Zerlegen schuetzen: das Komma gehoert zur Typbezeichnung.
  const t = text(wert).toLowerCase().replace(/\b(pa|polyamid)\s*6\s*[.,]\s*6\b/g, '$1 66')
    // "PVC-frei" nennt ein fehlendes Material, kein vorhandenes.
    .replace(/pvc[\s-]*(frei|free)/g, '');
  if (!t) return null;
  // "60% PA6 - 40% PP": Bindestrich mit Leerzeichen trennt Bestandteile, "PA6-6" nicht.
  const teile = t.split(/\s+[-–]\s+|\s*(?:,|;|\/|\+|&|\bund\b|\band\b)\s*/).filter(Boolean);
  const bestand = [];
  for (const teil of teile) {
    for (const [stoff, muster] of STOFFE) {
      const m = teil.match(muster);
      if (!m) continue;
      const pa = stoff === 'polyamid' && m[2] ? (/6[.,]?6|66/.test(m[2]) ? '6.6' : '6') : '';
      const prozent = teil.match(/(\d+(?:[.,]\d+)?)\s*%/);
      bestand.push({ stoff, art: pa, anteil: prozent ? zahl(prozent[1]) : null });
      break;
    }
  }
  if (!bestand.length) return null;
  // Gleicher Stoff doppelt ("PES Flor, PES Ruecken"): einmal zaehlen.
  const einmal = new Map();
  for (const b of bestand) if (!einmal.has(b.stoff)) einmal.set(b.stoff, b);
  return [...einmal.values()].sort((x, y) => x.stoff.localeCompare(y.stoff));
}

function materialGleich(a, b) {
  if (a.length !== b.length) return false;
  const mitAnteil = a.every(x => x.anteil !== null) && b.every(x => x.anteil !== null);
  return a.every((x, i) => {
    const y = b[i];
    if (x.stoff !== y.stoff) return false;
    // PA ohne Typ passt zu PA6 und PA6.6, PA6 aber nicht zu PA6.6.
    if (x.art && y.art && x.art !== y.art) return false;
    return !mitAnteil || x.anteil === y.anteil;
  });
}

// Rueckenarten in Familien. Gleiche Familie = gleich; Unbekanntes wird woertlich verglichen.
const RUECKEN = [
  ['ohne', /(offene struktur|open structure|ohne r(ü|ue)cken|without backing)/],
  ['jute', /jute/],
  ['schaum', /(schaum|foam|kompakt)/],
  ['vlies', /(vlies|filz|felt|fleece)/],
  ['bitumen', /bitumen/],
  ['schwerbeschichtung', /(schwerbeschicht|heavy\s*back)/],
  ['latex', /latex/],
  ['gel', /\bgel\b/],
  ['vinyl', /(vinyl|pvc)/],
  ['textil', /(textil(?!vlies)|action\s*-?\s*back|actionbac|polypropylen-gewebe|woven)/],
];

const RUECKEN_FAMILIEN = new Set(RUECKEN.map(([familie]) => familie));
const ohneLeseWerte = ({ a, b, ...rest }) => rest;

export function ruecken(wert) {
  // "Bitumenfrei" ist eine Eigenschaft, kein Bitumenruecken.
  const t = text(wert).toLowerCase().replace(/[™®]/g, '').replace(/(pvc[\s-]*(&|und|and)?\s*)?bitumen[\s-]*(frei|free)/g, '').trim();
  // "Schwerbeschichtung (Bitumen)" ist ein Bitumenruecken; sonst sind Klammern nur Erlaeuterung.
  if (/bitumen/.test(t) && !/[\/;+]|\bund\b/.test(t)) return 'bitumen';
  const ohneKlammern = t.replace(/\([^)]*\)/g, '').trim();
  if (!t) return null;
  // Je Breite ein anderer Ruecken ("Textilruecken (500 cm) / Vliesruecken (400 cm)") ist kein
  // einzelner Wert: nicht vergleichbar.
  const familien = new Set(ohneKlammern.split(/\s*(?:\/|;|\+|\bund\b)\s*/).filter(Boolean).map((teil) => {
    for (const [familie, muster] of RUECKEN) if (muster.test(teil)) return familie;
    return teil.replace(/\([^)]*\)/g, '').replace(/[^a-z0-9äöüß]+/g, ' ').trim();
  }).filter(Boolean));
  return familien.size === 1 ? [...familien][0] : null;
}

/** Rueckenart gleich? Gleiche Familie, oder der Markenname des einen steht als ganze Woerter im anderen ("Beyond ECO" / "EG - Beyond ECO"). */
function rueckenGleich(a, b) {
  if (a === b) return true;
  const ganz = (x, y) => (` ${y} `).includes(` ${x} `);
  return a.includes(' ') || b.includes(' ') ? ganz(a, b) || ganz(b, a) : false;
}

/** Breiten als Menge in cm ("400 cm", "4 m", "4.0", 400). */
export function breiten(wert) {
  const liste = Array.isArray(wert) ? wert : text(wert).split(/\s*(?:,|;|\/|\bund\b)\s*/);
  const out = new Set();
  for (const w of liste) {
    // Zusatz in Klammern ("127 cm (backed)") ist kein Teil der Breite.
    const t = text(w).toLowerCase().replace(/\([^)]*\)/g, '').trim();
    if (!t) continue;
    const m = t.match(/^([\d.,]+)\s*(cm|m|mm)?$/);
    if (!m) return null;
    const n = zahl(m[1]);
    if (n === null) return null;
    const einheit = m[2] || (n <= 10 ? 'm' : 'cm');
    out.add(runden(n * { cm: 1, m: 100, mm: 0.1 }[einheit]));
  }
  return out.size ? out : null;
}

/**
 * Format "152,4 × 22,86 cm" -> Kantenlaengen in mm, sortiert. Hersteller schreiben bei Parkett oft
 * Dicke x Breite x Laenge ("10 x 70 x 470 mm"): dann zaehlen die beiden groessten Masse, die Dicke
 * steht als Gesamthoehe ohnehin daneben.
 */
export function format(wert) {
  // Erstes Mass zaehlt; Zusaetze wie "ohne Rand (mit Bitumen-Beschichtung)" sind keine Masse.
  const t = text(Array.isArray(wert) ? wert[0] : wert).toLowerCase().replace(/^(ca\.?|c\.|circa)\s*/, '').replace(/\s+(ohne|mit|inkl|zzgl)\b.*$|\s*\(.*$/, '');
  const m = t.match(/^([\d.,]+)\s*(cm|mm|m)?\s*[x×*]\s*([\d.,]+)\s*(cm|mm|m)?(?:\s*[x×*]\s*([\d.,]+)\s*(cm|mm|m)?)?$/);
  if (!m) return null;
  const einheit = m[6] || m[4] || m[2] || 'cm';
  const f = { mm: 1, cm: 10, m: 1000 }[einheit];
  const masse = [m[1], m[3], m[5]].filter(Boolean).map(zahl);
  if (masse.some(n => n === null)) return null;
  return masse.map(n => runden(n * f)).sort((x, y) => x - y).slice(-2).join('x');
}

/** Ein Feld auf beiden Seiten lesen. Ergebnis: Vergleichswert oder null (unlesbar). */
function lesen(feld, art, wert) {
  if (art === 'mm' || art === 'g') return messwert(wert, art);
  if (art === 'material') return material(wert);
  if (art === 'ruecken') return ruecken(wert);
  if (art === 'breiten') return breiten(wert);
  if (art === 'format') return format(wert);
  return null;
}

function gleich(art, a, b) {
  if (art === 'material') return materialGleich(a, b);
  // Wir muessen nicht jede Breite des Herstellers fuehren, aber jede unsere muss es dort geben.
  if (art === 'breiten') return [...a].every(x => b.has(x));
  if (art === 'ruecken') return rueckenGleich(a, b);
  return a === b;
}

const anzeige = (v) => (Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : text(v));

const vorhanden = (v) => (Array.isArray(v) ? v.some(x => text(x)) : Boolean(text(v)));

/** Unsere Kennwerte aus dem Lexikon-Produkt (Eigenschaften und Rollenbreiten der Varianten). */
export function unsereKennwerte(produkt) {
  const e = produkt?.eigenschaften || {};
  const rollen = [...new Set((produkt?.varianten || []).map(v => v?.rollenbreiteM).filter(n => Number(n) > 0).map(n => `${runden(Number(n) * 100)} cm`))];
  const breite = rollen.length ? rollen : (text(e.rollenbreite) ? [text(e.rollenbreite)] : []);
  return {
    florhoehe: e.florhoehe,
    gesamtstaerke: e.gesamtstaerke,
    nutzschicht: e.nutzschicht,
    polgewicht: e.poleneinsatzgewicht,
    material: text(e.fasermaterial) || text(e.material),
    ruecken: e.ruecken,
    breiten: breite,
    // Paketware: ein Format. Rollenware traegt keines.
    format: e.format,
  };
}

/**
 * Alle Kennwerte vergleichen, die auf beiden Seiten stehen. Steht ein Wert auf beiden Seiten,
 * ist aber auf einer nicht lesbar, zaehlt das als Abweichung: was sich nicht pruefen laesst,
 * ist nicht belegt.
 */
export function kennwerteVergleich(unsere = {}, hersteller = {}) {
  const geprueft = []; const abweichungen = [];
  for (const [feld, label, art] of KENNWERTE) {
    if (!vorhanden(unsere[feld]) || !vorhanden(hersteller[feld])) continue;
    const a = lesen(feld, art, unsere[feld]); const b = lesen(feld, art, hersteller[feld]);
    const zeile = { feld, label, unser: anzeige(unsere[feld]), hersteller: anzeige(hersteller[feld]) };
    if (a === null || b === null || !gleich(art, a, b)) abweichungen.push({ ...zeile, a, b });
    else geprueft.push(zeile);
  }
  // Hersteller nennen ihren Ruecken oft beim Markennamen ("Twin back", "Ecoluxe back", "FusionBac").
  // Stimmen alle anderen Kennwerte (mindestens zwei) und weicht nur der Ruecken ab, weil eine Seite
  // so einen Eigennamen traegt, ist es derselbe Ruecken (Inhaber 08.12.2026). Zwei bekannte, aber
  // verschiedene Rueckenarten (Vinyl gegen offene Struktur) bleiben eine Abweichung.
  const nurName = abweichungen.length === 1 && abweichungen[0].feld === 'ruecken' && geprueft.length >= MINDEST_GEPRUEFT
    && abweichungen[0].a !== null && abweichungen[0].b !== null
    && (!RUECKEN_FAMILIEN.has(abweichungen[0].a) || !RUECKEN_FAMILIEN.has(abweichungen[0].b));
  if (nurName) geprueft.push({ ...ohneLeseWerte(abweichungen.pop()), herstellerbezeichnung: true });
  return { passt: !abweichungen.length && geprueft.length >= MINDEST_GEPRUEFT, geprueft, abweichungen: abweichungen.map(ohneLeseWerte) };
}

/** Nur echte Web-Adressen; alles andere wird kein Link. */
export function sichereUrl(u) {
  const t = text(u);
  if (!/^https?:\/\//i.test(t)) return '';
  try { return new URL(t).href; } catch { return ''; }
}

/**
 * Ist die Zuordnung eindeutig? Genau ein Hersteller und genau ein Herstellerprodukt, keine
 * Sammelzeile ("gemischt: …", "Basalt = …; Forte = …"), keine Eigenmarke ohne Fertiger.
 */
export function eindeutig(eintrag) {
  if (!eintrag || eintrag.ergebnis === 'offen') return false;
  const h = text(eintrag.hersteller); const p = text(eintrag.herstellerprodukt);
  if (!h || !p) return false;
  if (/gemischt|eigenmarke|rest offen|wahrscheinlich|unbekannt|\?/i.test(`${h} ${p}`)) return false;
  if (/[|;]|\s=\s/.test(`${h} ${p}`)) return false;
  return true;
}

/**
 * Vergleich fuer die Anzeige oder null. Null heisst: nicht eindeutig, kein Beleg-Link oder
 * ein Kennwert passt nicht - dann zeigt das Lexikon nichts statt etwas Ungenaues.
 */
export function herstellerVergleich(produkt, eintrag) {
  if (!eindeutig(eintrag)) return null;
  const herstellerUrl = sichereUrl(eintrag.herstellerUrl);
  const datenblattUrl = sichereUrl(eintrag.datenblattUrl);
  if (!herstellerUrl && !datenblattUrl) return null;
  const v = kennwerteVergleich(unsereKennwerte(produkt), eintrag.kennwerte || {});
  if (!v.passt) return null;
  return {
    hersteller: text(eintrag.hersteller),
    herstellerprodukt: text(eintrag.herstellerprodukt),
    herstellerUrl,
    datenblattUrl,
    quelle: text(eintrag.quelle),
    geprueft: v.geprueft,
  };
}

/** Beschriftung eines Datenblatt-Links nach dem, was wirklich dahinter liegt. */
export function datenblattLabel(url) {
  try { return /\.pdf$/i.test(new URL(url).pathname) ? 'Datenblatt des Herstellers (PDF)' : 'Datenblatt des Herstellers'; } catch { return 'Datenblatt des Herstellers'; }
}
