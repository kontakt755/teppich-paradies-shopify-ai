/**
 * Zuschnitt-Bitte (Inhaber 06.12.2026): "Falls Sonderposten, sollte eine Mail an die verkauf-Mail gehen mit der
 * Bitte, es zu schneiden." Eine INTERNE Mail an das Laden-Postfach je bezahlter Bestellung, in der etwas von
 * einer Rolle geschnitten werden muss - plus je Position die Laden-Aufgabe "Rolle schneiden".
 *
 * Was als "zu schneiden" gilt (dieselben Regeln wie die Ansicht "Noch zu schneiden", docs/ai-dashboard/lib/zuschnitt.mjs):
 *   - Unterlage aus Lagerrolle: zuschnittStand(...).schneiden (Rolle liegt im Laden, noch nicht zugeschnitten)
 *   - Restposten-Ware: SKU der Form <Rolle>-VOR-ROLLE | -KETTEL | -RAUM | -ZS-<cm> (lib/musterweg.mjs RESTPOSTEN_SKU),
 *     bezahlt, offen, nicht storniert, noch nicht "Zugeschnitten"/raus/erledigt. Muster nie, Eigenleistung nie.
 *     Einzelstuecke "SP-xxxx" sind fertige Ware ohne Zuschnitt und loesen nichts aus.
 *
 * Dateien (alle unter $TP_PRIVAT_DIR/sekretaer/, nur diese schreibt der Lauf, dazu die Laden-Aufgabe ueber legeAufgabeAn):
 *   zuschnitt-bitte.json    { "aktiv": true, "ab": "<ISO>", "an": "<Adresse>", "link": "<URL>" }  - Schalter; fehlt er: nur vorbereiten
 *   zuschnitt-bitten.json   Journal: reserviert -> gesendet | unklar (vor dem Senden reserviert, nie doppelt, unklar nie wiederholt)
 * Empfaenger: nur das Laden-Postfach - `an` der Konfig, sonst `verkaufAn` der Rechnungspruefung (rechnungspruefung/einstellungen.json).
 * Stichtag: `ab`, sonst der Zeitpunkt des ersten Laufs - Bestellungen davor werden nie nachtraeglich angeschrieben.
 * Kundendaten: nur "Kommission #<Nr> <Nachname>", keine Telefonnummer, keine Anschrift.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { zuschnittStand, zuschnittZeilen, schnittMass } from '../../docs/ai-dashboard/lib/zuschnitt.mjs';
import { rollenNummer } from '../../docs/ai-dashboard/lib/musterweg.mjs';
import { leseEinstellungen, einstellungenPfad } from './rechnungspruefung.mjs';
import { lesePostfach, postfachPfad } from './nachfass-versand.mjs';
import { sendeMail, adresse } from './smtp.mjs';
import { legeAufgabeAn, leseAufgaben, ladenAufgabenPfad, AUFGABE_TEXT_MAX } from './laden.mjs';
import { leseTelegram } from './sekretaer.mjs';
import { istLadenZu } from './ladentage.mjs';

export const ZUSCHNITT_SCHNITT_SKU = /-VOR-(?:ROLLE|KETTEL|RAUM|ZS-\d+)$/i;
/** Bestelldaten (orders.json) duerfen hoechstens so alt sein, sonst wartet der Lauf - wie die Musterautomatik. */
export const DATEN_FRISCH_MS = 20 * 60_000;
/** Mehr Mails je Lauf gibt es nie: ein Fehler in den Daten darf das Postfach nicht fluten. */
export const MAILS_JE_LAUF = 5;
const AUFGABEN_ART = 'Rolle schneiden';

const ordner = dir => path.join(dir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse'), 'sekretaer');
export const zuschnittKonfigPfad = dir => path.join(ordner(dir), 'zuschnitt-bitte.json');
export const zuschnittJournalPfad = dir => path.join(ordner(dir), 'zuschnitt-bitten.json');
const privatDirVon = dir => dir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');

/** Nur eine FEHLENDE Datei gilt als Vorgabe; eine beschaedigte wirft (nie still leer, sonst ginge alles nochmal raus). */
function lesen(file, vorgabe) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return vorgabe;
    throw new Error(`Zuschnitt-Bitte: ${path.basename(file)} nicht lesbar`);
  }
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new Error(`Zuschnitt-Bitte: ${path.basename(file)} beschädigt – nichts wird gesendet`); }
}

function schreiben(file, wert) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const text = v => (v === null || v === undefined ? '' : String(v).trim());
const kurzTitel = p => text(p?.titel).replace(/,\s*Rollenware$/i, '') || 'Ware';

/** JJJJ-MM-TT in Berlin. */
function berlinTag(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Naechster Ladentag nach dem Berliner Tag von `jetzt` (Mo-Fr, ohne Feiertage und Schliesstage), "Dienstag, 08.12.2026". */
export function fristText(jetzt = new Date()) {
  const [j, m, t] = berlinTag(jetzt).split('-').map(Number);
  const d = new Date(Date.UTC(j, m - 1, t, 12));
  do { d.setUTCDate(d.getUTCDate() + 1); } while (istLadenZu(d.toISOString().slice(0, 10)));
  const wochentag = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][d.getUTCDay()];
  return `${wochentag}, ${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
}

function nachname(name) {
  const n = text(name);
  if (!n || /^nicht hinterlegt$/i.test(n) || n === '–') return '';
  return n.split(/\s+/).pop();
}

/** Zuschnittmass einer Position: Unterlage "180 cm breit × 6 m", sonst Fertigmass aus der Ausfuehrung, sonst die Kundenmenge. */
function massVon(p) {
  const unterlage = schnittMass(p);
  if (unterlage) return unterlage;
  const fertig = (p.ausfuehrung || []).map(text).find(x => /^Fertigma(ß|ss)/i.test(x));
  if (fertig) return fertig.replace(/^Fertigma(ß|ss):\s*/i, '');
  return text(p.kundenmenge) || String(p.menge ?? '');
}

/** Gekettelt, Paspel oder ungekettelt - nur was die Bestellung selbst nennt. */
function ausfuehrungVon(p) {
  const zeilen = (p.ausfuehrung || []).map(text).filter(Boolean).filter(x => !/^Fertigma(ß|ss)/i.test(x));
  return zeilen.length ? zeilen.join('; ') : 'ungekettelt (keine Einfassung in der Bestellung)';
}

/**
 * Alle Positionen, die jetzt geschnitten werden muessen, gruppiert je Bestellung. Reine Funktion.
 * @param {{daten: object, statusAlle?: {positionen?: object}, jetzt?: Date}} q  wie zuschnittStand (daten = /api/kunden/bestellungen)
 * @returns {{orderId:string, orderName:string, z:object, positionen:{key:string, lineItemId:string, p:object, art:'lagerware'|'restposten'}[]}[]}
 */
export function zuschnittFaelle({ daten, statusAlle = null, jetzt = new Date() } = {}) {
  const je = new Map();
  const nimm = (z, p, art) => {
    const key = `${z.orderId}::${p.lineItemId}`;
    const g = je.get(z.orderId) || { orderId: z.orderId, orderName: z.orderName || '', z, positionen: [] };
    if (g.positionen.some(x => x.key === key)) return;
    g.positionen.push({ key, lineItemId: p.lineItemId, p, art });
    je.set(z.orderId, g);
  };
  // 1. Unterlagen aus der Lagerrolle - genau die Zeilen "Jetzt schneiden" der Ansicht.
  for (const x of zuschnittStand({ daten, statusAlle, jetzt }).schneiden) nimm(x.z, x.p, 'lagerware');
  // 2. Restposten-Ware (Restrolle, Kettelteppich, Raummass, Zuschnitt): gleiche Bestellauswahl wie die Ansicht.
  const frisch = statusAlle?.positionen && typeof statusAlle.positionen === 'object' ? statusAlle.positionen : null;
  for (const z of zuschnittZeilen(daten)) {
    for (const p of z.auftrag?.positionen || []) {
      // Bundle-Komponente "Zuschnitt von der Rolle" (masspruefung 'bestand'): nur Bestandsabgang, steckt schon im
      // Teppich - wie im Einkauf nicht separat schneiden lassen.
      if (!p?.lineItemId || p.istMuster || p.eigenleistung || (p.menge ?? 1) <= 0 || p.masspruefung?.status === 'bestand') continue;
      const sku = text(p.sku);
      const rest = ZUSCHNITT_SCHNITT_SKU.test(sku) || (p.restposten === true && !/^SP-/i.test(sku));
      if (!rest) continue;
      const eintrag = (frisch ? frisch[`${z.orderId}::${p.lineItemId}`] : z.positionsstatus?.[p.lineItemId]) || null;
      if (['raus', 'erledigt'].includes(eintrag?.status) || eintrag?.selbstversand?.zugeschnitten) continue;
      nimm(z, p, 'restposten');
    }
  }
  return [...je.values()].sort((a, b) => String(a.orderName).localeCompare(String(b.orderName), 'de', { numeric: true }));
}

/** Betreff und Text der Mail an das Laden-Postfach. Kein Versand. */
export function zuschnittMail(fall, { jetzt = new Date(), link = null } = {}) {
  const { z, positionen } = fall;
  const erste = positionen[0].p;
  const betreff = `Bitte schneiden: ${fall.orderName} – ${kurzTitel(erste)} ${massVon(erste)}${positionen.length > 1 ? ` (+${positionen.length - 1} weitere)` : ''}`.slice(0, 200);
  const name = nachname(z.kundenname);
  const zeilen = positionen.map(({ p }, i) => {
    const rolle = [rollenNummer(p) ? `Rolle ${rollenNummer(p)}` : '', text(p.lagerHinweis)].filter(Boolean).join(' · ');
    return [
      `${positionen.length > 1 ? `${i + 1}. ` : ''}${kurzTitel(p)}${text(p.farbe) && p.farbe !== '–' ? `, ${text(p.farbe)}` : ''}`,
      rolle ? `   Rolle/Lagerplatz: ${rolle}` : null,
      `   Zuschnitt (Breite × Länge): ${massVon(p)}`,
      `   Menge: ${text(p.kundenmenge) || p.menge || 1}`,
      `   Ausführung: ${ausfuehrungVon(p)}`,
    ].filter(Boolean).join('\n');
  });
  const basis = (() => {
    if (!link) return null;
    try { const u = new URL(link); return `${u.origin}${u.pathname.replace(/\/+$/, '')}`; } catch { return null; }
  })();
  const hatUnterlage = positionen.some(x => x.art === 'lagerware');
  return {
    betreff,
    text: [
      'Hallo,', '',
      `bitte aus der Rolle schneiden – Kommission ${fall.orderName}${name ? ` ${name}` : ''}:`, '',
      ...zeilen.flatMap(x => [x, '']),
      `Versandart laut Bestellung: ${text(z.zustellmethode) && text(z.zustellmethode) !== 'nicht hinterlegt' ? text(z.zustellmethode) : 'nicht hinterlegt'}`,
      `Bitte bis ${fristText(jetzt)} schneiden.`, '',
      `Wenn es geschnitten ist, bitte kurz im Control Center zurückmelden: Laden → Aufgabe „${AUFGABEN_ART}“ abhaken${hatUnterlage ? ' (Unterlagen zusätzlich unter „Noch zu schneiden“ auf „Zugeschnitten“ drücken)' : ''}.`,
      ...(basis ? [`Control Center: ${basis}/#/laden`] : []), '',
      '(Automatische Nachricht des Sekretärs)',
    ].join('\n'),
  };
}

/** Marke in der Laden-Aufgabe: dieselbe Position bekommt nie eine zweite. */
const aufgabenMarke = (orderName, lineItemId) => `[${orderName}·${String(lineItemId).replace(/\D/g, '').slice(-6) || '0'}]`;

function aufgabenText(fall, pos) {
  const marke = aufgabenMarke(fall.orderName, pos.lineItemId);
  const kopf = `Rolle schneiden: ${fall.orderName} ${kurzTitel(pos.p)} ${massVon(pos.p)}`;
  return `${kopf.slice(0, AUFGABE_TEXT_MAX - marke.length - 1)} ${marke}`;
}

function legeAufgaben({ dir, fall, eintrag, jetzt }) {
  const datei = ladenAufgabenPfad(privatDirVon(dir));
  const vorhanden = leseAufgaben(datei);
  eintrag.aufgaben ||= {};
  for (const pos of fall.positionen) {
    if (eintrag.aufgaben[pos.lineItemId]) continue;
    const marke = aufgabenMarke(fall.orderName, pos.lineItemId);
    const alt = vorhanden.find(a => a.art === AUFGABEN_ART && String(a.text).includes(marke));
    eintrag.aufgaben[pos.lineItemId] = (alt || legeAufgabeAn(datei, { art: AUFGABEN_ART, text: aufgabenText(fall, pos), jetzt })).id;
  }
}

/**
 * Ein Lauf. Ruft nie jemand parallel auf (der Dashboard-Dienst hat ein Schloss). Wirft nie nach aussen ausser bei
 * unlesbarer Ablage - dann ist vorher nichts gesendet worden.
 * @param {object} o
 * @param {string} o.dir
 * @param {()=>{daten:object, statusAlle?:object}} o.holeDaten  Bestellzeilen (kundenBestellungen) und Auftragsstatus {positionen}
 * @param {Date} [o.jetzt]
 * @param {Function} [o.senden]  sendeMail
 * @returns {Promise<{status:string, gesendet?:number, unklar?:number, vorbereitet?:number, hinweis?:string}>}
 */
export async function zuschnittBittenLauf({ dir, holeDaten, jetzt = new Date(), senden = sendeMail } = {}) {
  const privat = privatDirVon(dir);
  const konfig = lesen(zuschnittKonfigPfad(privat), { aktiv: false });
  const journal = lesen(zuschnittJournalPfad(privat), { version: 1, ersterLauf: null, mails: [] });
  if (!Array.isArray(journal.mails) || journal.mails.some(m => !m || !m.id || !m.orderId || !Array.isArray(m.positionen) || !['vorbereitet', 'reserviert', 'gesendet', 'unklar'].includes(m.status))) {
    throw new Error('Zuschnitt-Bitte: Journal beschädigt – nichts wird gesendet');
  }
  const aktiv = konfig.aktiv === true;
  const sichern = () => schreiben(zuschnittJournalPfad(privat), journal);
  if (!journal.ersterLauf) { journal.ersterLauf = jetzt.toISOString(); sichern(); }
  const stichtag = Number.isFinite(Date.parse(konfig.ab)) ? Date.parse(konfig.ab) : Date.parse(journal.ersterLauf);

  const quelle = path.join(privat, 'bestelluebersicht', 'orders.json');
  const frisch = () => { try { const a = jetzt.getTime() - fs.statSync(quelle).mtimeMs; return a <= DATEN_FRISCH_MS && a >= -60_000; } catch { return false; } };
  if (!frisch()) return { status: 'daten-alt', hinweis: 'Bestelldaten nicht aktuell – die Zuschnitt-Bitte wartet auf den Datenabgleich.' };
  const { daten, statusAlle } = holeDaten();
  if (!daten?.verfuegbar) return { status: 'daten-fehlen' };

  const schonVersucht = new Set(journal.mails.filter(m => m.status !== 'vorbereitet').flatMap(m => m.positionen.map(p => `${m.orderId}::${p.lineItemId}`)));
  const faelle = zuschnittFaelle({ daten, statusAlle, jetzt })
    .filter(f => Date.parse(f.z.datum) >= stichtag)
    .map(f => ({ ...f, positionen: f.positionen.filter(p => !schonVersucht.has(p.key)) }))
    .filter(f => f.positionen.length);

  const einstellungen = (() => { try { return leseEinstellungen(einstellungenPfad(privat)); } catch { return { verkaufAn: null }; } })();
  const an = adresse(konfig.an) || adresse(einstellungen.verkaufAn);
  const link = (typeof konfig.link === 'string' && konfig.link.trim()) || (() => { try { const t = leseTelegram(privat); return t.ok ? t.link : null; } catch { return null; } })();
  const vorlagen = faelle.map(f => ({ f, mail: zuschnittMail(f, { jetzt, link }) }));

  if (!aktiv || !an) {
    // Trockenlauf: nur das Journal mit dem fertigen Text, nichts gesendet, keine Aufgabe.
    const vorbereitet = vorlagen.map(({ f, mail }) => ({
      id: `v-${f.orderId}`, orderId: f.orderId, orderName: f.orderName, status: 'vorbereitet', an: an || null, am: jetzt.toISOString(),
      positionen: f.positionen.map(p => ({ lineItemId: p.lineItemId, titel: kurzTitel(p.p), art: p.art })), betreff: mail.betreff, text: mail.text,
    }));
    const alt = journal.mails.filter(m => m.status === 'vorbereitet');
    const gleich = JSON.stringify(alt.map(({ am, ...r }) => r)) === JSON.stringify(vorbereitet.map(({ am, ...r }) => r));
    if (!gleich) { journal.mails = [...journal.mails.filter(m => m.status !== 'vorbereitet'), ...vorbereitet]; sichern(); }
    return { status: aktiv ? 'ohne-empfaenger' : 'inaktiv', vorbereitet: vorbereitet.length, ...(aktiv ? { hinweis: 'Kein Empfänger: an in zuschnitt-bitte.json oder verkaufAn der Rechnungsprüfung fehlt.' } : {}) };
  }

  const pf = lesePostfach(postfachPfad(privat));
  if (!pf.zugang) return { status: 'postfach-fehlt', hinweis: pf.hinweis };
  let gesendet = 0, unklar = 0;
  for (const { f, mail } of vorlagen.slice(0, MAILS_JE_LAUF)) {
    // Nach jedem await neu: die Bestelldaten duerfen nicht veraltet sein.
    if (!frisch()) break;
    const eintrag = {
      id: randomUUID(), orderId: f.orderId, orderName: f.orderName, status: 'reserviert', an, am: jetzt.toISOString(),
      positionen: f.positionen.map(p => ({ lineItemId: p.lineItemId, titel: kurzTitel(p.p), art: p.art })), betreff: mail.betreff,
      messageId: `<${randomUUID()}@${pf.zugang.absender.split('@')[1]}>`,
    };
    // Die Reservierung steht vor SMTP auf der Platte: stuerzt der Prozess dazwischen ab, geht nie doppelt etwas raus.
    journal.mails = journal.mails.filter(m => !(m.status === 'vorbereitet' && m.orderId === f.orderId));
    journal.mails.push(eintrag); sichern();
    try { legeAufgaben({ dir: privat, fall: f, eintrag, jetzt }); } catch (e) { eintrag.aufgabeFehler = String(e?.message || e).slice(0, 120); }
    sichern();
    try {
      await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], betreff: mail.betreff, text: mail.text, messageId: eintrag.messageId, datum: jetzt });
    } catch (e) {
      eintrag.status = 'unklar'; eintrag.fehler = String(e?.message || e).slice(0, 120); sichern(); unklar += 1; continue;
    }
    eintrag.status = 'gesendet'; eintrag.gesendetAm = jetzt.toISOString(); sichern(); gesendet += 1;
  }
  return { status: 'ok', gesendet, unklar, ...(vorlagen.length > MAILS_JE_LAUF ? { rest: vorlagen.length - MAILS_JE_LAUF } : {}) };
}

/**
 * Stand fuer das Sekretaer-Buendel (stabile Signatur, nur lesend, wirft nie):
 *   zuschnittFuerBericht(privat, jetzt) -> {
 *     aktiv: boolean,                      Schalter zuschnitt-bitte.json steht auf true
 *     gesendetHeute: string[],             Bestellnummern ("#1234"), deren Mail heute (Berliner Tag) rausging
 *     offenUnklar: {bestellung, status, grund}[]   status 'unklar' (Versand nicht bestaetigt, nie wiederholt) oder 'reserviert'
 *     vorbereitet: number,                 nur vorbereitete Mails (Trockenlauf)
 *     hinweis: string|null                 Ablage nicht lesbar
 *   }
 */
export function zuschnittFuerBericht(privat, jetzt = new Date()) {
  const leer = { aktiv: false, gesendetHeute: [], offenUnklar: [], vorbereitet: 0, hinweis: null };
  try {
    const dir = privatDirVon(privat);
    const konfig = lesen(zuschnittKonfigPfad(dir), { aktiv: false });
    const journal = lesen(zuschnittJournalPfad(dir), { mails: [] });
    const heute = berlinTag(jetzt);
    const mails = Array.isArray(journal.mails) ? journal.mails : [];
    return {
      aktiv: konfig.aktiv === true,
      gesendetHeute: mails.filter(m => m.status === 'gesendet' && m.gesendetAm && berlinTag(new Date(m.gesendetAm)) === heute).map(m => m.orderName),
      offenUnklar: mails.filter(m => m.status === 'unklar' || m.status === 'reserviert').map(m => ({
        bestellung: m.orderName, status: m.status,
        grund: m.status === 'unklar' ? 'Versand nicht bestätigt – im Postfach prüfen, wird nicht wiederholt' : 'reserviert, Versand läuft oder wurde unterbrochen',
      })),
      vorbereitet: mails.filter(m => m.status === 'vorbereitet').length,
      hinweis: null,
    };
  } catch (e) { return { ...leer, hinweis: String(e?.message || e) }; }
}
