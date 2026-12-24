/**
 * Nachfass-Liste der offenen Lexware-Angebote (w-351, Paket Nachfassen 23.12.2026, Ausbau ANGEBOTE-BAU).
 * Reine Funktionen ohne DOM und ohne Node-Module: der Server baut damit die Vorgaenge,
 * der Browser zaehlt und zeigt sie.
 *
 * Ziel des Inhabers: "Jeder Mitarbeiter soll erkennen koennen, welcher Kunde wann, warum und durch
 * wen kontaktiert werden sollte." Das Werkzeug zeigt und bereitet vor; es sendet nichts und aendert
 * in Lexware nichts.
 *
 * Warum je Kunde: Viele Kunden haben zwei bis fuenf Varianten eines Angebots. Wer anruft, ruft einen Kunden an, nicht ein Angebot. Deshalb
 * steht je Kunde nur das hoechste offene Angebot in der Liste, die anderen als "+2 weitere".
 *
 * Warum nicht mehr nach Alter: Die Einzelpruefung vom 23.12.2026 fand unter den offenen Angeboten
 * viele laengst erledigte (Variante angenommen, Termin im Kalender, Rechnung, Absage) und Kunden,
 * die auf UNSERE Antwort warteten - in einer Liste nach Alter standen sie unauffaellig in der Mitte.
 *
 * Stufen eines Vorgangs (Reihenfolge = Reihenfolge in der Ansicht):
 *   wartet_auf_uns  Kunde hat geschrieben, juenger als unsere letzte Mail, das Angebot und unser letzter Vermerk
 *   faellig         7 bis 60 Tage alt und heute dran (erstes Nachfassen ab Tag 7, zweites ab Tag 14)
 *                   oder die Wiedervorlage ist erreicht
 *   entscheiden     aelter als 60 Tage: anrufen oder abschreiben
 *   wartet          gerade angerufen, "Kunde meldet sich", heute schon nicht erreicht oder Wiedervorlage spaeter
 *   spaeter         juenger als 7 Tage
 *   abgeschlossen   Ergebnis "Beauftragt", "Abgesagt", "Kein Interesse" oder (alter Knopf) "Erledigt" -
 *                   nur hier vermerkt, Lexware bleibt unveraendert
 * Automatisch ausgeblendet (je Angebot, mit Grund, aufklappbar): Variante angenommen, Kalendertermin,
 * Rechnung - siehe erledigtGrund().
 */

export const ERSTES_TAGE = 7;
export const ZWEITES_TAGE = 14;
export const ENTSCHEIDEN_AB_TAGE = 60;
/** So lange bleibt "Kunde meldet sich" (und ein Anruf nach Tag 60) ruhig, dann ist er wieder dran. */
export const RUHE_TAGE = 14;
const TAG_MS = 86_400_000;
const datumDe = iso => (/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')) || []).slice(1).reverse().join('.');

export const NACHFASS_STATUS = Object.freeze(['offen', 'nicht_erreicht', 'angerufen', 'meldet_sich', 'beauftragt', 'abgesagt', 'kein_interesse', 'erledigt']);
export const NACHFASS_LABEL = Object.freeze({
  offen: 'Offen', nicht_erreicht: 'Nicht erreicht', angerufen: 'Gesprochen',
  meldet_sich: 'Kunde meldet sich', beauftragt: 'Beauftragt', abgesagt: 'Abgesagt',
  kein_interesse: 'Kein Interesse', erledigt: 'Erledigt',
});
/** Ergebnis des Kontakts: vier Knoepfe je Zeile, dazu "Abgesagt" mit Grund (ABSAGE_GRUENDE). */
export const NACHFASS_KNOEPFE = Object.freeze(['nicht_erreicht', 'angerufen', 'meldet_sich', 'beauftragt']);
/** Feste Liste der Absagegruende (Angebotsregeln Laden 17.12.2026: ohne Antwort mit Verlustcode schliessen). */
export const ABSAGE_GRUENDE = Object.freeze({
  preis: 'zu teuer', woanders: 'woanders gekauft', verschoben: 'Projekt verschoben oder fällt aus',
  keine_antwort: 'keine Rückmeldung', sonstiges: 'anderer Grund',
});
const ABGESCHLOSSEN = new Set(['kein_interesse', 'erledigt', 'beauftragt', 'abgesagt']);
/** Diese Vermerke heissen: wir hatten Kontakt mit dem Kunden (ein "nicht erreicht" zaehlt nicht). */
export const KONTAKT_STATUS = ['angerufen', 'meldet_sich', 'beauftragt', 'abgesagt', 'kein_interesse', 'erledigt'];

/** Telefonnummer -> Vergleichsschluessel (nur Ziffern, +49/0049 als 0). Unter 6 Ziffern: keiner. */
export function telefonSchluessel(t) {
  let d = String(t ?? '').replace(/\D/g, '');
  if (d.startsWith('0049')) d = `0${d.slice(4)}`;
  else if (d.startsWith('49') && d.length > 10) d = `0${d.slice(2)}`;
  return d.length >= 6 ? d : null;
}

const ms = iso => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const tageSeit = (iso, jetzt) => { const t = ms(iso); return t === null ? Infinity : (jetzt.getTime() - t) / TAG_MS; };

/** "AG 9123", "AG-912", "ag912" -> "AG9123"/"AG912" (wie die Kalender- und Betreff-Erkennung). */
export function agSchluessel(nummer) {
  const m = /\bAG\s*[-.:#]?\s*(\d{3,5})\b/i.exec(String(nummer ?? ''));
  return m ? `AG${Number(m[1])}` : null;
}

/** Kalendertag (JJJJ-MM-TT) in Berlin; die Wiedervorlage ist ein Tag, keine Uhrzeit. */
export const berlinTag = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);

/**
 * Stufe eines Vorgangs. `vermerk` ist der juengste Eintrag aus nachfass.json fuer diesen Kunden
 * ({ status, aktualisiertAm, angerufenAm, wiedervorlage }); `datum` das Datum des hoechsten offenen Angebots.
 */
export function nachfassStufe({ alterTage, datum, vermerk = null, wartetAufUns = false, jetzt = new Date() }) {
  const status = vermerk?.status || 'offen';
  // Hat der Kunde zuletzt geschrieben, ist das wichtiger als jeder Abschluss, jede Ruhezeit und jede Wiedervorlage
  // (Pruefung 23.12., P2-2: auch nach "Kein Interesse" oder "Beauftragt" muss jemand antworten).
  if (wartetAufUns) return 'wartet_auf_uns';
  if (ABGESCHLOSSEN.has(status)) return 'abgeschlossen';
  const dran = alterTage > ENTSCHEIDEN_AB_TAGE ? 'entscheiden' : 'faellig';
  // Wiedervorlage ("Kunde meldet sich im Maerz"): bis dahin Ruhe, ab dem Tag oben in "Heute anrufen".
  // Ein Ergebnis am oder nach dem Wiedervorlage-Tag ("Gesprochen") erledigt sie; dann gelten die normalen Regeln.
  const wv = /^\d{4}-\d{2}-\d{2}$/.test(vermerk?.wiedervorlage || '') ? vermerk.wiedervorlage : null;
  const erledigtWv = wv && vermerk?.status && vermerk.status !== 'offen' && ms(vermerk.aktualisiertAm) !== null && berlinTag(new Date(ms(vermerk.aktualisiertAm))) >= wv;
  if (wv && !erledigtWv) return berlinTag(jetzt) >= wv ? 'faellig' : 'wartet';
  if (!(alterTage >= ERSTES_TAGE)) return 'spaeter';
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

// --- Erledigt erkennen (nur ausblenden, nie in Lexware aendern) -----------------------

/** Innerhalb dieses Abstands ist ein anderes angenommenes Angebot desselben Kontakts eine Variante. */
export const VARIANTE_TAGE = 31;
/**
 * Ab so vielen angenommenen Angeboten im Abruf ist ein Kontakt ein Rahmenkunde (Hausverwaltung,
 * Genossenschaft mit vielen Einzelauftraegen): dort heisst "ein anderes Angebot angenommen" nicht,
 * dass dieses erledigt ist. Am 23.12.2026 betraf das genau einen Kontakt.
 */
export const RAHMENKUNDE_AB = 5;
/** Termine, die noch kein Auftrag sind (Aufmass, Beratung) - die zaehlen fuer "Termin im Kalender" nicht. */
// Auch Rueckruf, Nachfassen, Anruf, Ausmessen, Absage und Storno sind kein Auftrag (Pruefung 23.12., P2-6).
// "Anruf" nur als eigenes Wort: "vorher anrufen" steht oft in echten Montageterminen (zweite Pruefung 23.12.).
export const TERMIN_KEIN_AUFTRAG = /aufma(ß|ss)|besichtig|beratung|bemusterung|r(ü|ue|u)ckruf|nachfass|\banruf\b|ausmess|absage|abgesagt|storn/i;

/**
 * Warum ist dieses offene Angebot eigentlich erledigt? Reihenfolge = Beweiskraft.
 *   - Rechnung zu diesem Angebot (nur wenn der Abruf sie mitliefert, Feld `rechnungen`)
 *   - Kalendertermin mit dieser Angebotsnummer am oder nach dem Angebotsdatum (Aufmass/Beratung zaehlt nicht) -
 *     "Kalendertermin heisst angenommen" (Inhaber)
 *   - anderes Angebot desselben Kontakts innerhalb von 31 Tagen angenommen oder mit Termin (Variante)
 * @param {object} z  Zeile ({ id, nummer, datum, kontaktId, rechnungen?, termin? })
 * @param {{ angenommen?: object[], zeilen?: object[] }} ctx  angenommene Angebote aus dem Abruf, alle offenen Zeilen
 * @returns {{ art: 'rechnung'|'termin'|'variante', text: string } | null}
 */
export function erledigtGrund(z, { angenommen = [], zeilen = [] } = {}) {
  const re = (z.rechnungen || []).filter(Boolean);
  if (re.length) return { art: 'rechnung', text: `Rechnung ${re.join(', ')} gestellt` };
  if (z.termin) return { art: 'termin', text: `Termin im Kalender am ${datumDe(z.termin)}` };
  if (!z.kontaktId || !/^\d{4}-\d{2}-\d{2}$/.test(z.datum || '')) return null;
  const eigene = angenommen.filter(a => a.kontaktId === z.kontaktId);
  if (eigene.length >= RAHMENKUNDE_AB) return null;
  const nah = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${z.datum}T00:00:00Z`)) <= VARIANTE_TAGE * TAG_MS;
  const a = eigene.find(x => x.id !== z.id && nah(x.datum));
  if (a) return { art: 'variante', text: `Variante ${a.nummer} angenommen` };
  const t = zeilen.find(x => x.id !== z.id && x.kontaktId === z.kontaktId && x.termin && nah(x.datum));
  if (t) return { art: 'variante', text: `Variante ${t.nummer} hat einen Termin im Kalender` };
  return null;
}

// --- Chance und Nutzen (Regel, kein KI-Urteil) -----------------------------------------

export const CHANCE_LABEL = Object.freeze({ hoch: 'Chance hoch', mittel: 'Chance mittel', gering: 'Chance gering' });
/**
 * Grobe Gewichte fuer "Chance x Betrag" - nur fuer die Reihenfolge, keine Statistik. Ein Angebot mit
 * hoher Chance zaehlt sechsmal so viel wie eines mit geringer: 5.000 € hoch (3.000) steht vor
 * 20.000 € gering (2.000).
 */
export const CHANCE_GEWICHT = Object.freeze({ hoch: 0.6, mittel: 0.3, gering: 0.1 });
const STUFE_HOCH = { gering: 'mittel', mittel: 'hoch', hoch: 'hoch' };

/**
 * Chance nach den Regeln der Einzelpruefung vom 23.12.2026 (ANGEBOTE, nachpruefbar):
 *   bis 30 Tage mittel · ueber 60 Tage gering · 31 bis 60 Tage: unter 3.000 € mittel, sonst gering;
 *   hat sich der Kunde nach dem Angebot gemeldet: eine Stufe hoeher; wartet er auf uns: hoch.
 */
export function chanceVon({ alterTage, betrag, kundeGemeldet = false, wartetAufUns = false }) {
  if (wartetAufUns) return 'hoch';
  const a = Number(alterTage) || 0;
  const basis = a <= 30 ? 'mittel' : a > 60 ? 'gering' : (Number(betrag) || 0) < 3000 ? 'mittel' : 'gering';
  return kundeGemeldet ? STUFE_HOCH[basis] : basis;
}

const STUFEN_REIHE = ['wartet_auf_uns', 'faellig', 'entscheiden', 'wartet', 'spaeter', 'abgeschlossen'];
/** Reihenfolge: Stufe, dann Nutzen (Chance x Betrag), dann Betrag. */
export const vorgangReihe = (a, b) => STUFEN_REIHE.indexOf(a.stufe) - STUFEN_REIHE.indexOf(b.stufe) || b.nutzen - a.nutzen || b.betrag - a.betrag;

/** Hoechstens so viele Karten "Heute anrufen" - der Rest ist einen Klick entfernt. */
export const HEUTE_ANRUFEN_MAX = 5;

const spaetestes = werte => werte.filter(Boolean).sort((x, y) => (ms(y) ?? 0) - (ms(x) ?? 0))[0] || null;

/**
 * Vermerke aller Angebote eines Kunden zu einem zusammenfuehren: je Feld gilt der zuletzt geschriebene
 * Wert (Status, Notiz, Wiedervorlage, zustaendig, Absagegrund koennen an verschiedenen Angeboten haengen,
 * wenn das hoechste Angebot wechselte).
 */
function vermerkeZusammen(liste) {
  const zuletzt = e => Math.max(ms(e.aktualisiertAm) ?? 0, ms(e.geaendertAm) ?? 0);
  const eintraege = liste.filter(z => z.vermerk).map(z => ({ ...z.vermerk, statusZeile: z.id })).sort((a, b) => zuletzt(a) - zuletzt(b));
  if (!eintraege.length) return null;
  const v = {};
  for (const e of eintraege) for (const [k, w] of Object.entries(e)) if (w !== undefined && w !== null) v[k] = w;
  // Fuer das zweite Nachfassen zaehlt der letzte Anruf, auch wenn danach "nicht erreicht" kam.
  v.angerufenAm = spaetestes(eintraege.map(e => e.angerufenAm));
  // Status und sein Zeitpunkt vom juengsten Eintrag, der einen Status traegt.
  const mitStatus = eintraege.filter(e => e.status).sort((a, b) => (ms(a.aktualisiertAm) ?? 0) - (ms(b.aktualisiertAm) ?? 0)).at(-1);
  if (mitStatus) { v.statusZeile = mitStatus.statusZeile; v.status = mitStatus.status; v.aktualisiertAm = mitStatus.aktualisiertAm; v.aktualisiertVon = mitStatus.aktualisiertVon; }
  v.kontaktAm = spaetestes(eintraege.flatMap(e => KONTAKT_STATUS.map(s => e[`${s}Am`])));
  return v;
}

/**
 * Nur die Felder, die im Formular wirklich geaendert wurden (Pruefung 23.12., P2-3): ein altes, offenes Formular
 * ueberschreibt sonst die Notiz oder den Zustaendigen, den ein Kollege inzwischen eingetragen hat.
 * `werte` = jetzige Eingaben, `vorher` = Werte beim Anzeigen des Formulars.
 */
export function geaenderteFelder(werte = {}, vorher = {}) {
  const neu = {};
  for (const k of ['notiz', 'wiedervorlage', 'zustaendig']) {
    if (werte[k] === undefined) continue;
    if (String(werte[k] ?? '').trim() !== String(vorher[k] ?? '').trim()) neu[k] = werte[k];
  }
  return neu;
}

/**
 * Faellt ein Postfach aus, bleibt der alte Mailstand stehen; dann sagt die Ansicht "Stand von ..." (Pruefung 23.12., P3).
 * Liefert den Zeitpunkt des letzten erfolgreichen Postfachabgleichs, wenn er mehr als 30 Minuten hinter dem
 * letzten Lauf liegt, sonst null.
 */
export function mailStandAlt(abgleich) {
  const lauf = ms(abgleich?.stand);
  if (lauf === null) return null;
  const mail = ms(abgleich?.mailAm);
  if (mail === null) return null;
  return lauf - mail > 30 * 60_000 ? abgleich.mailAm : null;
}

/**
 * Satz fuer "Kunde wartet auf uns". Der Inhaber sieht alle Postfaecher und bekommt die genaue Aussage. Der Laden
 * sieht nur verkauf@ (und belegte kontakt@-Antworten): dort kann der Inhaber schon geantwortet haben, also neutral
 * "bitte pruefen" statt "bitte antworten" - sonst droht eine doppelte Antwort (zweite Pruefung 23.12., P2).
 */
export function wartetText(v, { inhaber = false, kontakt = true } = {}) {
  const tag = v.kundeAm ? new Date(v.kundeAm).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' }) : '';
  const hinweis = v.hinweis ? ` Hinweis: ${v.hinweis}.` : '';
  // Ohne kontakt@ kann auch der Inhaber dort schon geantwortet haben - dann gilt der vorsichtige Satz.
  if (inhaber && kontakt) {
    const wo = v.kundeQuelle ? ` (${v.kundeQuelle})` : '';
    return `Kunde hat am ${tag} geschrieben${wo} – seitdem kam nichts von uns. Bitte antworten.${hinweis}`;
  }
  return `Kunde hat am ${tag} geschrieben – seitdem kam aus verkauf@ keine Antwort. Bitte erst prüfen, ob schon jemand geantwortet hat.${hinweis}`;
}

/**
 * Satz fuer "faellig" und "entscheiden": haben wir nach dem Angebot noch einmal geschrieben, steht der Tag da - sonst
 * liest sich ein letzte Woche angeschriebener Kunde wie "nie gemeldet". `wirAm` ist fuer den Laden schon gefiltert.
 */
export function letzterKontaktText(v) {
  if (!v.wirAm || !(ms(v.wirAm) >= ms(`${v.datum}T00:00:00`) + TAG_MS)) return null;
  const tag = new Date(v.wirAm).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' });
  if ((ms(v.kundeAm) ?? 0) > ms(v.wirAm)) return `Zuletzt von uns geschrieben am ${tag}, danach hat der Kunde geschrieben.`;
  return `Zuletzt von uns geschrieben am ${tag}, seitdem keine Rückmeldung.`;
}

export const NICHT_PRUEFBAR_GRUND = Object.freeze({
  nicht_geholt: 'seine E-Mail-Adresse wurde aus Lexware noch nicht geholt',
  abruf_fehler: 'seine E-Mail-Adresse ließ sich nicht aus Lexware holen',
  keine_adresse: 'in Lexware steht keine E-Mail-Adresse',
  adresse_neu: 'seine E-Mail-Adresse ist neu und wird erst beim nächsten Postfachabgleich gesucht',
  postfach_gestoert: 'das Postfach war beim letzten Abgleich nicht erreichbar',
  stand_alt: 'der letzte Postfachabgleich ist länger als einen Tag her',
  andere_adresse: 'eine Mail mit dieser Angebotsnummer kam von einer Adresse, die nicht in Lexware steht',
});

/**
 * Was wissen wir ueber die Antwort des Kunden? "Keine Rueckmeldung" steht nur da, wenn der Abgleich lief und die Adresse
 * kennt. Ohne Adresse "nicht pruefbar" mit Grund; ohne Abgleich nur das Alter. Ohne kontakt@ gilt die Aussage fuer verkauf@.
 * Der Laden liest immer die verkauf@-Fassung - so verraet der Satz nicht, ob kontakt@ mitgelesen wird.
 * @param {{ geprueft?: boolean, kontakt?: boolean }} o  Abgleich lief schon einmal / kontakt@ gelesen (nur Inhaber)
 */
export function rueckmeldungText(v, { geprueft = false, kontakt = false } = {}) {
  const seit = `Seit ${v.alterTage} ${v.alterTage === 1 ? 'Tag' : 'Tagen'}`;
  if (!geprueft) return `${seit} offen.`;
  const zuletzt = letzterKontaktText(v);
  if (v.nichtPruefbar) {
    const wir = zuletzt ? ` ${zuletzt.split(',')[0]}` : '';
    return `Nicht prüfbar, ob der Kunde geantwortet hat: ${NICHT_PRUEFBAR_GRUND[v.nichtPruefbar]}.${wir}`;
  }
  const satz = zuletzt || `${seit} keine Rückmeldung.`;
  return kontakt ? satz : satz.replace('keine Rückmeldung.', 'keine Rückmeldung in verkauf@.');
}

/** Warum ist der Kunde heute dran (Stufen "faellig" und "entscheiden")? "Nicht pruefbar" steht auch bei Wiedervorlage und zweitem Nachfassen. */
export function dranText(v, stand = {}) {
  const lage = stand.geprueft && v.nichtPruefbar ? ` ${rueckmeldungText(v, stand)}` : '';
  if (v.stufe === 'entscheiden') return `Über 60 Tage offen: ein letzter Anruf oder mit Grund abschließen.${stand.geprueft ? ` ${rueckmeldungText(v, stand)}` : ''}`;
  if (v.wiedervorlage) return `Wiedervorlage seit ${datumDe(v.wiedervorlage)}.${lage}`;
  if (v.alterTage >= ZWEITES_TAGE && v.status === 'angerufen') return `Zweites Nachfassen ist dran.${lage}`;
  return rueckmeldungText(v, stand);
}

/** Hinweis ueber der Liste: ohne E-Mail aus Lexware erkennt der Abgleich Antworten oft nicht. */
export function ohneAdresseText(abgleich) {
  const n = Number(abgleich?.ohneAdresse) || 0;
  if (!abgleich?.stand || !n) return null;
  return `Bei ${n === 1 ? 'einem Kunden' : `${n} Kunden`} fehlt die E-Mail-Adresse aus Lexware. Antworten an sie erkennt die Liste oft nicht – nach jedem Kontakt bitte „Gesprochen“ antippen.`;
}

/** Hinweis ueber der Liste: eine Mail von anderer Adresse ohne Nummer erkennt der Abgleich nicht (Pruefung PR 3528, P3). */
export function erkennungText(abgleich) {
  if (!abgleich?.stand) return null;
  return 'Die Liste erkennt Antworten nur von der Adresse aus Lexware oder mit der Angebotsnummer im Betreff. Andere Mails und Anrufe sieht sie nicht.';
}

/** Ein Vorgang = ein Lexware-Kontakt; ohne Kontakt-ID zaehlt der Name. */
export const vorgangSchluessel = z => (z.kontaktId ? `k:${z.kontaktId}` : `n:${String(z.kunde || z.id).trim().toLowerCase()}`);

/**
 * Zeilen (je Angebot, wie GET /api/angebote/lexware sie liefert) -> Vorgaenge je Kunde.
 * Kunde = Lexware-Kontakt; ohne Kontakt-ID zaehlt der Name. Zeilen mit `ausgeblendet` (erledigtGrund)
 * zaehlen nicht mit. Mailstand je Zeile (`kundeAm`, `kundeQuelle`, `wirAm`) kommt aus dem Postfach-Abgleich
 * (operations/lib/lexware-angebote-abgleich.mjs): nur Zeitpunkte, nie Betreff oder Inhalt.
 */
export function nachfassVorgaenge(zeilen = [], jetzt = new Date()) {
  const gruppen = new Map();
  for (const z of zeilen) {
    if (z.ausgeblendet) continue;
    const k = vorgangSchluessel(z);
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(z);
  }
  const vorgaenge = [];
  for (const [schluessel, liste] of gruppen) {
    const sortiert = [...liste].sort((a, b) => (Number(b.betrag) || 0) - (Number(a.betrag) || 0) || String(b.datum).localeCompare(String(a.datum)));
    const top = sortiert[0];
    let vermerk = vermerkeZusammen(liste);
    const neuestesAngebot = liste.map(z => z.datum).filter(Boolean).sort().at(-1);
    // Ein Abschluss ("Abgesagt", "Beauftragt" ...) gilt nur fuer die Angebote, die es damals gab: ist danach ein
    // neues Angebot fuer denselben Kunden entstanden, ist der Vorgang wieder offen (Pruefung 23.12., P2-1).
    // Am selben Tag entscheidet die hoehere Angebotsnummer (zweite Pruefung 23.12.: Absage und neues Angebot am selben Tag).
    const abschlussTag = vermerk?.aktualisiertAm && ms(vermerk.aktualisiertAm) !== null ? berlinTag(new Date(ms(vermerk.aktualisiertAm))) : null;
    const nr = x => Number(String(agSchluessel(x?.nummer) || '').replace(/\D/g, '')) || 0;
    const abschlussNr = nr(liste.find(z => z.id === vermerk?.statusZeile));
    const spaeter = z => z.datum > abschlussTag || (z.datum === abschlussTag && z.id !== vermerk?.statusZeile && nr(z) > abschlussNr);
    if (vermerk && ABGESCHLOSSEN.has(vermerk.status) && abschlussTag && liste.some(spaeter)) {
      vermerk = { ...vermerk, status: 'offen', absagegrund: null };
    }
    // Kunde wartet auf uns: seine juengste Mail ist juenger als alles, was von uns kam - unsere Mails,
    // das neueste Angebot (sein Datum, 0 Uhr) und unser letzter Vermerk mit Kontakt.
    const kunde = liste.filter(z => z.kundeAm).sort((a, b) => (ms(b.kundeAm) ?? 0) - (ms(a.kundeAm) ?? 0))[0] || null;
    const wir = Math.max(ms(spaetestes(liste.map(z => z.wirAm))) ?? 0, ms(neuestesAngebot ? `${neuestesAngebot}T00:00:00` : null) ?? 0, ms(vermerk?.kontaktAm) ?? 0);
    const wartetAufUns = Boolean(kunde && (ms(kunde.kundeAm) ?? 0) > wir);
    const kundeGemeldet = Boolean(kunde && (ms(kunde.kundeAm) ?? 0) >= (ms(`${top.datum}T00:00:00`) ?? Infinity));
    const betrag = Number(top.betrag) || 0;
    const chance = chanceVon({ alterTage: top.alterTage, betrag, kundeGemeldet, wartetAufUns });
    const status = vermerk?.status || 'offen';
    vorgaenge.push({
      schluessel, id: top.id, nummer: top.nummer, kunde: top.kunde || '', datum: top.datum, alterTage: top.alterTage,
      // Genauer Betrag brutto wie im Angebot - auch fuer Mitarbeiter (Inhaber 23.12.2026: "der Laden sieht auch die Summen").
      betrag, waehrung: top.waehrung || 'EUR',
      weitere: sortiert.slice(1).map(z => z.nummer),
      telefon: top.telefon || null, email: top.email || null, nichtPruefbar: sortiert.map(z => z.nichtPruefbar).find(Boolean) || null, url: top.url || null,
      status, vermerkVon: vermerk?.aktualisiertVon || null, vermerkAm: vermerk?.aktualisiertAm || null,
      notiz: vermerk?.notiz || null, wiedervorlage: vermerk?.wiedervorlage || null, zustaendig: vermerk?.zustaendig || null,
      absagegrund: status === 'abgesagt' ? (vermerk?.absagegrund || null) : null,
      // Nur "dass und wann"; die Quelle nennt der Server nur fuer verkauf@ (und dem Inhaber).
      wirAm: spaetestes(liste.map(z => z.wirAm)),
      kundeAm: kunde?.kundeAm || null, kundeQuelle: kunde?.kundeQuelle || null, wartetAufUns,
      // Waere ausgeblendet (Termin, Variante, Rechnung), aber der Kunde schrieb danach: Grund als Hinweis.
      hinweis: liste.map(z => z.erledigtHinweis).find(Boolean) || null,
      chance, nutzen: Math.round(betrag * CHANCE_GEWICHT[chance]),
      stufe: nachfassStufe({ alterTage: top.alterTage, datum: top.datum, vermerk, wartetAufUns, jetzt }),
    });
  }
  return vorgaenge.sort(vorgangReihe);
}

/**
 * Die hoechstens fuenf Karten "Heute anrufen": zuerst wer auf uns wartet, dann die faelligen nach Nutzen.
 * `rest` sind die uebrigen faelligen (eingeklappt darunter).
 */
export function heuteAnrufen(vorgaenge = []) {
  const dran = vorgaenge.filter(v => v.stufe === 'wartet_auf_uns' || v.stufe === 'faellig').sort(vorgangReihe);
  return { karten: dran.slice(0, HEUTE_ANRUFEN_MAX), rest: dran.slice(HEUTE_ANRUFEN_MAX) };
}

/**
 * Zahl "Nachfassen faellig" fuer Heute oder die Laden-Ansicht (noch nicht eingehaengt):
 * Antwort von GET /api/angebote/lexware -> { faellig, entscheiden } oder null, solange
 * nichts geladen ist oder die Rolle die Angebote nicht sehen darf (403 = nicht verfuegbar).
 */
export function nachfassFaelligZahl(antwort) {
  if (!antwort?.verfuegbar || antwort.fehler || !Array.isArray(antwort.vorgaenge)) return null;
  const n = stufe => antwort.vorgaenge.filter(v => v.stufe === stufe).length;
  return { faellig: n('faellig') + n('wartet_auf_uns'), wartetAufUns: n('wartet_auf_uns'), entscheiden: n('entscheiden') };
}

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
