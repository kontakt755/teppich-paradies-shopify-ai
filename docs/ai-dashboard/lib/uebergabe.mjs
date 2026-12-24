/**
 * "Seit gestern" und Feierabend-Uebergabe (23.12.2026). Reine Funktionen ohne DOM, laufen im Server
 * (scripts/dashboard-api.mjs ladenUebersicht) und in den Tests.
 *
 * Nichts wird hier neu erfasst: die Zeilen kommen aus den Quellen, die die Laden-Ansicht schon liest
 * (Laden-Zeilen aus lib/laden.mjs, Bestellmodell, Rueckrufe, Service-Anfragen, Betriebsprotokoll). Die
 * Uebergabe selbst liegt als Eintrag der Art "Übergabe" in laden-aufgaben.json (operations/lib/laden.mjs).
 *
 * Reihenfolge "Seit gestern" (Auftrag 23.12.): offene Uebergabe zuerst, dann zahlende Online-Warenkunden,
 * dann was seitdem rot wurde, neue Rueckrufe und Anfragen, heute Faelliges, zuletzt unbezahlte Ware und
 * Muster (eine Sammelzeile). Hoechstens SEIT_GESTERN_MAX Zeilen, der Rest als Zahl.
 */
import { tageSeit, rueckrufFaellig, alsTag } from './todos.mjs';
import { werktageSeit } from './beschaffung.mjs';
import { serviceOffen, istTestanfrage, LEISTUNG_LABEL } from './serviceanfragen.mjs';

export const SEIT_GESTERN_MAX = 5;
/** Ohne Uebergabe gilt "seit gestern": 24 Stunden, montags ab Samstag (sonntags ist zu). */
export const UEBERGABE_ALT_TAGE = 4;
const BEZAHLT = ['PAID', 'PARTIALLY_REFUNDED'];
const kurz = (s, n = 110) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/** Ab wann zaehlt "neu"? Die letzte Uebergabe, wenn sie nicht aelter als ein paar Tage ist - sonst gestern um diese Zeit. */
export function seitWann(letzteUebergabe, jetzt = new Date()) {
  const t = letzteUebergabe ? new Date(letzteUebergabe) : null;
  if (t && !Number.isNaN(t.getTime()) && t <= jetzt && jetzt - t < UEBERGABE_ALT_TAGE * 864e5) return { seit: t, durchUebergabe: true };
  const tage = jetzt.getDay() === 1 ? 2 : 1; // Montag: ab Samstag
  return { seit: new Date(jetzt.getTime() - tage * 864e5), durchUebergabe: false };
}

const bestellLink = a => `#/kunden?${new URLSearchParams({ tab: 'bestellungen', bfilter: 'alle', bq: a.name || String(a.id) })}`;
const rueckrufLink = r => `#/kunden?${new URLSearchParams({ tab: 'rueckrufe', auftrag: String(r.orderId), von: 'laden' })}`;

/** Ist die Zeile erst seit `seit` rot? Laden-Zeilen tragen rotAb (Tage), Mails werden ab einem Werktag rot. */
function neuRot(z, seit, jetzt) {
  if (z.ton !== 'crit' || z.zustaendig) return false;
  if (z.schluessel?.startsWith('mail:')) {
    const damals = werktageSeit(z.seit, seit);
    return damals === null || damals < 1;
  }
  if (!Number.isFinite(z.rotAb)) return false;
  // Alter der Zeile zum Zeitpunkt `seit` - so wie lib/laden.mjs es damals gerechnet haette.
  const damals = z.seit ? tageSeit(z.seit, seit) : Number.isFinite(z.alterTage) ? z.alterTage - Math.floor((jetzt - seit) / 864e5) : null;
  return damals !== null && (new Date(z.seit || 0) > seit || damals < z.rotAb);
}

/**
 * @param {object} q
 * @param {object[]} q.uebergaben   offene Uebergaben (operations/lib/laden.mjs uebergaben().offen)
 * @param {Date}     q.seit         ab wann "neu" gilt (seitWann)
 * @param {object[]} q.zeilen       Laden-Zeilen (Zu tun und Mails) mit zustaendig, ton, rotAb
 * @param {object[]} q.auftraege    Bestellmodell
 * @param {object[]} q.rueckrufe    /api/kunden/rueckrufe -> zeilen
 * @param {object[]} q.anfragen     Service-Anfragen
 * @returns {{ zeilen: object[], weitere: number }}
 */
export function seitGestern({ uebergaben = [], seit, zeilen = [], auftraege = [], rueckrufe = [], anfragen = [] } = {}, { jetzt = new Date() } = {}) {
  const ab = seit instanceof Date ? seit : new Date(seit);
  const neu = d => { const t = new Date(d || '').getTime(); return Number.isFinite(t) && t >= ab.getTime() && t <= jetzt.getTime(); };
  const raus = [];
  for (const u of uebergaben) raus.push({ art: 'uebergabe', id: u.id, tag: u.tag, teile: u.teile });

  const bestellungen = auftraege.filter(a => !a.testbestellung && !a.storniert && neu(a.datum))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const ware = a => (a.positionen || []).some(p => !p.istMuster);
  const zeileBestellung = (a, kontext) => ({
    art: 'bestellung', ton: '', href: bestellLink(a),
    titel: `Neue Bestellung ${a.name || ''}${a.details?.kunde?.name ? ` · ${a.details.kunde.name}` : ''}`.trim(), kontext,
  });
  // Zahlende Warenkunden zuerst (Inhaber 22.10.2026, gilt auch hier).
  for (const a of bestellungen.filter(a => ware(a) && BEZAHLT.includes(String(a.bezahlt)))) raus.push(zeileBestellung(a, 'bezahlt · Ware'));

  const gesehen = new Set();
  for (const z of zeilen.filter(z => neuRot(z, ab, jetzt))) {
    gesehen.add(z.schluessel);
    raus.push({ art: 'rot', ton: 'crit', href: z.href || '#/laden', titel: `Jetzt rot: ${kurz([z.art, z.von].filter(Boolean).join(' · '), 60)}`, kontext: kurz(z.text) });
  }
  const heute = alsTag(jetzt);
  for (const r of rueckrufe.filter(r => rueckrufFaellig(r, heute) && neu(r.datum))) {
    gesehen.add(`rueckruf:${r.orderId}`);
    raus.push({ art: 'rueckruf', ton: 'warn', href: rueckrufLink(r), titel: `Neuer Rückruf: ${r.kundenname && r.kundenname !== '–' ? r.kundenname : 'Kunde'}`, kontext: kurz(r.thema || 'Rückruf') });
  }
  for (const e of anfragen.filter(e => serviceOffen(e) && !istTestanfrage(e) && e.status === 'neu' && neu(e.erstelltAm || (e.datum ? `${e.datum}T12:00:00` : null)))) {
    raus.push({ art: 'anfrage', ton: 'warn', href: '#/kunden?tab=service', titel: `Neue Anfrage: ${kurz([e.name, e.plz].filter(Boolean).join(', ') || 'ohne Namen', 60)}`, kontext: kurz(e.anliegen || LEISTUNG_LABEL[e.leistung] || 'Verlegeservice') });
  }
  for (const r of rueckrufe.filter(r => r.status !== 'erledigt' && !r.testbestellung && r.wiedervorlage === heute && !gesehen.has(`rueckruf:${r.orderId}`))) {
    raus.push({ art: 'faellig', ton: 'warn', href: rueckrufLink(r), titel: `Heute zurückrufen: ${r.kundenname && r.kundenname !== '–' ? r.kundenname : 'Kunde'}`, kontext: kurz(r.thema || 'Wiedervorlage heute') });
  }
  for (const a of bestellungen.filter(a => ware(a) && !BEZAHLT.includes(String(a.bezahlt)))) raus.push(zeileBestellung(a, 'noch nicht bezahlt'));
  const muster = bestellungen.filter(a => !ware(a));
  if (muster.length) raus.push({ art: 'muster', ton: '', href: '#/kunden?tab=muster', titel: mehrzahl(muster.length, 'neue Musterbestellung', 'neue Musterbestellungen'), kontext: 'gehen über die Packstation' });

  return { zeilen: raus.slice(0, SEIT_GESTERN_MAX), weitere: Math.max(0, raus.length - SEIT_GESTERN_MAX) };
}

/**
 * Was heute erledigt wurde, aus dem Betriebsprotokoll des Dienstes (control-center-audit.jsonl): je Art eine
 * Zeile mit Zahl und Namen. Nur Aktionen, die ein Mitarbeiter versteht; der Rest wird "weitere Schritte".
 */
export const ERLEDIGT_LABEL = Object.freeze({
  auftragsstatus: 'Bestellschritte gesetzt', auftragsschritt: 'Bestellschritte gesetzt', 'bestellt-laut-ab': 'Bestellschritte gesetzt',
  'auftragsstatus-kunde-fertig': 'Bestellungen abgeschlossen', selbstversand: 'Zugeschnitten oder gepackt',
  'versand-shopify': 'Versand gebucht', rueckruf: 'Rückrufe bearbeitet', 'muster-anruf': 'Kunden nach Produkt gefragt',
  'nachfassen-einzeln': 'Muster nachgefasst', 'laden-aufgabe-erledigt': 'Laden-Aufgaben erledigt', 'laden-telefonisch': 'Mails und Hinweise erledigt',
  'laden-aufgabe': 'Laden-Aufgaben angelegt', 'liefertermin-mail': 'Liefertermine mitgeteilt', 'liefertermin-absprache': 'Liefertermine abgesprochen',
  'musterlager-abgang': 'Muster aus dem Lager genommen', 'lexware-nachfassen': 'Angebote nachgefasst', 'avis-mail': 'Lieferavis verschickt',
  'storno-erledigt': 'Stornos vom Lieferanten erledigt',
});
/** Nicht als Arbeit zaehlen: Lesen, Uebernehmen, Uebergeben selbst. */
const OHNE = new Set(['laden-zustaendig', 'laden-uebergabe', 'laden-uebergabe-gelesen', 'aktualisierung-start']);

export function erledigtHeute(eintraege = [], { jetzt = new Date() } = {}) {
  const heute = alsTag(jetzt);
  const je = new Map();
  let weitere = 0;
  for (const e of eintraege) {
    if (!e?.at || alsTag(new Date(e.at)) !== heute || OHNE.has(e.action)) continue;
    const label = ERLEDIGT_LABEL[e.action];
    if (!label) { weitere += 1; continue; }
    const g = je.get(label) || { n: 0, wer: new Set() };
    g.n += 1;
    if (e.actor && e.actor !== 'unbekannt') g.wer.add(String(e.actor).slice(0, 30));
    je.set(label, g);
  }
  const zeilen = [...je].sort((a, b) => b[1].n - a[1].n).map(([label, g]) => `${label}: ${g.n}${g.wer.size ? ` (${[...g.wer].join(', ')})` : ''}`);
  if (weitere) zeilen.push(`${mehrzahl(weitere, 'weiterer Schritt', 'weitere Schritte')} im Control Center`);
  return zeilen;
}

/** Momentaufnahme fuer die Uebergabe: erledigt / offen bei wem / rot geblieben. Gleiche Quellen wie die Laden-Ansicht. */
export function uebergabeStand({ protokoll = [], zeilen = [] } = {}, { jetzt = new Date() } = {}) {
  const jeWer = new Map();
  for (const z of zeilen.filter(z => z.zustaendig?.wer)) {
    if (!jeWer.has(z.zustaendig.wer)) jeWer.set(z.zustaendig.wer, []);
    jeWer.get(z.zustaendig.wer).push(z);
  }
  const offen = [...jeWer].map(([wer, l]) => `${wer}: ${mehrzahl(l.length, 'Eintrag', 'Einträge')} – ${l.slice(0, 2).map(z => kurz([z.art, z.von].filter(Boolean).join(' · '), 50)).join('; ')}${l.length > 2 ? ' …' : ''}`);
  const frei = zeilen.filter(z => !z.zustaendig);
  if (frei.length) offen.push(`Noch niemand: ${mehrzahl(frei.length, 'Eintrag', 'Einträge')}`);
  const rot = zeilen.filter(z => z.ton === 'crit' || z.rot).map(z => kurz(`${[z.art, z.von].filter(Boolean).join(' · ')}: ${z.text}`, 140));
  return { erledigt: erledigtHeute(protokoll, { jetzt }), offen, rot: rot.slice(0, 8) };
}
