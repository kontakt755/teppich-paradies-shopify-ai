/**
 * Rechnungspruefer im Control Center (Benutzer 24.11.2026, fester Betrieb seit 22.12.2026, Werkbank w-414): aus den Ergebnissen
 * von operations/scripts/rechnungen-pruefen.mjs die roten Zeilen fuer "Heute" und die Ansicht Laden, die
 * Wochenzeile "geprueft / passt / offen" als Lebenszeichen und die Texte (Mail an verkauf@, Entwurf fuer den
 * Lieferanten zum Kopieren). Reine Funktionen ohne DOM, ohne Dateien - Server, Browser und Tests nutzen sie gleich.
 *
 * Einkaufspreise duerfen hier auch die Mitarbeiter sehen (Benutzer 24.11.2026); der Server ruft `rechnungsStand`
 * deshalb mit `mitBetraegen`. Ohne die Option nennt eine Abweichung nur Position und Art.
 */
import { tageSeit, alterText, tonNachAlter, FRISTEN } from './todos.mjs';

const TAG_MS = 86400000;
/** Der Pruefer laeuft freitags; nach so vielen Tagen ohne Lauf stimmt etwas nicht. */
export const LEBENSZEICHEN_TAGE = 8;
/** Nicht pruefbare Rechnungen stehen so lange zum Ansehen da. */
export const ANSEHEN_TAGE = 14;

const eur = n => `${Number(n).toFixed(2).replace('.', ',')} €`;
const zahl = n => String(Math.round(Number(n) * 1000) / 1000).replace('.', ',');
const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
// Zuschlag laut AB-Hinweis ist keine bestaetigte Ueberberechnung und zaehlt nicht mit.
const summe = e => Math.round((e.abweichungen || []).filter(a => a.art !== 'zuschlag-hinweis').reduce((s, a) => s + (Number(a.differenz) || 0), 0) * 100) / 100;

/** Eine Abweichung in einem Satz; ohne Betraege nur, was abweicht. */
export function abweichungText(a, { mitBetraegen = false } = {}) {
  const p = `${a.vorgang ? `Vorgang ${a.vorgang}, ` : ''}„${a.position}“`;
  const plus = mitBetraegen && a.differenz > 0 ? ` – ${eur(a.differenz)} mehr` : '';
  if (a.art === 'preis') return mitBetraegen ? `${p}: ${eur(a.ab)} laut AB, ${eur(a.rechnung)} auf der Rechnung (je Einheit)${plus}` : `${p}: Preis höher als in der AB`;
  if (a.art === 'zuschlag-hinweis') return mitBetraegen ? `${p}: Zuschlag laut AB-Hinweis, bitte ansehen (${eur(a.ab)} laut AB, ${eur(a.rechnung)} mit Zuschlag auf der Rechnung)` : `${p}: Zuschlag laut AB-Hinweis, bitte ansehen`;
  if (a.art === 'menge') return mitBetraegen ? `${p}: ${zahl(a.rechnung)} berechnet, ${zahl(a.ab)} bestätigt${plus}` : `${p}: mehr berechnet als in der AB bestätigt`;
  if (a.art === 'zuschlag') return mitBetraegen ? `${p} steht nicht in der AB${plus}` : `${p} steht nicht in der AB`;
  if (a.art === 'zuschlag-betrag') return mitBetraegen ? `${p}: ${eur(a.rechnung)} berechnet, ${eur(a.ab)} laut AB${plus}` : `${p}: höher als in der AB`;
  if (a.art === 'doppelt') return `${p}: schon auf Rechnung ${(a.frueher || []).join(', ')} berechnet, zusammen mehr als in der AB${plus}`;
  if (a.art === 'prozent') return mitBetraegen ? `${p}: ${zahl(a.rechnung)} % statt ${zahl(a.ab)} % laut AB${plus}` : `${p}: anderer Prozentsatz als in der AB`;
  if (a.art === 'satz') return mitBetraegen ? `${p}: ${eur(a.rechnung)} je Meter berechnet, vereinbart ${eur(a.ab)}${plus}` : `${p}: höherer Satz als vereinbart`;
  if (a.art === 'rabatt') return mitBetraegen ? `Rabatt ${p}: ${zahl(a.ab)} % laut AB, auf der Rechnung ${a.rechnung ? `${zahl(a.rechnung)} %` : 'keiner'}${plus}` : `Rabatt ${p} aus der AB fehlt oder ist kleiner`;
  return `${p} weicht ab`;
}

/** Ohne Einkaufspreise: fuer alle ausser dem Inhaber und fuer die Ansicht Laden. `berechnet` (Betraege je Position) bleibt immer in der Ablage. */
export function ohneBetraege({ brutto, berechnet, abweichungen = [], gutschriften, ungeprueft, ...rest }) {
  return {
    ...rest,
    abweichungen: abweichungen.map(({ position, art, vorgang, frueher }) => ({ position, art, ...(vorgang ? { vorgang } : {}), ...(frueher ? { frueher } : {}) })),
    ...(gutschriften ? { gutschriften: gutschriften.map(({ schluessel, nummer }) => ({ schluessel, nummer })) } : {}),
    ...(ungeprueft ? { ungeprueft: ungeprueft.map(({ vorgang }) => ({ vorgang })) } : {}),
  };
}

const titel = e => `Rechnung${e.nummer ? ` ${e.nummer}` : ''} von ${e.anbieter || 'Lieferant'}`;
/** Wogegen geprueft wurde: die AB, beim Kettler der vereinbarte Satz je Meter (quelle "satz"). */
const bezug = e => (e.quelle === 'satz' ? 'vom vereinbarten Satz' : 'von der AB');
/** Angehaengte Gutschriften (rechnungen-pruefen.mjs): " · Gutschrift 4711 (12,00 €) liegt vor". */
const gutschriftText = (e, mitBetraegen) => (e.gutschriften || []).map(g => ` · Gutschrift${g.nummer ? ` ${g.nummer}` : ''}${mitBetraegen && g.brutto ? ` (${eur(g.brutto)} brutto)` : ''} liegt vor`).join('');
/** Was an einer Rechnung mit Abweichung nicht geprueft ist: weitere Vorgaenge/Zeilen und kleine Vorgaenge ohne AB. */
const restText = e => `${e.teilweise ? ' · Rest der Rechnung nicht vollständig geprüft' : ''}${e.ungeprueft?.length ? ` · ${mehrzahl(e.ungeprueft.length, 'kleiner Vorgang', 'kleine Vorgänge')} ohne AB nicht geprüft` : ''}${e.zeilenUngeprueft?.length ? ` · ${mehrzahl(e.zeilenUngeprueft.length, 'weitere Zeile', 'weitere Zeilen')} nicht geprüft` : ''}`;

/** Ablageschluessel fuer "Erledigt"/"Gesehen": kommt spaeter eine Abweichung dazu (`nachtrag`), ist die Zeile wieder offen. */
const gesehenSchluessel = e => `rechnung:${e.schluessel}${e.ergebnis === 'abweichung' && e.nachtrag ? `N${e.nachtrag}` : ''}`;

/**
 * Stand fuer die Anzeige.
 * @param {{rechnungen?: object, laeufe?: object[]}} ablage  rechnungspruefung/ergebnisse.json
 * @param {{jetzt?: Date, gesehen?: object, mitBetraegen?: boolean}} o  gesehen: Laden-Ablage ("rechnung:<schluessel>")
 */
export function rechnungsStand({ rechnungen = {}, laeufe = [] } = {}, { jetzt = new Date(), gesehen = {}, mitBetraegen = false } = {}) {
  const alle = Object.values(rechnungen).sort((a, b) => String(a.eingang).localeCompare(String(b.eingang)));
  // "nicht_verglichen" (nur kleine Vorgaenge ohne AB, unter der Grenze) ist keine Aufgabe, zaehlt aber auch nie als "passt".
  const offen = e => !['passt', 'nicht_verglichen'].includes(e.ergebnis) && !gesehen[gesehenSchluessel(e)];
  // Die Woche zaehlt ab der Pruefung: was kurz nach einem Lauf eingeht, ist beim naechsten schon fast 7 Tage alt.
  const woche = alle.filter(e => Math.max(Date.parse(e.eingang), Date.parse(e.geprueftAm) || 0) >= jetzt.getTime() - 7 * TAG_MS);
  const zeile = ({ berechnet, ...e }) => (mitBetraegen ? { ...e, entwurf: lieferantEntwurf(e) } : ohneBetraege(e));
  // "Passt" mit Luecke: kleine Vorgaenge ohne AB (Einstellung ohneAbBis) oder Zeilen, fuer die der Kettelsatz nicht
  // gilt - die Wochenzeile nennt sie je Rechnung. Ebenso die Rechnungen, an denen gar nichts verglichen ist.
  const luecke = e => ({ nummer: e.nummer ?? null, vorgaenge: e.ungeprueft.length, ...(mitBetraegen ? { netto: Math.round(e.ungeprueft.reduce((x, u) => x + u.netto, 0) * 100) / 100 } : {}) });
  const luecken = woche.filter(e => e.ergebnis === 'passt' && e.ungeprueft?.length).map(luecke);
  const nichtVerglichen = woche.filter(e => e.ergebnis === 'nicht_verglichen').map(luecke);
  const zeilen = woche.filter(e => e.ergebnis === 'passt' && e.zeilenUngeprueft?.length).map(e => ({ nummer: e.nummer ?? null, zeilen: e.zeilenUngeprueft.length }));
  const spaeteAb = woche.filter(e => e.ergebnis === 'passt' && e.spaeteAb?.length).map(e => ({ nummer: e.nummer ?? null, vorgaenge: e.spaeteAb.length }));
  // "offen" in der Wochenzeile zaehlt genau die Zeilen, die auch zu sehen sind - auch aeltere als 7 Tage.
  const abweichungen = alle.filter(e => e.ergebnis === 'abweichung' && offen(e));
  const nichtPruefbar = alle.filter(e => e.ergebnis === 'nicht_pruefbar' && offen(e) && Date.parse(e.eingang) >= jetzt.getTime() - ANSEHEN_TAGE * TAG_MS);
  const sichtbar = [...abweichungen, ...nichtPruefbar];
  const aelter = sichtbar.filter(e => !woche.includes(e)).length;
  const { kettlerHinweis, vorgangHinweis } = laeufe.at(-1) || {};
  const hinweis = [vorgangHinweis, kettlerHinweis].filter(Boolean).join('. ');
  return {
    letzterLauf: laeufe.at(-1)?.am || null,
    woche: { geprueft: woche.length, passt: woche.filter(e => e.ergebnis === 'passt').length, offen: sichtbar.length, ...(aelter ? { offenAelter: aelter } : {}), ...(luecken.length ? { ungeprueft: luecken } : {}), ...(nichtVerglichen.length ? { nichtVerglichen } : {}), ...(zeilen.length ? { zeilenUngeprueft: zeilen } : {}), ...(spaeteAb.length ? { spaeteAb } : {}) },
    ...(hinweis ? { hinweis } : {}), ...(vorgangHinweis ? { vorgangHinweis } : {}),
    abweichungen: abweichungen.map(zeile),
    nichtPruefbar: nichtPruefbar.map(ohneBetraege),
  };
}

/** "Rechnungsprüfung, letzte 7 Tage: 6 geprüft · 4 passt · 2 offen" - und ob der Lauf ausbleibt. */
export function wochenZeile(stand, { jetzt = new Date() } = {}) {
  if (!stand?.letzterLauf) return { text: 'Rechnungsprüfung: noch kein Lauf (läuft freitags mit dem Rechnungsarchiv).', ton: '' };
  const w = stand.woche;
  const tage = tageSeit(stand.letzterLauf, jetzt);
  const alt = tage > LEBENSZEICHEN_TAGE;
  const rechnung = u => `Rechnung ${u.nummer || 'ohne Nummer'}`;
  const nenne = u => `${rechnung(u)} (${mehrzahl(u.vorgaenge, 'Vorgang', 'Vorgänge')}${u.netto !== undefined ? `, ${eur(u.netto)} netto` : ''})`;
  const luecken = (w.ungeprueft || []).map(nenne);
  const nichtVerglichen = (w.nichtVerglichen || []).map(nenne);
  const zeilen = (w.zeilenUngeprueft || []).map(u => `${rechnung(u)} (${mehrzahl(u.zeilen, 'weitere Zeile', 'weitere Zeilen')})`);
  const spaet = (w.spaeteAb || []).map(nenne);
  return {
    text: `Rechnungsprüfung, letzte 7 Tage: ${w.geprueft} geprüft · ${w.passt} passt${nichtVerglichen.length ? ` · ${nichtVerglichen.length} nicht verglichen, unter Grenze` : ''} · ${w.offen} offen${w.offenAelter ? ` (${w.offenAelter} davon älter)` : ''}${alt ? ` – letzter Lauf ${alterText(tage)} her` : ''}${luecken.length ? `. „Passt“ mit kleinen Vorgängen ohne AB, die nicht geprüft sind: ${luecken.join(', ')}` : ''}${nichtVerglichen.length ? `. Nicht verglichen (nur kleine Vorgänge ohne AB): ${nichtVerglichen.join(', ')}` : ''}${zeilen.length ? `. „Passt“ nur für die Kettelzeilen, Rest nicht geprüft: ${zeilen.join(', ')}` : ''}${spaet.length ? `. AB kam erst nach der Rechnung: ${spaet.join(', ')}` : ''}${stand.hinweis ? `. ${stand.hinweis}` : ''}`,
    ton: alt || w.offen || stand.hinweis ? 'warn' : '',
  };
}

/**
 * Zeilen fuer "Zu tun" in der Ansicht Laden: je Rechnung mit Abweichung eine rote Zeile (`rot`) mit "Erledigt".
 * Die Farbstufe der Plakette und "Liegt zu lange" folgen der Frist einer Laden-Aufgabe, nicht dem Rot der Zeile.
 */
export function rechnungLadenZeilen(stand, { jetzt = new Date() } = {}) {
  return (stand?.abweichungen || []).map((e) => {
    const alterTage = tageSeit(e.eingang, jetzt);
    return {
      schluessel: gesehenSchluessel({ ergebnis: 'abweichung', ...e }), art: 'Rechnung prüfen', von: e.anbieter || null, seit: e.eingang, alterTage, alter: alterText(alterTage),
      ton: tonNachAlter(alterTage, ...FRISTEN.laden_aufgabe), rot: true,
      text: `${titel(e)}: ${mehrzahl(e.abweichungen.length, 'Abweichung', 'Abweichungen')} ${e.quelle === 'satz' ? 'zum vereinbarten Satz' : 'zur Auftragsbestätigung'}`,
      hinweis: `${e.abweichungen.map(a => abweichungText(a, { mitBetraegen: Boolean(e.entwurf) })).join(' · ')}${e.entwurf && summe(e) > 0 ? ` · zusammen ${eur(summe(e))} zu viel` : ''}${gutschriftText(e, Boolean(e.entwurf))}${restText(e)}. ${e.quelle === 'satz' ? 'Rechnung gegen die Zusage legen' : 'Rechnung und AB nebeneinanderlegen'}; stimmt die Rechnung nicht, Lieferant bzw. Vertreter anrufen.`,
      erledigen: true,
    };
  });
}

/** To-dos fuer "Heute": rot je Abweichung, eine ruhige Sammelzeile fuer nicht pruefbare, Warnung bei ausbleibendem Lauf. */
export function rechnungTodos(stand, { jetzt = new Date(), href = '#/laden' } = {}) {
  if (!stand) return [];
  const todos = (stand.abweichungen || []).map(e => ({
    id: `rechnung-${e.schluessel}`, art: 'rechnung_abweichung', bereich: 'laden', ton: 'crit', zuerst: true, alterTage: tageSeit(e.eingang, jetzt),
    titel: `${titel(e)} weicht ${bezug(e)} ab`,
    kontext: `${e.abweichungen.map(a => abweichungText(a, { mitBetraegen: Boolean(e.entwurf) })).join(' · ')}${e.entwurf && summe(e) > 0 ? ` · zusammen ${eur(summe(e))} zu viel` : ''}${gutschriftText(e, Boolean(e.entwurf))}${restText(e)}`,
    // Der Entwurf kommt nur beim Inhaber an; die anderen sehen die Zeile in der Ansicht Laden.
    knopf: e.entwurf ? { text: 'Text für den Lieferanten', vertreter: `rechnung-${e.schluessel}` } : { text: 'Ansehen', href },
  }));
  const n = (stand.nichtPruefbar || []).length;
  if (n) {
    todos.push({
      id: 'rechnungen-nicht-pruefbar', art: 'rechnung_nicht_pruefbar', bereich: 'laden', ton: '',
      alterTage: Math.max(...stand.nichtPruefbar.map(e => tageSeit(e.eingang, jetzt) ?? 0)),
      titel: `${mehrzahl(n, 'Rechnung', 'Rechnungen')} nicht automatisch prüfbar – bitte ansehen`,
      kontext: stand.nichtPruefbar.slice(0, 3).map(e => `${e.anbieter}: ${e.grund}`).join(' · ') + (n > 3 ? ' …' : ''),
      knopf: { text: 'Ansehen', href },
    });
  }
  if (stand.vorgangHinweis) {
    todos.push({ id: 'rechnungen-einstellung', art: 'rechnung_lauf', bereich: 'laden', ton: 'warn', alterTage: 0, titel: 'Rechnungsprüfung: Einstellung prüfen', kontext: stand.vorgangHinweis, knopf: { text: 'Ansehen', href } });
  }
  const w = wochenZeile(stand, { jetzt });
  if (stand.letzterLauf && tageSeit(stand.letzterLauf, jetzt) > LEBENSZEICHEN_TAGE) {
    todos.push({ id: 'rechnungen-lauf', art: 'rechnung_lauf', bereich: 'laden', ton: 'warn', alterTage: tageSeit(stand.letzterLauf, jetzt), titel: 'Rechnungsprüfung läuft nicht', kontext: `${w.text}. Läuft freitags mit dem Rechnungsarchiv (Dienst Sammeldatei).`, knopf: { text: 'Ansehen', href } });
  }
  return todos;
}

/** Mail an verkauf@ (nur mit eingeschaltetem Schalter, siehe operations/scripts/rechnungen-pruefen.mjs), mit Betraegen. */
export function rechnungMail(e) {
  const zeilen = liste => liste.map(a => `- ${abweichungText(a, { mitBetraegen: true })}`);
  const neu = e.gemeldetVorher ? e.abweichungen.filter(a => a.neu) : [];
  const bekannt = e.abweichungen.filter(a => !neu.includes(a));
  const rest = [...(e.ohneAb || []).map(v => `Vorgang ${v}: noch keine AB`), ...(e.vorgaengeOffen || []), ...(e.ungeprueft || []).map(u => `Vorgang ${u.vorgang}: kleiner Betrag, keine AB`)];
  return {
    betreff: neu.length ? `Nachtrag – Rechnung prüfen: ${titel(e)}, weitere Abweichung von der AB` : `Rechnung prüfen: ${titel(e)} weicht von der AB ab`,
    text: [
      'Hallo,', '',
      ...(neu.length ? [`zur ${titel(e)} kam schon eine Meldung. Inzwischen ist mehr davon geprüft, neu dazugekommen ist:`, '', ...zeilen(neu),
        ...(bekannt.length ? ['', 'Schon gemeldet:', ...zeilen(bekannt)] : [])]
        : [`die automatische Prüfung hat bei der ${titel(e)} Abweichungen zur Auftragsbestätigung gefunden:`, '', ...zeilen(e.abweichungen)]),
      ...(summe(e) > 0 ? [`Zusammen ${eur(summe(e))} netto zu viel.`] : []), '',
      ...(rest.length ? ['Noch nicht geprüft ist der Rest dieser Rechnung:', ...rest.map(x => `- ${x}`), 'Kommt eine lesbare AB innerhalb von 14 Tagen nach der Rechnung, prüft der nächste Lauf danach auch diesen Rest. Findet er dabei eine weitere Abweichung, kommt eine neue Mail. Eine spätere AB bitte selbst mit der Rechnung vergleichen.', ''] : []),
      'Bitte Rechnung und AB nebeneinanderlegen. Stimmt die Rechnung nicht, den Lieferanten bzw. Vertreter anrufen.',
      'Ein Textvorschlag für den Lieferanten steht im Control Center auf „Heute“ („Text für den Lieferanten“).',
      'Erledigt wird die Zeile im Control Center unter Laden („Erledigt“).', '',
      '(Automatische Nachricht der Rechnungsprüfung)',
    ].join('\n'),
  };
}

/** Entwurf an den Lieferanten bzw. Vertreter zum Kopieren - gesendet wird von Hand, nie automatisch. */
export function lieferantEntwurf(e) {
  const s = summe(e);
  const nurHinweis = (e.abweichungen || []).length > 0 && e.abweichungen.every(a => a.art === 'zuschlag-hinweis');
  return {
    an: null,
    betreff: `Ihre Rechnung${e.nummer ? ` ${e.nummer}` : ''}: Abweichung ${e.quelle === 'satz' ? 'zum vereinbarten Preis' : 'zur Auftragsbestätigung'}`,
    text: [
      'Guten Tag,', '',
      `in Ihrer Rechnung${e.nummer ? ` ${e.nummer}` : ''} weichen folgende Positionen ${e.quelle === 'satz' ? 'vom vereinbarten Preis' : 'von Ihrer Auftragsbestätigung'} ab:`, '',
      ...e.abweichungen.map(a => `- ${abweichungText(a, { mitBetraegen: true })}`), '',
      nurHinweis ? 'Können Sie uns bitte bestätigen, in welcher Höhe der Zuschlag gilt und wo er in der Auftragsbestätigung steht?'
        : `Können Sie das bitte prüfen und uns eine korrigierte Rechnung oder eine Gutschrift${s > 0 ? ` über ${eur(s)} netto` : ''} schicken?`, '',
      'Vielen Dank und freundliche Grüße',
      'Teppich Paradies Oranienburg',
    ].join('\n'),
  };
}
