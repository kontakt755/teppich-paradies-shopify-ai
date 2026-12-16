/**
 * Fahrten, Standzeiten, Kilometer und Fahrzeit aus GPS-Punkten (w-143, Issue #1451).
 * Reine Rechenlogik ohne Netz und Dateien; Abruf und Ablage: scripts/paj-fahrten.mjs.
 *
 * Die Tracker melden in Bewegung alle 30 Sekunden und schlafen im Stand. Zweck ist die
 * Auftragskalkulation, keine Leistungskontrolle: Geschwindigkeiten werden nur zum Rechnen
 * benutzt und nicht abgelegt, ebenso wenig die einzelnen Punkte.
 */

export const STAND_MIN_SEK = 10 * 60;
/** Ab hier gilt das Fahrzeug als bewegt; darunter liegen Rangieren und GPS-Zittern (Gegenprobe: Plan, Abschnitt 6). */
export const BEWEGT_KMH = 5;
/** Schneller kann kein Transporter sein: so ein Punkt ist ein Sprung. */
export const MAX_KMH = 200;
/** Messungenauigkeit, die auch bei sehr kurzem Abstand zweier Punkte kein Sprung ist. */
export const SPRUNG_TOLERANZ_M = 150;
/** Bis hierher gilt der uebliche Meldetakt von 30 Sekunden als eingehalten. */
export const MELDETAKT_SEK = 60;
/** Ohne Meldung laenger als das: nicht mehr als durchgehende Bewegung werten. */
export const LUECKE_SEK = 5 * 60;
/** So weit darf der erste Punkt nach dem Schlaf vom letzten entfernt sein, damit es noch Stand ist. */
export const LUECKE_ORT_M = 500;
/** Kuerzere Bewegungen sind Rangieren: sie zaehlen in den Summen, sind aber keine eigene Fahrt. */
export const RANGIEREN_M = 200;
/** So viele stimmige Punkte am neuen Ort hintereinander: der Ort gilt, der Sprung war eine Luecke. */
const NEUER_ORT_PUNKTE = 3;

const rund = (x, stellen) => Number(x.toFixed(stellen));

export function abstandM(a, b) {
  const k = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * k) / 2) ** 2
    + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(((b.lng - a.lng) * k) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const TEILE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Mitternacht in Berlin als Unix-Sekunden, auch an den Tagen der Zeitumstellung. */
function mitternacht(tag) {
  const ziel = Date.parse(`${tag}T00:00:00Z`);
  const versatz = ms => {
    const t = Object.fromEntries(TEILE.formatToParts(new Date(ms)).map(p => [p.type, Number(p.value)]));
    return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - ms;
  };
  const erst = ziel - versatz(ziel);
  return (ziel - versatz(erst)) / 1000;
}

export function tagPlus(tag, n) {
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function gueltigerTag(tag) {
  return /^\d{4}-\d\d-\d\d$/.test(tag) && Number.isFinite(Date.parse(`${tag}T12:00:00Z`)) && tagPlus(tag, 0) === tag;
}

/** { von, bis }: Unix-Sekunden des Berliner Tages, `bis` ist die naechste Mitternacht (ausschliesslich). */
export function tagesgrenzen(tag) {
  if (!gueltigerTag(tag)) throw new Error('Tag muss JJJJ-MM-TT sein.');
  return { von: mitternacht(tag), bis: mitternacht(tagPlus(tag, 1)) };
}

/** Kann das Fahrzeug in der Zeit von a nach b gekommen sein? */
const erreichbar = (a, b) => abstandM(a, b) <= (MAX_KMH / 3.6) * (b.zeit - a.zeit) + SPRUNG_TOLERANZ_M;

/**
 * Sortiert, schneidet auf den Tag, wirft Unbrauchbares und Spruenge weg. Passen drei Punkte in Folge
 * zueinander, aber nicht zum letzten guten, war nicht der neue Ort falsch: dann geht es dort weiter,
 * der Punkt traegt `bruch` und die Strecke dorthin zaehlt nicht.
 */
export function bereinige(roh, { von, bis }) {
  const punkte = roh
    .filter(p => p && [p.lat, p.lng, p.dateunix].every(x => x !== null && x !== '' && Number.isFinite(Number(x))))
    .map(p => ({ lat: Number(p.lat), lng: Number(p.lng), zeit: Number(p.dateunix), kmh: Number(p.speed) || 0 }))
    .filter(p => p.zeit >= von && p.zeit < bis && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0))
    .sort((a, b) => a.zeit - b.zeit)
    .filter((p, i, alle) => i === 0 || p.zeit !== alle[i - 1].zeit);
  const gut = [];
  let warteliste = [];
  for (const p of punkte) {
    if (!gut.length || erreichbar(gut.at(-1), p)) { gut.push(p); warteliste = []; continue; }
    warteliste = warteliste.length && erreichbar(warteliste.at(-1), p) ? [...warteliste, p] : [p];
    if (warteliste.length >= NEUER_ORT_PUNKTE) {
      // Ein einzelner erster Punkt ohne Anschluss war selbst der Ausreisser.
      if (gut.length === 1) gut.pop(); else warteliste[0].bruch = true;
      gut.push(...warteliste);
      warteliste = [];
    }
  }
  return { punkte: gut, verworfen: roh.length - gut.length };
}

/** Abschnitt zwischen zwei Punkten: 'fahrt', 'stand' oder 'luecke' (Ortswechsel ohne Aufzeichnung). */
function art(a, b) {
  if (b.bruch) return 'luecke';
  const sek = b.zeit - a.zeit;
  if (sek > LUECKE_SEK) return abstandM(a, b) > LUECKE_ORT_M ? 'luecke' : 'stand';
  // Fehlen Meldungen, sagt das Tempo an den Enden nichts ueber die Zeit dazwischen: die Strecke entscheidet.
  if (sek > MELDETAKT_SEK) return (abstandM(a, b) / sek) * 3.6 > BEWEGT_KMH ? 'fahrt' : 'stand';
  return a.kmh > BEWEGT_KMH || b.kmh > BEWEGT_KMH ? 'fahrt' : 'stand';
}

const iso = sek => new Date(sek * 1000).toISOString();
const ort = p => ({ lat: rund(p.lat, 5), lng: rund(p.lng, 5) });

/**
 * Wertet einen Tag eines Fahrzeugs aus. Fahrt = Bewegung zwischen zwei Standzeiten ab 10 Minuten;
 * kuerzere Halte (Ampel, Abladen) bleiben Teil der Fahrt. `fahrzeitMin` zaehlt nur Bewegung, `dauerMin`
 * auch die kurzen Halte. Ortswechsel ohne Aufzeichnung stehen unter `luecken` und zaehlen nirgends mit.
 * Ohne Punkte sind km und Fahrzeit null: unbekannt ist nicht null Kilometer. `bewegung` sagt es im Klartext:
 * 'keine-meldung' | 'unklar' (nur Ortswechsel ohne Aufzeichnung) | 'nicht-gefahren' | 'gefahren'.
 */
export function auswerten(roh, grenzen) {
  const { punkte, verworfen } = bereinige(roh, grenzen);
  const basis = { punkte: punkte.length, verworfen };
  if (!punkte.length) return { ...basis, bewegung: 'keine-meldung', km: null, fahrzeitMin: null, rangiert: 0, fahrten: [], standzeiten: [], luecken: [] };

  // Gleichartige Abschnitte zusammenfassen.
  const stuecke = [];
  for (let i = 1; i < punkte.length; i += 1) {
    const a = punkte[i - 1];
    const b = punkte[i];
    const was = art(a, b);
    const letzt = stuecke.at(-1);
    const m = was === 'fahrt' ? abstandM(a, b) : 0;
    if (letzt?.art === was && was !== 'luecke') { letzt.bis = b; letzt.m += m; } else stuecke.push({ art: was, von: a, bis: b, m });
  }

  const fahrten = [];
  const standzeiten = [];
  const luecken = [];
  let offen = null;
  for (const s of stuecke) {
    const sek = s.bis.zeit - s.von.zeit;
    if (s.art === 'fahrt') {
      if (!offen) fahrten.push(offen = { von: s.von, bis: s.bis, m: 0, sek: 0 });
      offen.bis = s.bis; offen.m += s.m; offen.sek += sek;
    } else if (s.art === 'luecke') {
      offen = null;
      luecken.push({ von: iso(s.von.zeit), bis: iso(s.bis.zeit), luftlinieKm: rund(abstandM(s.von, s.bis) / 1000, 2) });
    } else if (sek >= STAND_MIN_SEK) {
      offen = null;
      standzeiten.push({ von: iso(s.von.zeit), bis: iso(s.bis.zeit), dauerMin: rund(sek / 60, 1), ort: ort(s.von) });
    }
  }
  const echte = fahrten.filter(f => f.m >= RANGIEREN_M);
  return {
    ...basis,
    bewegung: echte.length ? 'gefahren' : luecken.length ? 'unklar' : 'nicht-gefahren',
    km: rund(fahrten.reduce((x, f) => x + f.m, 0) / 1000, 2),
    fahrzeitMin: rund(fahrten.reduce((x, f) => x + f.sek, 0) / 60, 1),
    rangiert: fahrten.length - echte.length,
    fahrten: echte.map(f => ({
      von: iso(f.von.zeit), bis: iso(f.bis.zeit), km: rund(f.m / 1000, 2), fahrzeitMin: rund(f.sek / 60, 1),
      dauerMin: rund((f.bis.zeit - f.von.zeit) / 60, 1), start: ort(f.von), ziel: ort(f.bis),
    })),
    standzeiten,
    luecken,
  };
}

/** Mittelwert der Dieselpreise offener Tankstellen aus der Tankerkoenig-Umkreissuche (type=diesel). */
export function dieselMittel(antwort) {
  if (antwort?.ok !== true || !Array.isArray(antwort.stations)) throw new Error('Tankerkönig lieferte keine gültige Antwort.');
  const preise = antwort.stations.filter(s => s?.isOpen === true && typeof s.price === 'number' && s.price > 0.5 && s.price < 5).map(s => s.price);
  if (!preise.length) throw new Error('Tankerkönig lieferte keinen Dieselpreis einer offenen Tankstelle.');
  return { eurJeLiter: rund(preise.reduce((a, b) => a + b, 0) / preise.length, 3), tankstellen: preise.length };
}

/** Spritkosten in Euro; fehlt Strecke, Verbrauch oder Preis, dann null - nie geschaetzt. */
export function spritkosten(km, verbrauchL100km, eurJeLiter) {
  const positiv = x => typeof x === 'number' && Number.isFinite(x) && x > 0;
  if (typeof km !== 'number' || !positiv(verbrauchL100km) || !positiv(eurJeLiter)) return null;
  return rund((km * verbrauchL100km / 100) * eurJeLiter, 2);
}
