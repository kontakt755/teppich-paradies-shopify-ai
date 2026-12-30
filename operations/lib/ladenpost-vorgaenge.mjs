/**
 * Ladenpost: was mit einem Kunden passiert ist - Notizen, wer sich kuemmert, wer dran ist.
 *
 * $TP_PRIVAT_DIR/ladenpost-vorgaenge.json, nie im Repository (Kundenadressen und Notizen):
 *   { version: 1, vorgaenge: { "<mailadresse>": { wer, platz?, stand: { art, am, gesehen? }, nachfassenAm, antwortAm?, eintraege: [{ id, am, wer, platz?, art, text, an?, vorher? }] } } }
 * `platz`: Platz-Kennung des Browsers (siehe platzVon); fehlt sie (alte Eintraege, aeltere Ansicht), zaehlt nur der Name.
 * `nachfassenAm`: solange wir warten der Tag zum Nachfassen, solange wir dran sind der Tag zum Wiedermelden.
 * Ein Vorgang gehoert zur Mailadresse, nicht zur einzelnen Mail: Mails wandern in Ordner und verlieren ihre Kennung.
 * Wie in laden.mjs gilt nur eine FEHLENDE Datei als leer; eine beschaedigte wirft.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NACHFASSEN_TAGE, tagPlus, tagVon } from '../../docs/ai-dashboard/lib/ladenpost.mjs';

export class VorgangFehler extends Error {}
/** Jemand anderes hat den Vorgang geaendert, seit die Ansicht ihn zeigte. */
export class VorgangVeraltet extends VorgangFehler {}
export const vorgaengePfad = dir => path.join(dir, 'ladenpost-vorgaenge.json');
export const NOTIZ_MAX = 500;
const EINTRAEGE_MAX = 200;
const ADRESSE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

/** aktion -> Text im Verlauf und neuer Stand (ohne `stand` bleibt der bisherige). */
export const AKTIONEN = Object.freeze({
  notiz: { text: null },
  nachfassen: { text: 'Nachfassen' },
  angerufen: { text: 'Kunde angerufen', stand: 'wir' },
  'nicht-erreicht': { text: 'Kunde nicht erreicht', stand: 'wir' },
  'meldet-sich': { text: 'Kunde meldet sich', stand: 'kunde' },
  'im-laden': { text: 'Kunde war im Laden', stand: 'wir' },
  rueckruf: { text: 'Rückruf vereinbart', stand: 'wir' },
  uebernehmen: { text: 'kümmert sich', stand: 'wir' },
  uebergeben: { text: 'übergibt', stand: 'wir' },
  abloesen: { text: 'übernimmt', stand: 'wir' },
  zurueckgeben: { text: 'hat zurückgegeben', stand: 'wir' },
  'warten-kunde': { text: 'Warten auf Kunde', stand: 'kunde' },
  'warten-lieferant': { text: 'Warten auf Lieferant', stand: 'lieferant' },
  erledigt: { text: 'Erledigt', stand: 'erledigt' },
  oeffnen: { text: 'Wieder geöffnet', stand: 'wir' },
  gesendet: { text: 'Mail gesendet', stand: 'kunde' },
  weitergeleitet: { text: 'Weitergeleitet' },
  // Versand endete unklar (nur der Server traegt das ein); geklaert wird es nur ausdruecklich von Hand.
  'versand-unklar': { text: 'Versand unklar' },
  'versand-angekommen': { text: 'Unklare Mail ist angekommen', stand: 'kunde' },
  'versand-nicht-angekommen': { text: 'Unklare Mail ist nicht angekommen' },
});
/** Diese Eintraege aendern nicht, wer sich kuemmert. */
const WER_BLEIBT = new Set(['notiz', 'nachfassen', 'weitergeleitet', 'versand-unklar', 'versand-angekommen', 'versand-nicht-angekommen']);

/** So lange laesst sich ein "Erledigt" rueckgaengig machen; die Ansicht bietet es 10 Sekunden an. */
export const RUECKGAENGIG_MS = 60_000;
/** Ein Tag zum Wiedermelden bleibt, wenn nur die Zustaendigkeit wechselt oder der Kunde nicht erreicht wurde. */
const TAG_BLEIBT = new Set(['uebernehmen', 'abloesen', 'zurueckgeben', 'uebergeben', 'nicht-erreicht']);
const tagText = tag => tag.split('-').reverse().join('.');

/** Eintraege, die Stand oder Zustaendigkeit aendern. Eine Notiz oder Weiterleitung sperrt niemanden. */
const aendert = e => !['notiz', 'weitergeleitet', 'versand-unklar', 'versand-nicht-angekommen'].includes(e.art);
const uhrzeit = am => new Date(am).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

/**
 * Platz-Kennung: ein Zufallswert je Browser (post.mjs, im Browser gespeichert), kein Personenbezug. Am Laden-PC und an
 * weiteren Plaetzen arbeiten alle mit demselben Notzugang (Inhaber 23.12.); ohne Kennung galten zwei Plaetze mit
 * demselben "Ich bin" als eine Person, und keine Rueckfrage kam (Gegenpruefung P2-2). Alles andere gilt als keine Kennung.
 */
export const platzVon = p => (typeof p === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(p) ? p : null);
/** Dieselbe Person am selben Platz? Fehlt die Kennung auf einer Seite (alter Eintrag, aeltere Ansicht), zaehlt nur der Name. */
export const selbst = (x, wer, platz = null) => Boolean(x) && x.wer === wer && (!x.platz || !platz || x.platz === platz);
/** Name in einer Rueckfrage: derselbe Name an einem anderen Platz heisst so, damit niemand denkt, er war es selbst. */
export const werText = (x, wer) => (x.wer === wer ? `${x.wer} an einem anderen Platz` : x.wer);
export const andererPlatzText = wer => `An einem anderen Platz arbeitet auch jemand als „${wer}“. Bitte oben prüfen, ob „Ich bin“ stimmt.`;

/**
 * Gespeicherter Klick-Stand, den die Ansicht zeigt und beim naechsten Klick zurueckschickt: der letzte Eintrag, der
 * Stand oder Zustaendigkeit aenderte, und wer zustaendig ist. Nicht der errechnete Stand: der wandert mit jeder Mail.
 */
export function klickStand(v) {
  const e = (v?.eintraege || []).filter(aendert).at(-1);
  return { am: e?.am || null, wer: v?.wer || null };
}

/**
 * Wirft, wenn ein Klick auf einem veralteten Bildschirm beruht. `klick` = gezeigter Klick-Stand; null = unbekannt
 * (aeltere Ansicht): dann wird nie der Vorgang eines Kollegen umgestellt. Eigene Klicks sperren nie, auch nicht,
 * wenn zwei kurz nacheinander abgeschickt wurden.
 */
export function pruefeKlick(v, { klick = null, wer, platz = null } = {}) {
  const bekannt = klick && typeof klick === 'object' && (klick.am === null || Number.isFinite(Date.parse(klick.am)));
  const gleich = x => (x.wer === wer ? ` ${andererPlatzText(wer)}` : '');
  if (!bekannt) {
    if (v?.wer && !selbst(v, wer, platz)) throw new VorgangVeraltet(`${werText(v, wer)} kümmert sich darum.${gleich(v)} Bitte die Seite neu laden und noch einmal klicken.`);
    return;
  }
  const e = (v?.eintraege || []).filter(x => aendert(x) && !selbst(x, wer, platz) && (!klick.am || x.am > new Date(klick.am).toISOString())).at(-1);
  if (!e) return;
  const name = werText(e, wer);
  const was = ['uebernehmen', 'abloesen'].includes(e.art) ? `${name} kümmert sich seit ${uhrzeit(e.am)} Uhr darum.` : e.art === 'uebergeben' ? `${name} hat den Vorgang um ${uhrzeit(e.am)} Uhr an ${e.an} übergeben.` : `${name} hat um ${uhrzeit(e.am)} Uhr „${AKTIONEN[e.art]?.text || e.art}“ eingetragen.`;
  throw new VorgangVeraltet(`${was}${gleich(e)} Bitte kurz ansehen und dann noch einmal klicken.`);
}

/**
 * Tag, den ein Kollege gesetzt hat (Rueckruf, Wieder melden) und den "Ist angekommen" von "wir sind dran" zu "Warten auf
 * Kunde" machte; null, wenn es keinen gibt oder ich selbst zustaendig bin. `id` gilt fuer genau diesen Stand: aendert er
 * sich, fragt der Server neu.
 */
export function fremderTermin(v, { wer, platz = null } = {}) {
  if (v?.stand?.art !== 'wir' || !v.nachfassenAm) return null;
  const e = (v.eintraege || []).filter(x => ['rueckruf', 'nachfassen'].includes(x.art)).at(-1);
  const bei = v.wer ? { wer: v.wer, platz: v.platz } : e;
  if (!bei || selbst(bei, wer, platz)) return null;
  return { id: [e?.id, v.nachfassenAm, v.wer].map(x => x || '-').join('|'), wer: werText(bei, wer), am: v.nachfassenAm, rueckruf: e?.art === 'rueckruf' };
}

/** Fremde Eintraege (anderer Name oder derselbe Name an einem anderen Platz), die Stand oder Zustaendigkeit aenderten, nach `nach` (null = alle). */
export const fremdeAenderungen = (v, { wer, platz = null, nach = null } = {}) => (v?.eintraege || []).filter(x => aendert(x) && !selbst(x, wer, platz) && (!nach || x.am > nach));

/**
 * Versand je Empfaenger, getrennt vom Vorgang: { version: 1, versand: { "<adresse>": [{ am, wer, platz?, sendeId?, begonnen? }] } },
 * je Adresse die letzten 20 der letzten 60 Tage. Dient nur der Rueckfrage vor einer zweiten Mail; legt keinen Vorgang an.
 * `begonnen`: steht vor dem Versand dauerhaft da und wird danach zu "gesendet" oder entfernt. Bleibt er nach einem
 * Absturz stehen, ist unklar, ob die Mail rausging (im Zweifel fragen).
 */
export const versandPfad = dir => path.join(dir, 'ladenpost-versand.json');
const VERSAND_TAGE = 60;
const VERSAND_JE = 20;
export function leseVersand(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  let d;
  try { d = JSON.parse(text); } catch { d = null; }
  if (!d?.versand || typeof d.versand !== 'object' || Array.isArray(d.versand)) throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen`);
  return d.versand;
}
function aendereVersand(file, adressen, { jetzt, sendeId = null, neu = null }) {
  const alle = leseVersand(file);
  const grenze = new Date(jetzt.getTime() - VERSAND_TAGE * 86_400_000).toISOString();
  for (const a of Object.keys(alle)) { alle[a] = (alle[a] || []).filter(x => x.am >= grenze && !(sendeId && x.begonnen && x.sendeId === sendeId)); if (!alle[a].length) delete alle[a]; }
  if (neu) for (const a of adressen) if (ADRESSE.test(a)) alle[a] = [...(Object.hasOwn(alle, a) ? alle[a] : []), neu].slice(-VERSAND_JE);
  schreibeJson(file, { version: 1, versand: alle });
}
/** Mail ist raus: ein Vermerk "begonnen" mit derselben Sendekennung wird zu "gesendet". */
const mitPlatz = platz => (platzVon(platz) ? { platz: platzVon(platz) } : {});
/**
 * `weiter`: Empfaenger einer Weiterleitung. Der Vermerk dient dem Abgleich mit dem Ordner "Gesendet" (keine Mail aus
 * Outlook) und als Spur fuer Kollegen ("hat schon eine Mail geschickt"); bei eigenen Versaenden ist er keine Antwort, und
 * er ist nie ein Beleg fuer kontakt@ (Gegenpruefung P3-a, dritte Pruefrunde).
 */
// `antwortAuf`: Kennung der beantworteten Mail, `mid`: Pruefwert ihrer Message-ID (beides kein Inhalt; die Message-ID
// bleibt, wenn die Mail verschoben wird). Fallen Ablage und Kennzeichen "Beantwortet" beide aus, kennt nur dieser
// Vermerk die Antwort, auch nach einem Neustart.
const antwortFelder = ({ antwortAuf = null, mid = null }) => ({ ...(antwortAuf ? { antwortAuf: String(antwortAuf) } : {}), ...(mid ? { mid: String(mid) } : {}) });
export function merkeVersand(file, adressen, { wer, platz = null, sendeId = null, weiter = false, antwortAuf = null, mid = null, jetzt = new Date() } = {}) {
  aendereVersand(file, adressen, { jetzt, sendeId, neu: { am: jetzt.toISOString(), wer, ...mitPlatz(platz), ...(weiter ? { weiter: true } : {}), ...antwortFelder({ antwortAuf, mid }) } });
}
/** Vor dem Versand, dauerhaft: wer, wann, an wen (und worauf, damit "Ist angekommen" die Antwort weiter kennt). */
export function merkeBegonnen(file, adressen, { wer, platz = null, sendeId, antwortAuf = null, mid = null, jetzt = new Date() } = {}) {
  aendereVersand(file, adressen, { jetzt, neu: { am: jetzt.toISOString(), wer, ...mitPlatz(platz), sendeId, begonnen: true, ...antwortFelder({ antwortAuf, mid }) } });
}
/** Die Mail ging sicher nicht raus: der Vermerk "begonnen" faellt weg. */
export function entferneBegonnen(file, sendeId, { jetzt = new Date() } = {}) {
  aendereVersand(file, [], { jetzt, sendeId });
}
/**
 * Unklarer Versand, von Hand geklaert: "angekommen" macht aus dem Vermerk einen gewoehnlichen Versand (Zeit und Name
 * bleiben), "nicht angekommen" entfernt ihn. Ohne diese Klaerung bleibt er stehen und jede weitere Mail fragt nach.
 * `geklaert`: der Versand ist nur per Klick belegt (keine Mail im Ordner "Gesendet"). Er zaehlt fuer die Rueckfrage
 * vor einer zweiten Mail, aber nie als Beleg fuer kontakt@ (ladenSchriebAn).
 */
export function klaereBegonnen(file, sendeIds, { angekommen } = {}) {
  const ids = new Set(sendeIds);
  const alle = leseVersand(file);
  for (const a of Object.keys(alle)) {
    alle[a] = alle[a].flatMap(x => (!x.begonnen || !ids.has(x.sendeId) ? [x] : angekommen ? [{ am: x.am, wer: x.wer, ...mitPlatz(x.platz), sendeId: x.sendeId, geklaert: true, ...antwortFelder(x) }] : []));
    if (!alle[a].length) delete alle[a];
  }
  schreibeJson(file, { version: 1, versand: alle });
}

/**
 * Adressen, an die der Laden ueber die Ladenpost nachweislich geschrieben hat: ein Eintrag "Mail gesendet" im Vorgang oder
 * ein abgeschlossener Versandvermerk (nicht "begonnen", nicht nur per Klick "Ist angekommen" geklaert). Beides entsteht
 * nur nach einem echten Versand; der Absender einer eingehenden Mail kann es nicht setzen. Weiterleitungen (`weiter`)
 * zaehlen hier nicht. Genutzt von hauptErlaubt() in scripts/ladenpost-api.mjs (dort zusaetzlich der Ordner "Gesendet")
 * und vom Abgleich der Laden-Sicht in scripts/dashboard-api.mjs (nur wenn eingeschaltet). Inhaber: aus kontakt@ erfaehrt
 * der Laden nur etwas zu solchen Adressen.
 * Nicht lesbare Ablagen zaehlen nicht (dann nur, was sonst belegt ist).
 */
export function ladenSchriebAn(dir) {
  const ja = new Set();
  try { for (const [a, v] of Object.entries(leseVorgaenge(vorgaengePfad(dir)))) if ((v?.eintraege || []).some(e => e.art === 'gesendet')) ja.add(a.toLowerCase()); } catch { /* siehe oben */ }
  try { for (const [a, l] of Object.entries(leseVersand(versandPfad(dir)))) if (l.some(x => !x.begonnen && !x.geklaert && !x.weiter)) ja.add(a.toLowerCase()); } catch { /* siehe oben */ }
  return ja;
}

/**
 * Wer nicht da ist (krank, Urlaub, freier Tag): { version: 1, abwesend: [{ id, wer, von, bis, eingetragen: { wer, am } }] },
 * Tage im Laden (YYYY-MM-DD, beide einschliesslich). Ihre offenen Vorgaenge zeigt die Ladenpost allen unter
 * "Ohne Vertretung"; nichts wird umgehaengt und keine Mail geht raus. Vergangenes faellt beim Schreiben weg.
 */
export const abwesendPfad = dir => path.join(dir, 'ladenpost-abwesend.json');
const ABWESEND_TAGE_MAX = 92;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
export function leseAbwesend(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return [];
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  let d;
  try { d = JSON.parse(text); } catch { d = null; }
  if (!Array.isArray(d?.abwesend)) throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen`);
  return d.abwesend;
}
export function setzeAbwesend(file, { person, von, bis, wer, personen, jetzt = new Date() } = {}) {
  if (!(personen || []).includes(wer)) throw new VorgangFehler('Bitte oben auswählen, wer du bist.');
  if (!(personen || []).includes(person)) throw new VorgangFehler('Bitte auswählen, wer nicht da ist.');
  if (![von, bis].every(t => TAG_RE.test(String(t)) && Number.isFinite(Date.parse(t)))) throw new VorgangFehler('Bitte von und bis als Tag wählen.');
  if (bis < von) throw new VorgangFehler('Der letzte Tag liegt vor dem ersten.');
  const heute = tagVon(jetzt);
  if (bis < heute) throw new VorgangFehler('Bitte einen Tag ab heute wählen.');
  if (Date.parse(bis) - Date.parse(von) > ABWESEND_TAGE_MAX * 86_400_000) throw new VorgangFehler('Bitte höchstens drei Monate am Stück eintragen.');
  const eintrag = { id: crypto.randomBytes(5).toString('hex'), wer: person, von, bis, eingetragen: { wer, am: jetzt.toISOString() } };
  schreibeJson(file, { version: 1, abwesend: [...leseAbwesend(file).filter(a => a.bis >= heute), eintrag].slice(-100) });
  return eintrag;
}
export function entferneAbwesend(file, { id, wer, personen, jetzt = new Date() } = {}) {
  if (!(personen || []).includes(wer)) throw new VorgangFehler('Bitte oben auswählen, wer du bist.');
  const alle = leseAbwesend(file);
  if (!alle.some(a => a.id === id)) throw new VorgangFehler('Diesen Eintrag gibt es nicht mehr.');
  const heute = tagVon(jetzt);
  schreibeJson(file, { version: 1, abwesend: alle.filter(a => a.id !== id && a.bis >= heute) });
}
/** Wer ist am Tag `tag` nicht da: Name -> letzter Tag der Abwesenheit (aneinander anschliessende Eintraege zusammen). */
export function abwesendAm(liste, tag) {
  const aus = new Map();
  for (const a of liste) if (a.von <= tag && a.bis >= tag) aus.set(a.wer, a.bis > (aus.get(a.wer) || '') ? a.bis : aus.get(a.wer));
  for (const [wer, bis] of aus) {
    let ende = bis;
    for (let weiter = true; weiter;) {
      const tagDanach = tagPlus(new Date(`${ende}T12:00:00Z`), 1);
      const folgt = liste.find(a => a.wer === wer && a.von <= tagDanach && a.bis > ende);
      weiter = Boolean(folgt);
      if (folgt) ende = folgt.bis;
    }
    aus.set(wer, ende);
  }
  return aus;
}

export function leseVorgaenge(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e?.code === 'ENOENT') return {};
    throw new Error(`${path.basename(file)} ist nicht lesbar (${e?.code || e?.message}) – bitte aus der Sicherung holen`);
  }
  let d;
  try { d = JSON.parse(text); } catch { d = null; }
  if (!d?.vorgaenge || typeof d.vorgaenge !== 'object' || Array.isArray(d.vorgaenge)) throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen`);
  return d.vorgaenge;
}

export function schreibeJson(file, wert) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(wert, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/**
 * Wurde der Vorgang zuletzt an jemanden uebergeben, und hat der seitdem nichts eingetragen? Dann steht er bei ihm oben.
 * Notizen zaehlen nicht: wer nur liest und notiert, hat die Uebergabe noch nicht angenommen.
 */
export function uebergabeVon(v) {
  const e = (v?.eintraege || []).filter(aendert).at(-1);
  if (e?.art !== 'uebergeben' || !v.wer || e.an !== v.wer || v.stand?.art === 'erledigt') return null;
  return { von: e.wer, an: e.an, am: e.am, notiz: e.notiz || '' };
}

/**
 * Traegt eine Aktion ein. Wer schneller uebernommen hat, bleibt stehen. `klick` (Klick aus der Ansicht): gezeigter
 * Klick-Stand, siehe pruefeKlick; fehlt der Schluessel ganz (Senden, Hintergrund), wird nicht verglichen.
 * `bezug` (nur Senden): was der Bildschirm kannte. Hat seitdem ein anderer den Vorgang uebernommen oder umgestellt
 * (auch waehrend die Mail rausging), bleibt seine Zustaendigkeit stehen; null = unbekannt, dann bleibt jeder Kollege.
 */
export function setzeVorgang(file, { adresse, aktion, text = '', wer, platz: platzRoh = null, an = null, personen, nachfassenAm = null, lieferant = false, bisher = null, gesehen = null, klick, bezug, jetzt = new Date() } = {}) {
  const platz = platzVon(platzRoh);
  const key = String(adresse || '').trim().toLowerCase();
  if (!ADRESSE.test(key)) throw new VorgangFehler('Zu dieser Mail gibt es keine Adresse, an der die Notiz hängen kann.');
  const a = Object.hasOwn(AKTIONEN, aktion) ? AKTIONEN[aktion] : null;
  if (!a) throw new VorgangFehler('Unbekannte Aktion');
  if (!(personen || []).includes(wer)) throw new VorgangFehler('Bitte oben auswählen, wer du bist.');
  const zusatz = String(text ?? '').trim();
  if (aktion === 'notiz' && !zusatz) throw new VorgangFehler('Bitte erst eine Notiz schreiben.');
  if (zusatz.length > NOTIZ_MAX) throw new VorgangFehler(`Bitte höchstens ${NOTIZ_MAX} Zeichen.`);
  if (nachfassenAm !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(String(nachfassenAm)) || Number.isNaN(Date.parse(nachfassenAm)) || nachfassenAm < tagVon(jetzt))) throw new VorgangFehler('Bitte einen Tag ab heute wählen.');
  if (aktion === 'nachfassen' && (!nachfassenAm || !['kunde', 'lieferant', 'wir', 'neu'].includes(bisher?.art))) throw new VorgangFehler('Ein Datum geht nur bei einem offenen Vorgang.');
  if (aktion === 'rueckruf' && !nachfassenAm) throw new VorgangFehler('Bitte den Tag für den Rückruf wählen.');
  if (aktion === 'uebergeben' && (!(personen || []).includes(an) || an === wer)) throw new VorgangFehler('Bitte auswählen, an wen der Vorgang geht.');
  const alle = leseVorgaenge(file);
  const v = Object.hasOwn(alle, key) ? alle[key] : { wer: null, stand: null, nachfassenAm: null, eintraege: [] };
  // Erst der gezeigte Stand: wer gleichzeitig uebernimmt, bekommt 409, und die Ansicht zeigt danach den Gewinner.
  if (klick !== undefined && aktion !== 'notiz') pruefeKlick(v, { klick, wer, platz });
  if (aktion === 'uebernehmen' && v.wer && !selbst(v, wer, platz) && v.stand?.art !== 'erledigt') throw new VorgangFehler(`${werText(v, wer)} kümmert sich schon darum.${v.wer === wer ? ` ${andererPlatzText(wer)}` : ''}`);
  const vorher = v.wer;
  const artVorher = v.stand?.art || null;
  const fremdNeu = bezug !== undefined && (bezug ? fremdeAenderungen(v, { wer, platz, nach: bezug }).length > 0 : Boolean(v.wer && !selbst(v, wer, platz)));
  const kopf = aktion === 'nachfassen' ? `${['wir', 'neu'].includes(bisher.art) ? 'Wieder melden' : 'Nachfassen'} am ${tagText(nachfassenAm)}`
    : aktion === 'rueckruf' ? `Rückruf vereinbart am ${tagText(nachfassenAm)}`
      : aktion === 'uebergeben' ? `übergibt an ${an}`
        : aktion === 'abloesen' && vorher && vorher !== wer ? `übernimmt von ${vorher}` : a.text;
  const eintrag = { id: crypto.randomBytes(5).toString('hex'), am: jetzt.toISOString(), wer, ...(platz ? { platz } : {}), art: aktion, text: [kopf, zusatz].filter(Boolean).join(': ') };
  if (aktion === 'uebergeben') Object.assign(eintrag, { an, ...(zusatz ? { notiz: zusatz } : {}) });
  // Fuer "Rueckgaengig": so stand es vorher.
  if (aktion === 'erledigt') eintrag.vorher = { wer: v.wer, ...(v.platz ? { platz: v.platz } : {}), stand: v.stand, nachfassenAm: v.nachfassenAm };
  v.eintraege = [...v.eintraege, eintrag].slice(-EINTRAEGE_MAX);
  const stand = aktion === 'gesendet' && lieferant ? 'lieferant' : aktion === 'nachfassen' ? (bisher.art === 'neu' ? 'wir' : bisher.art) : a.stand;
  if (stand) {
    // Ein neuer Termin ist kein neues Ereignis: mit der Klickzeit verdeckte er eine Kundenmail, die gerade erst ankam.
    // `gesehen`: bis wann der Klickende die Mails kannte. Was danach kam, bleibt offen (vorgangStand).
    // "Wieder melden am …" (wir sind dran) mit bekanntem gesehen-Stand ist ein Klick wie jeder andere: Klickzeit und
    // gesehen-Stand des Klicks. Sonst wirkte der Tag nach einer Kundenantwort nur mit "Ich übernehme" (Weg 15), und ein
    // geoeffneter Nachtrag rutschte unter "Warten auf Kunde" (Weg 15c). Was der Klickende nicht gesehen hat, lehnt die
    // API vorher ab (Weg 15b). "Nachfassen am …" (wir warten) aendert nur den Tag: Zeit und gesehen-Stand bleiben, sonst
    // holte ein aelterer offener Bildschirm einen beantworteten Kunden zurueck (Weg 15d).
    const wiederMelden = aktion === 'nachfassen' && ['wir', 'neu'].includes(bisher.art) && Number.isFinite(Date.parse(gesehen));
    const bis = aktion === 'nachfassen' && !wiederMelden ? v.stand?.gesehen : Number.isFinite(Date.parse(gesehen)) ? new Date(Math.min(Date.parse(gesehen), jetzt.getTime())).toISOString() : null;
    v.stand = { art: stand, am: aktion === 'nachfassen' && !wiederMelden ? bisher.am : eintrag.am, ...(bis ? { gesehen: bis } : {}) };
    // Bis wohin abgeschlossen wurde (Erledigt, Mail gesendet, Warten auf …), bleibt am Eintrag: ein spaeteres "Ich übernehme"
    // ueberschreibt den Stand (P3-c).
    if (bis && ['erledigt', 'kunde', 'lieferant'].includes(stand)) eintrag.gesehen = bis;
    // Tag gesetzt, waehrend wir dran sind (Wieder melden, Rueckruf): was der Setzende kannte. Ein Nachtrag danach hebt den
    // Tag auf (vorgangStand), auch wenn er waehrend des Klicks kam. Eigener Name: `gesehen` heisst "abgeschlossen bis".
    if (bis && stand === 'wir' && ['nachfassen', 'rueckruf'].includes(aktion)) eintrag.tagGesehen = bis;
    // Solange wir dran sind, gilt ein Tag nur, wenn ihn jemand gesetzt hat (Wieder melden, Rueckruf).
    // Ein von Hand gesetzter Tag (Rueckruf, Wieder melden) geht mit einer Mail an den Kunden nicht verloren: der fruehere gilt.
    const handTag = artVorher === 'wir' && v.nachfassenAm && v.nachfassenAm >= tagVon(jetzt) ? v.nachfassenAm : null;
    v.nachfassenAm = ['kunde', 'lieferant'].includes(stand) ? nachfassenAm || [handTag, tagPlus(jetzt, NACHFASSEN_TAGE)].filter(Boolean).sort()[0]
      : stand !== 'wir' ? null : ['nachfassen', 'rueckruf'].includes(aktion) ? nachfassenAm : TAG_BLEIBT.has(aktion) && artVorher === 'wir' ? v.nachfassenAm || null : null;
  }
  // Der Platz gehoert zum Zustaendigen: wer uebergibt oder abgibt, nimmt ihn nicht mit.
  if (aktion === 'zurueckgeben' || aktion === 'erledigt') { v.wer = null; delete v.platz; }
  else if (aktion === 'uebergeben') { v.wer = an; delete v.platz; }
  else if (!WER_BLEIBT.has(aktion) && !fremdNeu) { v.wer = wer; if (platz) v.platz = platz; else delete v.platz; }
  alle[key] = v;
  schreibeJson(file, { version: 1, vorgaenge: alle });
  return v;
}

/**
 * Merkt sich, dass eine Mail des Kunden offen ist (Map adresse -> Zeitpunkt, null = beantwortet). Die Uebersicht
 * kennt nur die letzten Wochen: ohne diesen Vermerk fiele eine liegen gebliebene Mail danach still heraus.
 * `anlegen`: Adressen, zu denen es noch keinen Vorgang gibt, bekommen einen.
 */
export function merkeAntworten(file, offen, { anlegen = false } = {}) {
  if (!offen.size) return;
  const alle = leseVorgaenge(file);
  let neu = false;
  for (const [adresse, am] of offen) {
    if (!Object.hasOwn(alle, adresse)) {
      if (!anlegen || !am || !ADRESSE.test(adresse)) continue;
      alle[adresse] = { wer: null, stand: null, nachfassenAm: null, eintraege: [] };
    }
    if ((alle[adresse].antwortAm || null) === am) continue;
    if (am) alle[adresse].antwortAm = am; else delete alle[adresse].antwortAm;
    if (!am && !alle[adresse].stand && !alle[adresse].eintraege.length) delete alle[adresse];
    neu = true;
  }
  if (neu) schreibeJson(file, { version: 1, vorgaenge: alle });
}

/**
 * Nimmt eigene "Erledigt" der letzten Minute zurueck (`liste`: [{ adresse, eintrag }]): jeder Vorgang steht wieder wie
 * vorher, der Eintrag faellt weg. Erst alles pruefen, dann schreiben; kam seitdem etwas dazu, bleibt "Wieder öffnen".
 */
export function nimmZurueck(file, { liste = [], wer, platz = null, jetzt = new Date() } = {}) {
  const alle = leseVorgaenge(file);
  if (!Array.isArray(liste) || !liste.length || liste.length > 200) throw new VorgangFehler('Unbekannte Aktion');
  const ziele = liste.map(({ adresse, eintrag }) => {
    const key = String(adresse || '').trim().toLowerCase();
    const v = Object.hasOwn(alle, key) ? alle[key] : null;
    const e = v?.eintraege?.at(-1);
    if (!e || e.id !== eintrag || e.art !== 'erledigt' || !selbst(e, wer, platzVon(platz)) || !e.vorher || jetzt - new Date(e.am) > RUECKGAENGIG_MS) throw new VorgangFehler('Das lässt sich nicht mehr rückgängig machen. Bitte rechts beim Kunden „Wieder öffnen“ nehmen.');
    return [v, e];
  });
  for (const [v, e] of ziele) {
    v.eintraege = v.eintraege.slice(0, -1);
    Object.assign(v, { wer: e.vorher.wer ?? null, stand: e.vorher.stand ?? null, nachfassenAm: e.vorher.nachfassenAm ?? null });
    if (e.vorher.platz) v.platz = e.vorher.platz; else delete v.platz;
  }
  schreibeJson(file, { version: 1, vorgaenge: alle });
  return { anzahl: ziele.length };
}
