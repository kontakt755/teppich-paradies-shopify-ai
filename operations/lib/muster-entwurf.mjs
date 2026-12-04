/**
 * Muster-Absage -> Gmail-ENTWURF an den Kunden, ohne KI und ohne Textdeutung (Werkbank w-561, Benutzer 04.12.2026;
 * Inhaber: "erst nur Entwurf"). Gesendet wird hier nie etwas.
 *
 * Grundlage sind allein Daten, die schon feststehen:
 *   - sichere Absagen aus muster-absagen.json (operations/lib/muster-absagen.mjs: `skus`, `auftraege`; nur die feste
 *     Form der Lieferanten traegt SKUs und Auftraege),
 *   - die Packstation (Serverlogik des Control Centers): welche Positionen eines Auftrags gesperrt sind,
 *   - die Muster-SKU je Position aus dem Bestellmodell (offeneMusterJeSku, dieselbe Zuordnung wie die Absage).
 * Kein Mailtext wird gelesen oder gedeutet (der Vorgaenger PR #2596 wurde genau daran verworfen): ob der Kunde
 * informiert ist, sagt allein der Gmail-Faden unseres Entwurfs (X-GM-THRID: eine Nachricht im Ordner "Gesendet",
 * nach dem Anlegen) oder die eigene Message-ID im Ordner "Gesendet". Ob Gmail die Message-ID beim Absenden ueber
 * Weboberflaeche oder App behaelt, ist nicht belegt - der Faden ist der belastbare Weg.
 *
 * Merkliste: muster-absagen.json, Feld `entwuerfe` - je Auftrag und Satz von Positionen ein Eintrag
 *   { auftrag, orderId, lineItemIds, am, status, messageId?, thread?, abgelegt?, nachricht?, grund?, aktionen?, gesendetAm? }
 *   abgelegt: false = gemerkt, aber im Postfach noch nicht gefunden; dann steht `nachricht` (an, betreff, text) dabei,
 *   und der naechste Takt prueft und legt mit derselben Message-ID erneut ab.
 *   status: entwurf (liegt im Postfach, wartet) · erledigt · nicht-offen · von-hand · fehler · abgelaufen.
 * Eine Position, die in einem Eintrag steht, bekommt nie einen zweiten Entwurf.
 *
 * Wer schreibt was (Codex-Review #2601: zwei Prozesse duerfen nicht dieselben Statusdateien ohne Sperre lesen und
 * ganz ueberschreiben):
 *   - Der Postfach-Takt (operations/scripts/muster-entwurf.mjs) arbeitet nur im Postfach und in muster-absagen.json:
 *     Entwurf ablegen, Faden merken, "gesendet" vermerken (status 'gesendet').
 *   - Die Packstation bucht allein der laufende Dashboard-Dienst (packstationNachziehen, minuetlich in
 *     scripts/serve-dashboard.mjs wie die Musterautomatik) - im selben Prozess wie die Knoepfe, also ohne
 *     zweiten Schreiber auf auftragsstatus.json und auftragsverlauf.json. Sein Ergebnis steht in einer eigenen Datei
 *     (muster-entwurf-packstation.json), die nur er schreibt; der Takt liest sie und meldet.
 *
 * Hier stehen die Entscheidungen; der Ablauf im Takt: operations/scripts/muster-entwurf.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { musterversandErstattung, ohneMusterMoeglich, umschlagAbschliessbar } from '../../docs/ai-dashboard/lib/muster-packen.mjs';
import { NICHT_VERFUEGBAR_VORLAGE, ersatzFarben, fuelleText, musterKurz, platzhalterFrei } from '../../docs/ai-dashboard/lib/muster-nachfassen.mjs';

/** So lange gilt eine Absage als Anlass, und so lange sucht der Takt einen Entwurf im Ordner "Gesendet". */
export const TAGE = 30;
export const VON = 'Postfach-Automatik';

const TAG_MS = 24 * 60 * 60 * 1000;
/** Nur schlichte ASCII-Adressen: sie gehen unveraendert in den Mailkopf. */
const ADRESSE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const abgeschaltet = (env = {}) => String(env.TP_MUSTER_ENTWURF || '').toLowerCase() === 'aus';

/** Schluessel eines Falls: Auftrag und genau diese Positionen. */
export const fallSchluessel = (orderId, lineItemIds) => `${orderId}|${[...lineItemIds].sort().join(',')}`;

/**
 * Sichere Absagen der letzten TAGE je Auftrag (orderName): Muster-SKUs und ob die Absage Artikel nennt, die nicht
 * zugeordnet werden konnten (`offen`) - dann ist die Zuordnung nicht eindeutig.
 * @returns {Map<string, {skus: Set<string>, unklar: boolean}>}
 */
export function absagenJeAuftrag(ablage = {}, jetzt = new Date()) {
  const grenze = jetzt.getTime() - TAGE * TAG_MS;
  const je = new Map();
  for (const e of Object.values(ablage.mails || {})) {
    if (!e?.absage || !Array.isArray(e.auftraege) || !e.auftraege.length) continue;
    const t = Date.parse(e.datum || e.am || '');
    if (!Number.isFinite(t) || t < grenze) continue;
    const skus = Array.isArray(e.skus) ? e.skus : [];
    for (const a of e.auftraege) {
      if (!a) continue;
      const x = je.get(a) || { skus: new Set(), unklar: false };
      for (const s of skus) x.skus.add(s);
      if (e.grund || !skus.length || (Array.isArray(e.offen) && e.offen.length)) x.unklar = true;
      je.set(a, x);
    }
  }
  return je;
}

/** Muster-SKU je lineItemId aus offeneMusterJeSku (operations/lib/muster-absagen.mjs). */
export function skuJePosition(offeneJeSku = new Map()) {
  const je = new Map();
  for (const [sku, liste] of offeneJeSku) for (const o of liste) if (o?.lineItemId) je.set(String(o.lineItemId), sku);
  return je;
}

/** Positionen, die schon in einem Eintrag stehen (Entwurf, erledigt oder von Hand) - je Auftrag. */
function gedeckt(ablage, orderId) {
  return new Set(Object.values(ablage.entwuerfe || {}).filter(e => e?.orderId === orderId).flatMap(e => e.lineItemIds || []));
}

/** Gesperrte, noch nicht abgehakte Muster eines Auftrags in der ganzen Packliste: [{ k, m }]. */
export function gesperrteDes(kunden = [], orderId) {
  return kunden.flatMap(k => (k.muster || []).filter(m => m.orderId === orderId && m.gesperrt && !m.abgehakt).map(m => ({ k, m })));
}

const kurz = ms => musterKurz(ms.map(m => ({ istMuster: true, titel: m.bestellt?.titel, farbe: m.bestellt?.farbe })));

/**
 * Betreff und Text wie "Kunde informieren…" in der Packstation (ansichten/kunden/muster-gesperrt.mjs): Vorlage,
 * genau diese Positionen (Shopname und Farbe), Ersatzfarben aus dem Musterlager. Der Betreff traegt die Bestellnummer.
 */
export function mailFuer({ vorlage = null, name = null, auftrag, positionen = [], imUmschlag = [] } = {}) {
  const mail = fuelleText(vorlage?.text ? vorlage : NICHT_VERFUEGBAR_VORLAGE, { kundenname: name, farben: kurz(positionen), lagerFarben: ersatzFarben(positionen, 3, imUmschlag) });
  if (!mail) return null;
  const nr = String(auftrag || '').trim();
  const betreff = nr && !mail.betreff.includes(nr) ? `${mail.betreff} (${nr.startsWith('#') ? nr : `#${nr}`})` : mail.betreff;
  return { betreff, text: mail.text };
}

/**
 * Was dieser Takt anlegen wuerde. Je Auftrag aus einer sicheren Absage hoechstens ein Fall fuer die gesperrten
 * Positionen, die noch in keinem Eintrag stehen. Ist nichts (mehr) gesperrt, ist der Kunde schon informiert oder
 * das Muster kommt doch - dann nichts.
 * @returns {{art: 'entwurf'|'von-hand', auftrag, orderId, lineItemIds: string[], email?, betreff?, text?, grund?}[]}
 */
export function planeEntwuerfe({ ablage = {}, kunden = [], skuVon = new Map(), emailVon = () => null, vorlage = null, jetzt = new Date() } = {}) {
  const aus = [];
  for (const [auftrag, absage] of absagenJeAuftrag(ablage, jetzt)) {
    const umschlaege = kunden.filter(k => (k.bestellungen || []).some(b => b.orderName === auftrag));
    const orderIds = [...new Set(umschlaege.flatMap(k => k.bestellungen.filter(b => b.orderName === auftrag).map(b => b.orderId)))];
    if (orderIds.length !== 1) continue; // nicht (mehr) in der Packstation
    const [orderId] = orderIds;
    const schon = gedeckt(ablage, orderId);
    const neu = gesperrteDes(kunden, orderId).filter(z => !schon.has(z.m.lineItemId));
    if (!neu.length) continue;
    const lineItemIds = neu.map(z => z.m.lineItemId).sort();
    const fall = { auftrag, orderId, lineItemIds };
    const vonHand = grund => aus.push({ art: 'von-hand', ...fall, grund });
    if (absage.unklar) { vonHand('die Absage nennt Artikel, die nicht eindeutig zugeordnet sind'); continue; }
    if (neu.some(z => !absage.skus.has(skuVon.get(z.m.lineItemId)))) { vonHand('gesperrtes Muster ohne sichere Absage dazu'); continue; }
    const mitNeu = [...new Set(neu.map(z => z.k))];
    if (mitNeu.some(k => musterversandErstattung(k).erstatten.some(b => b.orderId === orderId))) {
      vonHand('Musterversand bezahlt – 4,99 € in Shopify erstatten und den Kunden von Hand informieren');
      continue;
    }
    // Die Adresse der Bestellung selbst (Bestellmodell), nicht die des Umschlags (neueste Bestellung des Kunden).
    const email = String(emailVon(orderId) || '').trim().toLowerCase();
    if (!ADRESSE.test(email)) { vonHand('keine verwendbare E-Mail-Adresse in der Bestellung'); continue; }
    const mail = mailFuer({ vorlage, name: mitNeu[0].name, auftrag, positionen: neu.map(z => z.m), imUmschlag: mitNeu.flatMap(k => k.muster || []) });
    if (!platzhalterFrei(mail)) { vonHand('Mailvorlage unvollständig'); continue; }
    aus.push({ art: 'entwurf', ...fall, email, betreff: mail.betreff, text: mail.text });
  }
  return aus;
}

/** Entwuerfe, deren Versand der Takt noch sucht (hoechstens TAGE alt). */
export function offeneEntwuerfe(ablage = {}, jetzt = new Date()) {
  const grenze = jetzt.getTime() - TAGE * TAG_MS;
  return Object.entries(ablage.entwuerfe || {})
    .filter(([, e]) => e?.status === 'entwurf' && e.messageId && Date.parse(e.am || '') >= grenze)
    .map(([schluessel, e]) => ({ schluessel, ...e }));
}

/** Entwuerfe, die laenger als TAGE liegen: bleiben stehen (kein neuer Entwurf), werden nur nicht mehr gesucht. */
export function abgelaufeneEntwuerfe(ablage = {}, jetzt = new Date()) {
  const grenze = jetzt.getTime() - TAGE * TAG_MS;
  return Object.entries(ablage.entwuerfe || {}).filter(([, e]) => e?.status === 'entwurf' && !(Date.parse(e.am || '') >= grenze)).map(([s]) => s);
}

const nackteId = messageId => {
  const id = String(messageId || '').trim().replace(/^<|>$/g, '');
  if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(id)) throw new Error('Message-ID ungültig');
  return id;
};

/** Gmail-Suche nach genau unserer Message-ID im Ordner "Gesendet" (ohne spitze Klammern). */
export const gesendetSuche = messageId => `in:sent rfc822msgid:${nackteId(messageId)}`;

/** Gmail-Suche nach unserer Message-ID ueberall ("Alle Nachrichten" enthaelt Entwuerfe und Gesendetes). */
export const vorhandenSuche = messageId => `rfc822msgid:${nackteId(messageId)}`;

/**
 * Suchen, die "gesendet" belegen: die eigene Message-ID im Ordner "Gesendet" und - wenn der Faden bekannt ist - eine
 * Nachricht im Ordner "Gesendet" in diesem Faden, seit der Entwurf angelegt wurde (after: in Sekunden). Der Faden
 * traegt, auch wenn Gmail beim Absenden eine neue Message-ID vergibt.
 * @returns {(string|{thread: string, roh: string})[]}
 */
export function gesendetSuchen(e = {}) {
  const suchen = [gesendetSuche(e.messageId)];
  const seit = Math.floor(Date.parse(e.am || '') / 1000);
  if (/^[0-9a-f]{1,16}$/.test(String(e.thread || '')) && Number.isFinite(seit)) suchen.push({ thread: e.thread, roh: `in:sent after:${seit}` });
  return suchen;
}

const tagMonat = d => new Date(d).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit' });

/** Notiz am Schritt "Muster nicht verfuegbar". Mit `farben` steht sie wie beim Knopf ("Nicht verfuegbar: … – …"). */
export function notizText(datum, farben = '') {
  const info = `Kunde am ${tagMonat(datum)} per Mail informiert`;
  return farben ? `Nicht verfügbar: ${farben} – ${info}` : info;
}

/**
 * Der naechste Schritt fuer einen gesendeten Entwurf, nur fuer die gemerkten Positionen. `kunden` ist die frische
 * Packliste. Ergebnis: { tun: 'ohne-muster', k, m } · { tun: 'abschliessen', ziele } · { tun: 'fertig' } ·
 * { tun: 'von-hand', grund }.
 *   - Bleiben im Umschlag andere Muster oder haengt Ware dran: "ohne-muster" je Position.
 *   - Sonst, wenn abschliessbar und die gemerkten Positionen genau alle gesperrten des Auftrags sind: Schritt.
 *   - Sonst nichts, von Hand. Erledigte oder nicht mehr gesperrte Positionen stehen nicht mehr in `ziele`.
 */
export function naechsterSchritt(kunden = [], eintrag = {}) {
  const gemerkt = new Set(eintrag.lineItemIds || []);
  const alle = gesperrteDes(kunden, eintrag.orderId);
  const ziele = alle.filter(z => gemerkt.has(z.m.lineItemId));
  if (!ziele.length) return { tun: 'fertig' };
  const ohne = ziele.find(({ k, m }) => ohneMusterMoeglich(k, m));
  if (ohne) return { tun: 'ohne-muster', k: ohne.k, m: ohne.m };
  if (alle.length !== ziele.length) return { tun: 'von-hand', grund: 'seit dem Entwurf ist ein weiteres Muster dieser Bestellung gesperrt – bitte in der Packstation weiter' };
  if (!ziele.every(({ k }) => umschlagAbschliessbar(k))) return { tun: 'von-hand', grund: 'im Umschlag liegt noch eine andere Bestellung – bitte in der Packstation weiter' };
  return { tun: 'abschliessen', ziele };
}

export const musterText = ms => kurz(ms).join('; ');

// ---------------------------------------------------------------------------
// Packstation: laeuft im Dashboard-Dienst
// ---------------------------------------------------------------------------

const BENUTZER = Object.freeze({ name: VON, rolle: 'mitarbeiter' });

export const packstationPfad = privatDir => path.join(privatDir, 'muster-entwurf-packstation.json');

/** Ergebnisse je Fall (Schluessel wie in `entwuerfe`). Fehlend = leer; beschaedigt wirft (sonst liefe ein Fall zweimal). */
export function lesePackstation(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return { version: 1, faelle: {} }; throw e; }
  const roh = text.trim() ? JSON.parse(text) : { version: 1, faelle: {} };
  if (!roh || typeof roh.faelle !== 'object' || Array.isArray(roh.faelle)) throw new Error(`${path.basename(file)} ist beschädigt – bitte aus der Sicherung holen.`);
  return roh;
}

function schreibePackstation(file, daten) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2));
  fs.renameSync(tmp, file);
}

const packliste = api => {
  const r = api.kundenMusterPacken();
  if (!r?.verfuegbar) throw new Error(r?.hinweis || 'Packstation nicht lesbar');
  return r.kunden || [];
};

/**
 * Ein gesendeter Entwurf: nur die gemerkten Positionen, nach jedem Klick die Packliste neu. `api` ist die Serverlogik
 * des Control Centers (dieselben Methoden wie die Knoepfe).
 * @returns {Promise<{status: 'erledigt'|'nicht-offen'|'von-hand', aktionen: string[], grund?: string}>}
 */
export async function gesendetAusfuehren(api, eintrag, { sperren = false, jetzt = new Date() } = {}) {
  const aktionen = [];
  const schonOhne = new Set();
  for (let runde = 0; runde < 50; runde += 1) {
    const s = naechsterSchritt(packliste(api), eintrag);
    if (s.tun === 'fertig') return { status: aktionen.length ? 'erledigt' : 'nicht-offen', aktionen };
    if (s.tun === 'von-hand') return { status: 'von-hand', aktionen, grund: s.grund };
    if (s.tun === 'ohne-muster') {
      if (schonOhne.has(s.m.lineItemId)) return { status: 'von-hand', aktionen, grund: 'Muster bleibt nach „ohne Muster weiter“ offen' };
      schonOhne.add(s.m.lineItemId);
      // eslint-disable-next-line no-await-in-loop -- nacheinander, jeder Klick aendert die Packliste.
      await api.kundenMusterPackenSchreiben({ aktion: 'ohne-muster', packSchluessel: s.k.packSchluessel, lineItemId: s.m.lineItemId }, BENUTZER);
      aktionen.push(`ohne Muster weiter: ${musterText([s.m]) || s.m.lineItemId}`);
      continue;
    }
    const ms = s.ziele.map(z => z.m);
    // Mit `muster` sperrt der Schritt die Farben im Shop - nur, wenn der Takt mit TP_MUSTER_ABSAGEN_SPERREN=an lief.
    // eslint-disable-next-line no-await-in-loop
    await api.einkaufAuftragsstatusSetzen({ aktion: 'schritt', orderId: eintrag.orderId, schritt: 'muster_nicht_verfuegbar',
      notiz: sperren ? notizText(jetzt) : notizText(jetzt, musterText(ms)), ...(sperren ? { muster: ms.map(m => m.lineItemId) } : {}) }, BENUTZER);
    aktionen.push('abgeschlossen: Muster nicht verfügbar');
    return { status: 'erledigt', aktionen };
  }
  return { status: 'von-hand', aktionen, grund: 'zu viele Schritte' };
}

/** So lange darf ein Fall "in-arbeit" stehen; danach war der Lauf unterbrochen (Dienst neu gestartet). */
export const IN_ARBEIT_MAX_MS = 30 * 60_000;

/**
 * Im Dashboard-Dienst: alle als gesendet vermerkten Faelle aus muster-absagen.json (nur gelesen) einmal in der
 * Packstation buchen. Jeder Fall nur einmal (Ergebnis in packstationPfad), ein Fehler haelt die anderen nicht auf.
 * Vor dem Buchen steht der Fall als "in-arbeit" (mit Laufkennung) in der Datei: ein zweiter, ueberlappender Lauf
 * laesst ihn aus und schreibt nie ein Ergebnis darueber (Codex-Review #2601 Runde 2) - sonst saehe er die schon
 * gebuchten Positionen als "nicht-offen" und der Takt uebernaehme das. Dazu sperrt der Dienst den ganzen Nachlauf
 * (api.musterEntwurfNachziehen, ein Lauf zur Zeit). Ein "in-arbeit" ueber IN_ARBEIT_MAX_MS war unterbrochen: Fehler,
 * von Hand pruefen (nie ein zweites Mal buchen).
 * @param {object} api  die Serverlogik (this in createApi)
 * @returns {Promise<{neu: number}>}
 */
export async function packstationNachziehen(api, { privatDir, jetzt = new Date(), env = process.env, leseAblage } = {}) {
  if (abgeschaltet(env)) return { neu: 0 };
  const ablage = leseAblage(privatDir);
  const gesendet = Object.entries(ablage.entwuerfe || {}).filter(([, e]) => e?.status === 'gesendet');
  if (!gesendet.length) return { neu: 0 };
  const file = packstationPfad(privatDir);
  const lauf = `${process.pid}-${jetzt.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  /** Frisch lesen, nur diesen Fall aendern - ein anderer Lauf kann inzwischen geschrieben haben. */
  const setze = (schluessel, wert, { nurWenn } = {}) => {
    const stand = lesePackstation(file);
    const jetztDa = stand.faelle[schluessel];
    if (nurWenn && !nurWenn(jetztDa)) return false;
    stand.faelle[schluessel] = wert;
    schreibePackstation(file, stand);
    return true;
  };
  let neu = 0;
  for (const [schluessel, e] of gesendet) {
    const da = lesePackstation(file).faelle[schluessel];
    if (da?.status === 'in-arbeit') {
      // Haengengeblieben (Dienst neu gestartet mitten im Buchen): nicht noch einmal buchen, Mensch prueft.
      if (Date.parse(da.am || '') < jetzt.getTime() - IN_ARBEIT_MAX_MS) {
        setze(schluessel, { am: jetzt.toISOString(), status: 'fehler', aktionen: [], grund: 'Buchung wurde unterbrochen – bitte in der Packstation prüfen' },
          { nurWenn: x => x?.status === 'in-arbeit' && x.lauf === da.lauf });
      }
      continue;
    }
    if (da) continue;
    // Beanspruchen: nur, wenn noch niemand den Fall hat.
    if (!setze(schluessel, { am: jetzt.toISOString(), status: 'in-arbeit', lauf }, { nurWenn: x => !x })) continue;
    let r;
    try {
      // eslint-disable-next-line no-await-in-loop -- je Fall nacheinander.
      r = await gesendetAusfuehren(api, e, { sperren: e.sperren === true, jetzt });
    } catch (err) {
      r = { status: 'fehler', aktionen: [], grund: String(err?.message || err).split('\n')[0].slice(0, 200) };
    }
    // Ergebnis nur ueber die eigene Beanspruchung schreiben.
    if (setze(schluessel, { am: jetzt.toISOString(), status: r.status, aktionen: r.aktionen, ...(r.grund ? { grund: r.grund } : {}) },
      { nurWenn: x => x?.status === 'in-arbeit' && x.lauf === lauf })) neu += 1;
  }
  return { neu };
}
