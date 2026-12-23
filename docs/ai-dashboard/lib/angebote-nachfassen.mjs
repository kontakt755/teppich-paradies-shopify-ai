/**
 * Nachfass-Liste der offenen Lexware-Angebote (w-351, Paket Nachfassen 23.12.2026).
 * Reine Funktionen ohne DOM und ohne Node-Module: der Server baut damit die Vorgaenge,
 * der Browser zaehlt und zeigt sie.
 *
 * Warum je Kunde: Am 23.12.2026 lagen 116 offene Angebote bei 87 Kunden; 21 Kunden hatten
 * zwei bis fuenf Varianten. Wer anruft, ruft einen Kunden an, nicht ein Angebot. Deshalb
 * steht je Kunde nur das hoechste offene Angebot in der Liste, die anderen als "+2 weitere".
 *
 * Stufen eines Vorgangs:
 *   faellig       7 bis 60 Tage alt und heute dran (erstes Nachfassen ab Tag 7, zweites ab Tag 14)
 *   entscheiden   aelter als 60 Tage: anrufen oder abschreiben
 *   wartet        gerade angerufen, "Kunde meldet sich" oder heute schon nicht erreicht
 *   spaeter       juenger als 7 Tage
 *   abgeschlossen "Kein Interesse" oder (alter Knopf) "Erledigt" - nur hier vermerkt, Lexware bleibt unveraendert
 */

export const ERSTES_TAGE = 7;
export const ZWEITES_TAGE = 14;
export const ENTSCHEIDEN_AB_TAGE = 60;
/** So lange bleibt "Kunde meldet sich" (und ein Anruf nach Tag 60) ruhig, dann ist er wieder dran. */
export const RUHE_TAGE = 14;
const TAG_MS = 86_400_000;

export const NACHFASS_STATUS = Object.freeze(['offen', 'nicht_erreicht', 'angerufen', 'meldet_sich', 'kein_interesse', 'erledigt']);
export const NACHFASS_LABEL = Object.freeze({
  offen: 'Offen', nicht_erreicht: 'Nicht erreicht', angerufen: 'Angerufen',
  meldet_sich: 'Kunde meldet sich', kein_interesse: 'Kein Interesse', erledigt: 'Erledigt',
});
/** Die drei Knoepfe je Zeile. */
export const NACHFASS_KNOEPFE = Object.freeze(['angerufen', 'meldet_sich', 'kein_interesse']);
const ABGESCHLOSSEN = new Set(['kein_interesse', 'erledigt']);

/** Telefonnummer -> Vergleichsschluessel (nur Ziffern, +49/0049 als 0). Unter 6 Ziffern: keiner. */
export function telefonSchluessel(t) {
  let d = String(t ?? '').replace(/\D/g, '');
  if (d.startsWith('0049')) d = `0${d.slice(4)}`;
  else if (d.startsWith('49') && d.length > 10) d = `0${d.slice(2)}`;
  return d.length >= 6 ? d : null;
}

/** Betrag als Groessenordnung statt Euro genau - reicht zum Entscheiden, wer zuerst angerufen wird. */
export function groessenordnung(betrag) {
  const b = Number(betrag) || 0;
  if (b < 1000) return 'unter 1.000 €';
  if (b < 5000) return '1.000–5.000 €';
  if (b < 10000) return '5.000–10.000 €';
  return 'über 10.000 €';
}

const ms = iso => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const tageSeit = (iso, jetzt) => { const t = ms(iso); return t === null ? Infinity : (jetzt.getTime() - t) / TAG_MS; };

/**
 * Stufe eines Vorgangs. `vermerk` ist der juengste Eintrag aus nachfass.json fuer diesen Kunden
 * ({ status, aktualisiertAm, angerufenAm }); `datum` das Datum des hoechsten offenen Angebots.
 */
export function nachfassStufe({ alterTage, datum, vermerk = null, jetzt = new Date() }) {
  const status = vermerk?.status || 'offen';
  if (ABGESCHLOSSEN.has(status)) return 'abgeschlossen';
  if (!(alterTage >= ERSTES_TAGE)) return 'spaeter';
  const dran = alterTage > ENTSCHEIDEN_AB_TAGE ? 'entscheiden' : 'faellig';
  const ruhe = tageSeit(vermerk?.aktualisiertAm, jetzt);
  if (status === 'nicht_erreicht') return ruhe >= 1 ? dran : 'wartet';
  if (status === 'meldet_sich') return ruhe >= RUHE_TAGE ? dran : 'wartet';
  if (status === 'angerufen') {
    const zweitesAb = Date.parse(`${datum}T00:00:00`) + ZWEITES_TAGE * TAG_MS;
    if (alterTage >= ZWEITES_TAGE && (ms(vermerk.angerufenAm) ?? 0) < zweitesAb) return dran;
    return alterTage > ENTSCHEIDEN_AB_TAGE && ruhe >= RUHE_TAGE ? 'entscheiden' : 'wartet';
  }
  return dran;
}

/**
 * Zeilen (je Angebot, wie GET /api/angebote/lexware sie liefert) -> Vorgaenge je Kunde.
 * Kunde = Lexware-Kontakt; ohne Kontakt-ID zaehlt der Name. Der Vermerk eines Kunden ist der
 * juengste ueber alle seine Angebote: wer beim kleineren Angebot "Angerufen" drueckte, hat
 * trotzdem mit dem Kunden gesprochen.
 */
export function nachfassVorgaenge(zeilen = [], jetzt = new Date()) {
  const gruppen = new Map();
  for (const z of zeilen) {
    const k = z.kontaktId ? `k:${z.kontaktId}` : `n:${String(z.kunde || z.id).trim().toLowerCase()}`;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(z);
  }
  const vorgaenge = [];
  for (const [schluessel, liste] of gruppen) {
    const sortiert = [...liste].sort((a, b) => (Number(b.betrag) || 0) - (Number(a.betrag) || 0) || String(b.datum).localeCompare(String(a.datum)));
    const top = sortiert[0];
    const vermerke = liste.filter(z => z.vermerk?.status).map(z => z.vermerk).sort((a, b) => (ms(b.aktualisiertAm) ?? 0) - (ms(a.aktualisiertAm) ?? 0));
    const vermerk = vermerke[0] || null;
    // Fuer das zweite Nachfassen zaehlt der letzte Anruf, auch wenn danach "nicht erreicht" kam.
    const angerufenAm = liste.map(z => z.vermerk?.angerufenAm).filter(Boolean).sort().at(-1) || null;
    const v = vermerk ? { ...vermerk, angerufenAm } : null;
    vorgaenge.push({
      schluessel, id: top.id, nummer: top.nummer, kunde: top.kunde || '', datum: top.datum, alterTage: top.alterTage,
      groesse: groessenordnung(top.betrag), betrag: Number(top.betrag) || 0,
      weitere: sortiert.slice(1).map(z => z.nummer),
      telefon: top.telefon || null, email: top.email || null, url: top.url || null,
      status: vermerk?.status || 'offen', vermerkVon: vermerk?.aktualisiertVon || null, vermerkAm: vermerk?.aktualisiertAm || null,
      stufe: nachfassStufe({ alterTage: top.alterTage, datum: top.datum, vermerk: v, jetzt }),
    });
  }
  return vorgaenge.sort((a, b) => (b.alterTage ?? 0) - (a.alterTage ?? 0) || b.betrag - a.betrag);
}

/**
 * Zahl "Nachfassen faellig" fuer Heute oder die Laden-Ansicht (noch nicht eingehaengt):
 * Antwort von GET /api/angebote/lexware -> { faellig, entscheiden } oder null, solange
 * nichts geladen ist oder die Rolle die Angebote nicht sehen darf (403 = nicht verfuegbar).
 */
export function nachfassFaelligZahl(antwort) {
  if (!antwort?.verfuegbar || antwort.fehler || !Array.isArray(antwort.vorgaenge)) return null;
  const n = stufe => antwort.vorgaenge.filter(v => v.stufe === stufe).length;
  return { faellig: n('faellig'), entscheiden: n('entscheiden') };
}

const datumDe = iso => (/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')) || []).slice(1).reverse().join('.');

/** Vorbereiteter Nachfass-Text. Abschicken tut immer ein Mensch im eigenen Mailprogramm. */
export function nachfassText(v) {
  const betreff = `Ihr Angebot ${v.nummer} von Teppich Paradies`;
  const text = [
    'Guten Tag,',
    '',
    `am ${datumDe(v.datum)} haben wir Ihnen unser Angebot ${v.nummer} geschickt. Haben Sie noch Fragen dazu, oder sollen wir einen Termin abstimmen?`,
    'Wir beraten Sie gern – am Telefon oder bei uns im Laden.',
    '',
    'Mit freundlichen Grüßen',
    'Teppich Paradies Oranienburg',
  ].join('\n');
  return { betreff, text };
}

/** mailto:-Link mit Betreff und Text, oder null ohne gueltige Adresse. */
export function nachfassMailLink(v) {
  const an = String(v?.email || '').trim();
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(an)) return null;
  const { betreff, text } = nachfassText(v);
  return `mailto:${an}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
}

/** tel:-Link (Ziffern und ein fuehrendes +), oder null. */
export function telefonLink(t) {
  const roh = String(t ?? '').trim();
  const n = roh.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return n.replace(/\D/g, '').length >= 6 ? `tel:${n}` : null;
}
