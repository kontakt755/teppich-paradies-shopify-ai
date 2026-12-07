/**
 * Aufgaben und Notizen fuer den Betrieb - die fachliche Logik.
 *
 * Abgrenzung: die Ansicht "Arbeit" fuehrt Entwicklungsaufgaben als GitHub
 * Issues (CLAUDE.md: "GitHub Issues sind die einzige Aufgabenquelle"). Dieses
 * Modul ist etwas anderes: der Betriebsalltag - Laden, Lager, Baustelle,
 * Kunden, Lieferanten. Diese Daten sind teils personenbezogen und gehoeren
 * deshalb nie ins oeffentliche Repository, sondern unter $TP_PRIVAT_DIR.
 *
 * Reine Funktionen ohne Dateizugriff; das Lesen und Schreiben liegt in
 * organisation-speicher.mjs. So laesst sich alles ohne Browser und ohne
 * Datenbank testen.
 */

/** TASK = es ist etwas zu tun. NOTE = Information, ohne Erledigungspflicht. */
export const TYPEN = Object.freeze(['TASK', 'NOTE']);

export const STATUS = Object.freeze(['INBOX', 'PLANNED', 'IN_PROGRESS', 'REVIEW', 'WAITING', 'DEFERRED', 'DONE']);
export const STATUS_LABEL = Object.freeze({
  INBOX: 'Eingang', PLANNED: 'Geplant', IN_PROGRESS: 'In Arbeit', REVIEW: 'Prüfung',
  WAITING: 'Warten auf', DEFERRED: 'Zurückgestellt', DONE: 'Erledigt',
});

export const PRIORITAETEN = Object.freeze(['URGENT', 'HIGH', 'NORMAL', 'LOW']);
export const PRIORITAET_LABEL = Object.freeze({ URGENT: 'dringend', HIGH: 'hoch', NORMAL: 'normal', LOW: 'niedrig' });

/** Pruefbarkeit: wer darf eine Aufgabe abhaken und woran wird das gemessen. */
export const PRUEFTYPEN = Object.freeze(['AUTO', 'SEMI_AUTO', 'MANUAL', 'EXTERNAL']);
export const PRUEFTYP_LABEL = Object.freeze({
  AUTO: 'automatisch prüfbar', SEMI_AUTO: 'automatisch prüfbar, Mensch bestätigt',
  MANUAL: 'nur von Hand', EXTERNAL: 'hängt an jemandem von außen',
});

/** Startbereiche. Erweiterbar - die Liste steht in den Daten, nicht im Code fest. */
export const STANDARD_BEREICHE = Object.freeze([
  'Website & KI', 'Online-Shop', 'Kunden', 'Bestellungen', 'Angebote / Lexware', 'Baustelle',
  'Laden', 'Einkauf', 'Lieferanten', 'Marketing', 'Buchhaltung', 'Mitarbeiter', 'Lager',
  'Fahrzeuge', 'Sonstiges',
]);

/**
 * Bereiche, die an der Technik haengen. Wer hier arbeitet, macht Website und
 * KI - nicht das Geschaeft. Alles andere (Bestellungen, Kunden, Lieferanten,
 * Lager ...) gehoert ins Team, auch wenn es niemand ausdruecklich sagt.
 */
export const TECHNISCHE_BEREICHE = Object.freeze(['Website & KI', 'Online-Shop']);

/**
 * Die Arbeit, fuer die das Team ueberhaupt ins Dashboard schaut: ein Kunde
 * will etwas, eine Bestellung muss raus, ein kleiner Auftrag steht an. Alles
 * andere Geschaeftliche (Einkauf, Lager, Buchhaltung ...) ist Chefsache und
 * verstopft diese Liste nur.
 */
export const TEAM_BEREICHE = Object.freeze([
  'Kunden', 'Bestellungen', 'Angebote / Lexware', 'Baustelle', 'Laden',
]);

/**
 * Gruppen fuer die Aufgabenliste - nach Art der Arbeit, nicht nach Bereich.
 * Inhaberentscheidung 2026-09-26: die 15 Bereiche sind zum Sortieren zu fein,
 * und "alles oder Kunden oder Rest" war zu grob.
 *
 * "Offene Fragen" ist bewusst KEIN Bereich, sondern ein Zustand: eine Aufgabe,
 * bei der nicht Arbeit fehlt, sondern eine Entscheidung. Sie steht deshalb in
 * ihrer Gruppe, egal aus welchem Bereich sie kommt - genau diese Aufgaben
 * blockieren sonst wochenlang alles andere, ohne dass es jemandem auffaellt.
 */
export const ARBEITSGRUPPEN = Object.freeze([
  ['kunden', 'Kunden & Aufträge', ['Kunden', 'Bestellungen', 'Angebote / Lexware', 'Baustelle', 'Laden']],
  ['geld', 'Geld', ['Buchhaltung']],
  ['fragen', 'Offene Fragen', []],          // ueber den Zustand, siehe unten
  ['shop', 'Online-Shop', ['Online-Shop']],
  ['werbung', 'Werbung', ['Marketing']],
  ['betrieb', 'Einkauf & Lager', ['Einkauf', 'Lieferanten', 'Lager', 'Fahrzeuge', 'Mitarbeiter', 'Sonstiges']],
  ['technik', 'Technik', ['Website & KI']],
]);

/**
 * Wartet die Aufgabe auf eine Entscheidung statt auf Arbeit? Entweder steht
 * der Status auf WAITING oder es ist ausdruecklich vermerkt, worauf gewartet
 * wird. Nicht am Titel geraten - "Kläre..." kann auch schlicht Arbeit sein.
 */
export function istOffeneFrage(eintrag) {
  return eintrag?.status === 'WAITING' || Boolean(eintrag?.wartetAuf);
}

/** Gruppe eines Eintrags. Offene Fragen gehen vor dem Bereich. */
export function gruppeVon(eintrag) {
  if (istOffeneFrage(eintrag)) return 'fragen';
  const bereich = eintrag?.bereich || '';
  const treffer = ARBEITSGRUPPEN.find(([, , bereiche]) => bereiche.includes(bereich));
  return treffer ? treffer[0] : 'betrieb';   // Unbekanntes landet bei "Einkauf & Lager", nicht im Nichts
}

export function istTechnisch(bereich) {
  return TECHNISCHE_BEREICHE.includes(bereich);
}

/** Haengt an einem Kunden, einer Bestellung oder einem kleinen Auftrag? */
export function istTeamarbeit(bereich) {
  return TEAM_BEREICHE.includes(bereich);
}

const TAG_MS = 86400000;

export function istTag(iso) { return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso); }

/** Tagesdatum in lokaler Zeit - Faelligkeiten sind Kalendertage, keine Zeitpunkte. */
export function alsTag(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function tageBis(faellig, jetzt = new Date()) {
  if (!istTag(faellig)) return null;
  const heute = new Date(`${alsTag(jetzt)}T00:00:00`);
  const ziel = new Date(`${faellig}T00:00:00`);
  return Math.round((ziel - heute) / TAG_MS);
}

export function istUeberfaellig(t, jetzt = new Date()) {
  if (t.status === 'DONE' || t.typ !== 'TASK') return false;
  const d = tageBis(t.faellig, jetzt);
  return d !== null && d < 0;
}

/**
 * Sortierrang. Kleiner = weiter oben. Reihenfolge nach Vorgabe:
 * ueberfaellig, dringend, heute, hohe Prioritaet, diese Woche, normal, spaeter.
 * WAITING und DEFERRED mischen sich nicht in den Fokus - sie haben eigene
 * Ansichten und stehen sonst ganz unten.
 */
export function rang(t, jetzt = new Date()) {
  if (t.status === 'DONE') return 90;
  if (t.status === 'WAITING') return 80;
  if (t.status === 'DEFERRED') return 85;
  if (istUeberfaellig(t, jetzt)) return 0;
  if (t.prioritaet === 'URGENT') return 1;
  const d = tageBis(t.faellig, jetzt);
  if (d === 0) return 2;
  if (t.prioritaet === 'HIGH') return 3;
  if (d !== null && d <= 7) return 4;
  if (t.prioritaet === 'LOW') return 6;
  return 5;
}

/** Anzeigeabschnitt zur bestehenden Sortierung; die Reihenfolge bleibt durch rang() bestimmt. */
export function dringlichkeitsGruppe(t, jetzt = new Date()) {
  const r = rang(t, jetzt);
  if (r === 0) return 'ueberfaellig';
  if (r <= 2) return 'jetzt';
  if (r <= 4) return 'demnaechst';
  if (r <= 6) return 'weitere';
  if (r === 80) return 'wartet';
  if (r === 85) return 'zurueckgestellt';
  return 'erledigt';
}

export function sortiere(liste, jetzt = new Date()) {
  return [...liste].sort((a, b) => {
    const r = rang(a, jetzt) - rang(b, jetzt);
    if (r) return r;
    const fa = istTag(a.faellig) ? a.faellig : '9999-12-31';
    const fb = istTag(b.faellig) ? b.faellig : '9999-12-31';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return String(a.erstelltAm || '').localeCompare(String(b.erstelltAm || ''));
  });
}

/** Ansichten von "Meine Aufgaben". `fokus` ist die Standardansicht. */
export const ANSICHTEN = Object.freeze(['fokus', 'heute', 'dringend', 'woche', 'spaeter', 'warten', 'pruefung', 'ueberfaellig', 'erledigt']);
export const ANSICHT_LABEL = Object.freeze({
  fokus: 'Fokus', heute: 'Heute', dringend: 'Dringend', woche: 'Diese Woche', spaeter: 'Später',
  warten: 'Warten auf', pruefung: 'In Prüfung', ueberfaellig: 'Überfällig', erledigt: 'Erledigt',
});

export function passtZuAnsicht(t, ansicht, jetzt = new Date()) {
  if (t.typ !== 'TASK') return false;
  const d = tageBis(t.faellig, jetzt);
  switch (ansicht) {
    case 'offen': return t.status !== 'DONE';
    case 'erledigt': return t.status === 'DONE';
    case 'warten': return t.status === 'WAITING';
    case 'pruefung': return t.status === 'REVIEW';
    case 'ueberfaellig': return istUeberfaellig(t, jetzt);
    case 'heute': return t.status !== 'DONE' && d === 0;
    case 'dringend': return t.status !== 'DONE' && t.prioritaet === 'URGENT';
    case 'woche': return t.status !== 'DONE' && d !== null && d >= 0 && d <= 7;
    case 'spaeter': return t.status !== 'DONE' && (t.status === 'DEFERRED' || (d === null && t.prioritaet === 'LOW'));
    case 'fokus':
    default:
      // Fokus = was jetzt zaehlt: nicht erledigt, nicht wartend, nicht
      // zurueckgestellt, und entweder faellig/ueberfaellig oder wichtig.
      if (['DONE', 'WAITING', 'DEFERRED'].includes(t.status)) return false;
      if (istUeberfaellig(t, jetzt)) return true;
      if (['URGENT', 'HIGH'].includes(t.prioritaet)) return true;
      return d !== null && d <= 7;
  }
}

/**
 * Sind das dieselbe Person? Kuerzel kommen mal aus der Auswahlliste, mal aus
 * einem Import, mal von Hand - "inhaber" und "Inhaber" ist derselbe Mensch.
 * Ohne diesen Vergleich verschwinden Aufgaben aus "Meine Aufgaben".
 */
export function istPerson(a, b) {
  if (!a || !b) return false;
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

/**
 * Wer darf was sehen? Persoenliche Notizen bleiben privat - auch vor dem
 * Inhaber. Alles andere richtet sich nach Sichtbarkeit und Rolle.
 */
export function darfSehen(eintrag, benutzer) {
  const kuerzel = benutzer?.kuerzel || benutzer?.name || null;
  const istEigen = istPerson(eintrag.besitzer, kuerzel);
  if (eintrag.sichtbarkeit === 'PRIVAT') return Boolean(istEigen);
  if (eintrag.sichtbarkeit === 'PERSONEN') {
    return Boolean(istEigen || (eintrag.fuer ?? []).some(f => istPerson(f, kuerzel)));
  }
  return true; // TEAM
}

/**
 * Darf jemand diesen Eintrag aendern?
 *
 * Inhaber alles, "lesen" nichts. Ein Mitarbeiter darf Eigenes und ihm
 * Zugewiesenes - und zusaetzlich jede unzugewiesene Team-Aufgabe, die nicht
 * an der Technik haengt. Genau diese Aufgaben liegen absichtlich ohne Namen
 * im Team; ohne diese Regel konnte sie niemand uebernehmen oder abhaken,
 * und sie blieben liegen. Wer etwas aendert, steht im Verlauf.
 */
export function darfAendern(eintrag, benutzer) {
  if (!benutzer) return true;                       // Notzugang ohne benutzer.json
  if (benutzer.rolle === 'lesen') return false;
  if (benutzer.rolle === 'inhaber') return darfSehen(eintrag, benutzer);
  const kuerzel = benutzer.kuerzel || benutzer.name;
  if (istPerson(eintrag.besitzer, kuerzel) || istPerson(eintrag.verantwortlich, kuerzel)) return true;
  return eintrag.typ === 'TASK'
    && eintrag.sichtbarkeit === 'TEAM'
    && !eintrag.verantwortlich
    && !istTechnisch(eintrag.bereich);
}

// -- Texterkennung ----------------------------------------------------------

const STOPPWOERTER = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'und', 'oder', 'aber', 'im', 'in', 'am', 'an', 'auf', 'fuer', 'für', 'von', 'vom', 'zu', 'zum', 'zur', 'mit',
  'ist', 'sind', 'war', 'wird', 'werden', 'soll', 'sollen', 'muss', 'muessen', 'müssen', 'noch', 'mal', 'bitte',
  'wir', 'ich', 'du', 'er', 'sie', 'es', 'man', 'nicht', 'auch', 'schon', 'dann', 'wenn', 'bei', 'nach', 'vor']);

/** Wortstamm nach deutschen Endungen - grob, aber ohne Fremdpaket und nachvollziehbar. */
export function stamm(wort) {
  let w = wort.toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
  for (const endung of ['ungen', 'ung', 'chen', 'lein', 'isch', 'lich', 'igen', 'ten', 'end', 'est', 'ern', 'en', 'er', 'es', 'em', 'st', 'e', 'n', 's']) {
    if (w.length > endung.length + 3 && w.endsWith(endung)) { w = w.slice(0, -endung.length); break; }
  }
  return w;
}

/** Woerter, die im Betrieb dasselbe meinen - sonst faende die Duplikatsuche nichts. */
const SYNONYME = [
  ['shop', 'shopify', 'onlineshop', 'webshop', 'website', 'webseite', 'seite'],
  ['austausch', 'tausch', 'wechsel', 'andern', 'anpass', 'einbau', 'ersetz', 'aktualisier'],
  ['preis', 'kost', 'betrag', 'euro'],
  ['prufen', 'prufung', 'kontrollier', 'check', 'nachsehen', 'schauen'],
  ['bestell', 'order', 'ordern'],
  ['kunde', 'kundin', 'kundschaft'],
  ['muster', 'probe'],
];
const SYNONYM_INDEX = new Map();
for (const [i, gruppe] of SYNONYME.entries()) for (const w of gruppe) SYNONYM_INDEX.set(w, `syn${i}`);

function kanon(st) {
  for (const [wort, gruppe] of SYNONYM_INDEX) if (st.startsWith(wort)) return gruppe;
  return st;
}

export function begriffe(text) {
  return new Set(String(text || '')
    .toLowerCase()
    .split(/[^a-zA-ZäöüÄÖÜß0-9]+/)
    .filter(w => w.length > 2 && !STOPPWOERTER.has(w))
    .map(w => kanon(stamm(w))));
}

/** Aehnlichkeit zweier Texte, 0..1 (Jaccard ueber kanonisierte Wortstaemme). */
export function aehnlichkeit(a, b) {
  const A = begriffe(a); const B = begriffe(b);
  if (!A.size || !B.size) return 0;
  let schnitt = 0;
  for (const w of A) if (B.has(w)) schnitt += 1;
  return schnitt / (A.size + B.size - schnitt);
}

/**
 * Moegliche Doppelgaenger: offene oder kuerzlich erledigte Aufgaben mit
 * aehnlichem Text. Wird nie automatisch zusammengefuehrt - die Entscheidung
 * trifft ein Mensch.
 */
export function findeDoppelgaenger(text, vorhandene, { jetzt = new Date(), schwelle = 0.34, tageZurueck = 30 } = {}) {
  const grenze = new Date(jetzt.getTime() - tageZurueck * TAG_MS).toISOString();
  return vorhandene
    .filter(t => t.typ === 'TASK')
    .filter(t => t.status !== 'DONE' || (t.erledigtAm && t.erledigtAm >= grenze))
    // Titel gegen Titel UND gegen Titel+Text, das Beste zaehlt: eine lange
    // Beschreibung verwaesserte sonst den Vergleich so stark, dass selbst
    // fast gleiche Titel unter die Schwelle fielen.
    .map(t => ({
      eintrag: t,
      wert: Math.max(
        aehnlichkeit(text, t.titel),
        aehnlichkeit(text, `${t.titel} ${t.beschreibung || ''}`),
      ),
    }))
    .filter(x => x.wert >= schwelle)
    .sort((a, b) => b.wert - a.wert)
    .slice(0, 5);
}

// -- Wiederkehrende Aufgaben ------------------------------------------------

/** Was sich wiederholen kann. Bewusst wenige, klar benannte Rhythmen. */
export const WIEDERHOLUNGEN = Object.freeze({
  taeglich: { label: 'täglich', tage: 1 },
  woechentlich: { label: 'wöchentlich', tage: 7 },
  zweiwoechentlich: { label: 'alle zwei Wochen', tage: 14 },
  vierwoechentlich: { label: 'alle vier Wochen', tage: 28 },
  monatlich: { label: 'monatlich', monate: 1 },
  vierteljaehrlich: { label: 'vierteljährlich', monate: 3 },
  jaehrlich: { label: 'jährlich', monate: 12 },
});

/** Naechster Termin nach einer Erledigung. Gibt null zurueck, wenn die Regel unbekannt ist. */
export function naechsterTermin(regel, ab = new Date()) {
  const r = WIEDERHOLUNGEN[regel];
  if (!r) return null;
  const d = ab instanceof Date ? new Date(ab) : new Date(`${ab}T00:00:00`);
  if (r.tage) d.setDate(d.getDate() + r.tage);
  else {
    // Monatsende: 31.01. + 1 Monat ist der 28./29.02. - setMonth allein liefe in den 03.03. ueber.
    const tag = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + r.monate);
    d.setDate(Math.min(tag, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return alsTag(d);
}

/**
 * Faellige Wiederholungen: erledigte Aufgaben mit Regel, deren naechster
 * Termin erreicht ist. Erzeugt die Nachfolger - der Verlauf der erledigten
 * Aufgabe bleibt unangetastet, damit nachvollziehbar ist, was wann lief.
 */
export function faelligeWiederholungen(eintraege, { jetzt = new Date() } = {}) {
  const heute = alsTag(jetzt);
  return (eintraege ?? []).filter(e =>
    e.typ === 'TASK' &&
    e.status === 'DONE' &&
    e.wiederholung?.regel &&
    WIEDERHOLUNGEN[e.wiederholung.regel] &&
    e.wiederholung.naechsteFaelligkeit &&
    e.wiederholung.naechsteFaelligkeit <= heute &&
    e.wiederholung.zuletztErzeugt !== e.wiederholung.naechsteFaelligkeit);
}
