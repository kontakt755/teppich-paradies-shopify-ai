/**
 * Ladenpost: was mit einem Kunden passiert ist - Notizen, wer sich kuemmert, wer dran ist.
 *
 * $TP_PRIVAT_DIR/ladenpost-vorgaenge.json, nie im Repository (Kundenadressen und Notizen):
 *   { version: 1, vorgaenge: { "<mailadresse>": { wer, stand: { art, am, gesehen? }, nachfassenAm, antwortAm?, eintraege: [{ id, am, wer, art, text, an?, vorher? }] } } }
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
export function pruefeKlick(v, { klick = null, wer } = {}) {
  const bekannt = klick && typeof klick === 'object' && (klick.am === null || Number.isFinite(Date.parse(klick.am)));
  if (!bekannt) {
    if (v?.wer && v.wer !== wer) throw new VorgangVeraltet(`${v.wer} kümmert sich darum. Bitte die Seite neu laden und noch einmal klicken.`);
    return;
  }
  const e = (v?.eintraege || []).filter(x => aendert(x) && x.wer !== wer && (!klick.am || x.am > new Date(klick.am).toISOString())).at(-1);
  if (!e) return;
  const was = ['uebernehmen', 'abloesen'].includes(e.art) ? `${e.wer} kümmert sich seit ${uhrzeit(e.am)} Uhr darum.` : e.art === 'uebergeben' ? `${e.wer} hat den Vorgang um ${uhrzeit(e.am)} Uhr an ${e.an} übergeben.` : `${e.wer} hat um ${uhrzeit(e.am)} Uhr „${AKTIONEN[e.art]?.text || e.art}“ eingetragen.`;
  throw new VorgangVeraltet(`${was} Bitte kurz ansehen und dann noch einmal klicken.`);
}

/** Fremde Eintraege, die Stand oder Zustaendigkeit aenderten, nach `nach` (null = alle). */
export const fremdeAenderungen = (v, { wer, nach = null } = {}) => (v?.eintraege || []).filter(x => aendert(x) && x.wer !== wer && (!nach || x.am > nach));

/**
 * Versand je Empfaenger, getrennt vom Vorgang: { version: 1, versand: { "<adresse>": [{ am, wer, sendeId?, begonnen? }] } },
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
export function merkeVersand(file, adressen, { wer, sendeId = null, jetzt = new Date() } = {}) {
  aendereVersand(file, adressen, { jetzt, sendeId, neu: { am: jetzt.toISOString(), wer } });
}
/** Vor dem Versand, dauerhaft: wer, wann, an wen. */
export function merkeBegonnen(file, adressen, { wer, sendeId, jetzt = new Date() } = {}) {
  aendereVersand(file, adressen, { jetzt, neu: { am: jetzt.toISOString(), wer, sendeId, begonnen: true } });
}
/** Die Mail ging sicher nicht raus: der Vermerk "begonnen" faellt weg. */
export function entferneBegonnen(file, sendeId, { jetzt = new Date() } = {}) {
  aendereVersand(file, [], { jetzt, sendeId });
}
/**
 * Unklarer Versand, von Hand geklaert: "angekommen" macht aus dem Vermerk einen gewoehnlichen Versand (Zeit und Name
 * bleiben), "nicht angekommen" entfernt ihn. Ohne diese Klaerung bleibt er stehen und jede weitere Mail fragt nach.
 */
export function klaereBegonnen(file, sendeIds, { angekommen } = {}) {
  const ids = new Set(sendeIds);
  const alle = leseVersand(file);
  for (const a of Object.keys(alle)) {
    alle[a] = alle[a].flatMap(x => (!x.begonnen || !ids.has(x.sendeId) ? [x] : angekommen ? [{ am: x.am, wer: x.wer, sendeId: x.sendeId }] : []));
    if (!alle[a].length) delete alle[a];
  }
  schreibeJson(file, { version: 1, versand: alle });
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
export function setzeVorgang(file, { adresse, aktion, text = '', wer, an = null, personen, nachfassenAm = null, lieferant = false, bisher = null, gesehen = null, klick, bezug, jetzt = new Date() } = {}) {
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
  if (klick !== undefined && aktion !== 'notiz') pruefeKlick(v, { klick, wer });
  if (aktion === 'uebernehmen' && v.wer && v.wer !== wer && v.stand?.art !== 'erledigt') throw new VorgangFehler(`${v.wer} kümmert sich schon darum.`);
  const vorher = v.wer;
  const artVorher = v.stand?.art || null;
  const fremdNeu = bezug !== undefined && (bezug ? fremdeAenderungen(v, { wer, nach: bezug }).length > 0 : Boolean(v.wer && v.wer !== wer));
  const kopf = aktion === 'nachfassen' ? `${['wir', 'neu'].includes(bisher.art) ? 'Wieder melden' : 'Nachfassen'} am ${tagText(nachfassenAm)}`
    : aktion === 'rueckruf' ? `Rückruf vereinbart am ${tagText(nachfassenAm)}`
      : aktion === 'uebergeben' ? `übergibt an ${an}`
        : aktion === 'abloesen' && vorher && vorher !== wer ? `übernimmt von ${vorher}` : a.text;
  const eintrag = { id: crypto.randomBytes(5).toString('hex'), am: jetzt.toISOString(), wer, art: aktion, text: [kopf, zusatz].filter(Boolean).join(': ') };
  if (aktion === 'uebergeben') Object.assign(eintrag, { an, ...(zusatz ? { notiz: zusatz } : {}) });
  // Fuer "Rueckgaengig": so stand es vorher.
  if (aktion === 'erledigt') eintrag.vorher = { wer: v.wer, stand: v.stand, nachfassenAm: v.nachfassenAm };
  v.eintraege = [...v.eintraege, eintrag].slice(-EINTRAEGE_MAX);
  const stand = aktion === 'gesendet' && lieferant ? 'lieferant' : aktion === 'nachfassen' ? (bisher.art === 'neu' ? 'wir' : bisher.art) : a.stand;
  if (stand) {
    // Ein neuer Termin ist kein neues Ereignis: mit der Klickzeit verdeckte er eine Kundenmail, die gerade erst ankam.
    // `gesehen`: bis wann der Klickende die Mails kannte. Was danach kam, bleibt offen (vorgangStand).
    const bis = aktion === 'nachfassen' ? v.stand?.gesehen : Number.isFinite(Date.parse(gesehen)) ? new Date(Math.min(Date.parse(gesehen), jetzt.getTime())).toISOString() : null;
    v.stand = { art: stand, am: aktion === 'nachfassen' ? bisher.am : eintrag.am, ...(bis ? { gesehen: bis } : {}) };
    // Solange wir dran sind, gilt ein Tag nur, wenn ihn jemand gesetzt hat (Wieder melden, Rueckruf).
    // Ein von Hand gesetzter Tag (Rueckruf, Wieder melden) geht mit einer Mail an den Kunden nicht verloren: der fruehere gilt.
    const handTag = artVorher === 'wir' && v.nachfassenAm && v.nachfassenAm >= tagVon(jetzt) ? v.nachfassenAm : null;
    v.nachfassenAm = ['kunde', 'lieferant'].includes(stand) ? nachfassenAm || [handTag, tagPlus(jetzt, NACHFASSEN_TAGE)].filter(Boolean).sort()[0]
      : stand !== 'wir' ? null : ['nachfassen', 'rueckruf'].includes(aktion) ? nachfassenAm : TAG_BLEIBT.has(aktion) && artVorher === 'wir' ? v.nachfassenAm || null : null;
  }
  if (aktion === 'zurueckgeben' || aktion === 'erledigt') v.wer = null;
  else if (aktion === 'uebergeben') v.wer = an;
  else if (!WER_BLEIBT.has(aktion) && !fremdNeu) v.wer = wer;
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
export function nimmZurueck(file, { liste = [], wer, jetzt = new Date() } = {}) {
  const alle = leseVorgaenge(file);
  if (!Array.isArray(liste) || !liste.length || liste.length > 200) throw new VorgangFehler('Unbekannte Aktion');
  const ziele = liste.map(({ adresse, eintrag }) => {
    const key = String(adresse || '').trim().toLowerCase();
    const v = Object.hasOwn(alle, key) ? alle[key] : null;
    const e = v?.eintraege?.at(-1);
    if (!e || e.id !== eintrag || e.art !== 'erledigt' || e.wer !== wer || !e.vorher || jetzt - new Date(e.am) > RUECKGAENGIG_MS) throw new VorgangFehler('Das lässt sich nicht mehr rückgängig machen. Bitte rechts beim Kunden „Wieder öffnen“ nehmen.');
    return [v, e];
  });
  for (const [v, e] of ziele) {
    v.eintraege = v.eintraege.slice(0, -1);
    Object.assign(v, { wer: e.vorher.wer ?? null, stand: e.vorher.stand ?? null, nachfassenAm: e.vorher.nachfassenAm ?? null });
  }
  schreibeJson(file, { version: 1, vorgaenge: alle });
  return { anzahl: ziele.length };
}
