/**
 * Zustellungs-Waechter Laden-Postfach: kommt, was Gmail (kontakt@) per Filter an verkauf@
 * weiterleitet, dort auch an?
 *
 * Gmail-Filter mit Weiterleitung behalten die Message-ID der Originalmail. Darum genuegt ein
 * Abgleich der Message-IDs: erwartet = Gmail-Mails mit dem Label der Weiterleitungsfilter
 * (Standard "Laden-Test", fremde Absender), angekommen = Message-IDs in IRGENDEINEM Ordner des
 * IONOS-Postfachs (auch Papierkorb: dort liegt Gelesenes/Aussortiertes, "verschwunden" ist es erst,
 * wenn es in keinem Ordner steht). Mails juenger als die Karenz zaehlen noch nicht als fehlend.
 *
 * Modus --lieferanten: Die Filter gelten je Absenderadresse, neue Ansprechpartner einer Firma
 * bekommen nie ein Label. Darum werden zusaetzlich alle Mails von Lieferanten-DOMAINS mit Betreff
 * zu AB/Rechnung/Avis/Lieferschein erwartet; die Domains stammen aus den Absendern des Labels der
 * letzten 90 Tage (keine Lieferantennamen im Code) plus --domain und lieferanten-domains.json.
 *
 * Nachgeleitete Kopien: Verschwindet die Weiterleitung bei verkauf@, schickt kontakt@ die Mail als
 * "Fwd:" noch einmal (neue Message-ID). Liegt so eine Kopie (eigener Absender, gleicher Betreff mit
 * Belegnummer, nicht aelter als das Original) im Postfach, hat der Laden den Beleg: zaehlt als
 * angekommen und wird als Kopie ausgewiesen.
 *
 * Gedaechtnis des Dienstes: Was einmal fehlte, wird weiter geprueft und gemeldet, auch wenn es aus dem
 * Abruffenster (3 Tage) faellt - sonst wuerde der Waechter gruen, ohne dass der Beleg da ist (24.12.2026).
 * Schluss ist, wenn die Mail oder ihre Kopie gefunden wird, spaetestens nach MERK_TAGE.
 *
 * Nur lesend: Gmail ueber mitNurLesen (EXAMINE, BODY.PEEK), IONOS ueber EXAMINE + BODY.PEEK.
 * Kein STORE, COPY, MOVE oder EXPUNGE, kein Versand. Das Passwort geht nur in den LOGIN-Befehl.
 */
import fs from 'node:fs';
import path from 'node:path';
import { mitNurLesen, verbinde, anmelden, pruefe, imapText, suchErgebnis } from './imap-lesen.mjs';
import { kopfzeilen, dekodiereKopf } from './laden-mails.mjs';

export const KARENZ_MIN = 30;
export const STANDARD_TAGE = 3;
export const WEITERLEITUNGS_LABEL = 'Laden-Test';
export const EIGENE_ABSENDER = /(@|\.)(teppich-paradies\.net|tp-oranienburg\.de)\b/i;

export const DOMAIN_TAGE = 90;
const FREIMAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|gmx|web|t-online|icloud|me|aol|freenet|ebay|paypal|google|shopify|amazon|dhl|gls)\.[a-z.]+$/i;
export const RELEVANT_BETREFF = /best(ä|ae)tig|auftrag|\bab\b|rechnung|lieferschein|avis|bevestig|bestell|gutschrift|invoice|sendung|versand/i;
const AUTOMATISCH = /automatische antwort|auto-?reply|unzustellbar|undeliver|abwesen|out of office/i;

/** Domains (ohne eigene und Freemail) aus Adresslisten. */
export function domainsAusAdressen(adressen) {
  const d = new Set();
  for (const a of adressen) {
    const m = /@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(String(a).trim());
    if (!m) continue;
    const dom = m[1].toLowerCase();
    if (EIGENE_ABSENDER.test(`@${dom}`) || FREIMAIL.test(dom)) continue;
    d.add(dom);
  }
  return [...d].sort();
}

/** Ist der Betreff einer, den verkauf@ sehen muss (AB, Rechnung, Avis, Lieferschein ...)? */
export const istRelevant = betreff => RELEVANT_BETREFF.test(betreff) && !AUTOMATISCH.test(betreff);

/** Message-ID vergleichbar machen: ohne Leerraum und spitze Klammern, kleingeschrieben. */
export const normMid = s => String(s ?? '').replace(/\s+/g, '').replace(/^<|>$/g, '').toLowerCase();

const WEITER_VORSATZ = /^\s*(?:(?:fwd?|wg|wtr)\s*:\s*)+/i;

/** Betreff vergleichbar machen: ohne Fwd:/WG:, Leerraum vereinheitlicht, gekuerzt wie in `erwartet`. */
export const normBetreff = s => String(s ?? '').replace(WEITER_VORSATZ, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 90).trim();

/** Nachgeleitete Kopie aus Kopfzeilen: { betreff, zeit } oder null (fremder Absender, kein Fwd, keine Belegnummer). */
export function kopieAusKopf({ von, betreff, datum }) {
  if (!EIGENE_ABSENDER.test(von || '') || !WEITER_VORSATZ.test(betreff || '')) return null;
  const b = normBetreff(betreff);
  const zeit = Date.parse(datum);
  return /\d{4,}/.test(b) && Number.isFinite(zeit) ? { betreff: b, zeit } : null;
}

/**
 * Reiner Vergleich. `erwartet`: [{ mid, von, betreff, zeit }], `angekommen`: Iterable normierter
 * Message-IDs, `kopien`: [{ betreff, zeit }] aus kopieAusKopf. `alsKopie` ist in `angekommen` enthalten.
 * Ergebnis { erwartet, angekommen, alsKopie, fehlend, zuJung }.
 */
export function vergleiche({ erwartet = [], angekommen = [], kopien = [], jetzt = new Date(), karenzMin = KARENZ_MIN } = {}) {
  const da = angekommen instanceof Set ? angekommen : new Set(angekommen);
  const grenze = jetzt.getTime() - karenzMin * 60_000;
  const fehlend = [];
  let zuJung = 0;
  let ok = 0;
  let alsKopie = 0;
  for (const e of erwartet) {
    if (!e.mid) continue;
    if (da.has(normMid(e.mid))) { ok++; continue; }
    const zeit = new Date(e.zeit).getTime();
    const betreff = normBetreff(e.betreff);
    if (kopien.some(k => k.betreff === betreff && k.zeit >= zeit)) { ok++; alsKopie++; continue; }
    // Gemerktes (`seit`) war schon faellig: auch bei zurueckgestellter Uhr nicht zu jung.
    if (!e.seit && zeit > grenze) { zuJung++; continue; }
    fehlend.push(e);
  }
  fehlend.sort((a, b) => new Date(a.zeit) - new Date(b.zeit));
  return { erwartet: erwartet.length, angekommen: ok, alsKopie, fehlend, zuJung };
}

/**
 * So lange bleibt eine fehlende Mail gemeldet, gezaehlt ab der ersten Meldung. Verschwundene Belege kamen bis zu
 * gut einen Tag spaeter zurueck; 14 Tage decken dazu Feiertage und Betriebsruhe ab, ohne dass ein nie
 * gefundener Beleg den Dienst fuer immer rot haelt.
 */
export const MERK_TAGE = 14;
const TAG_MS = 86_400_000;

/** Gemerkte fehlende Mails lesen: { offen, fehler }. Fehlt die Datei: leer. Kaputt: leer und `fehler`, nie Abbruch. */
export function leseGemerkt(datei, jetzt = new Date()) {
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) {
    return { offen: [], fehler: e.code === 'ENOENT' ? null : `nicht lesbar (${e.code || 'Fehler'})` };
  }
  let liste;
  try { liste = JSON.parse(text)?.offen; } catch { liste = null; }
  if (!Array.isArray(liste)) return { offen: [], fehler: 'kein gueltiger Inhalt' };
  const offen = [];
  for (const e of liste) {
    if (!e || typeof e.mid !== 'string' || !normMid(e.mid) || !Number.isFinite(Date.parse(e.zeit))) continue;
    // Unbrauchbarer Beginn (fehlt, Zukunft): ab jetzt zaehlen, sonst liefe die Obergrenze nie ab.
    const seit = Date.parse(e.seit) <= jetzt.getTime() ? e.seit : jetzt.toISOString();
    offen.push({ mid: e.mid, von: String(e.von ?? ''), betreff: String(e.betreff ?? ''), zeit: e.zeit, seit });
  }
  const weg = liste.length - offen.length;
  return { offen, fehler: weg ? `${weg} unbrauchbare Eintraege uebergangen` : null };
}

/** Atomar schreiben, nur fuer den Benutzer lesbar (Absender und Betreff stehen darin). */
export function schreibeGemerkt(datei, offen, jetzt = new Date()) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ schema: 1, zeit: jetzt.toISOString(), offen }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
}

/** Gemerktes in weiter zu Pruefendes und Abgelaufenes (Obergrenze) teilen. */
export function teileGemerkt(offen, jetzt = new Date()) {
  const abgelaufen = offen.filter(e => jetzt.getTime() - Date.parse(e.seit) >= MERK_TAGE * TAG_MS);
  return { aktiv: offen.filter(e => !abgelaufen.includes(e)), abgelaufen };
}

/** Wie viele Tage verkauf@ durchsucht werden muss, damit auch die aelteste gemerkte Mail gefunden wuerde. */
export function suchTage(aktiv, tage, jetzt = new Date()) {
  const aelteste = Math.max(0, ...aktiv.map(e => Math.ceil((jetzt.getTime() - Date.parse(e.zeit)) / TAG_MS)));
  return Math.max(tage, Math.min(aelteste, MERK_TAGE + tage));
}

/** Erwartete Mails um die gemerkten ergaenzen, jede Message-ID einmal (der gemerkte Eintrag gilt). */
export function mitGemerkten(erwartet, aktiv) {
  const da = new Set(aktiv.map(e => normMid(e.mid)));
  return [...aktiv, ...erwartet.filter(e => !da.has(normMid(e.mid)))];
}

/** Neuer Merkstand nach dem Vergleich: { offen, gefunden }. `seit` bleibt vom ersten Mal. */
export function naechsterMerkstand(aktiv, fehlend, jetzt = new Date()) {
  const seit = new Map(aktiv.map(e => [normMid(e.mid), e.seit]));
  const offen = fehlend.map(({ mid, von, betreff, zeit }) => ({ mid, von, betreff, zeit, seit: seit.get(normMid(mid)) || jetzt.toISOString() }));
  const nochOffen = new Set(offen.map(e => normMid(e.mid)));
  return { offen, gefunden: aktiv.filter(e => !nochOffen.has(normMid(e.mid))) };
}

/** Gmail: fremde Mails mit dem Label der Weiterleitungsfilter aus den letzten `tage` Tagen. */
export async function erwartetAusGmail(zugang, { tage = STANDARD_TAGE, label = WEITERLEITUNGS_LABEL, verbindenOpt = {} } = {}) {
  const q = `label:${label} newer_than:${tage}d -in:sent`;
  return mitNurLesen(zugang, async (s) => {
    const uids = await s.suche(q);
    const aus = [];
    for (const uid of uids) {
      const k = kopfzeilen((await s.kopf(uid)).toString('utf8'));
      const von = dekodiereKopf(k.from || '');
      if (EIGENE_ABSENDER.test(von)) continue;
      aus.push({ mid: k['message-id'] || '', von: von.slice(0, 80), betreff: dekodiereKopf(k.subject || '').slice(0, 100), zeit: new Date(k.date || Date.now()).toISOString() });
    }
    return aus;
  }, verbindenOpt);
}

/**
 * Gmail im Lieferanten-Modus: Mails mit Label (wie erwartetAusGmail, jeder Betreff) plus Mails von
 * Lieferanten-Domains mit relevantem Betreff. `ohneFilter` = Mail traegt das Label nicht, der Filter
 * hat sie nie erfasst. Ergebnis { erwartet, domains }.
 */
export async function erwartetAusGmailLieferanten(zugang, { tage = STANDARD_TAGE, label = WEITERLEITUNGS_LABEL, domainsExtra = [], domainsOhne = [], verbindenOpt = {} } = {}) {
  return mitNurLesen(zugang, async (s) => {
    const labelUids = await s.suche(`label:${label} newer_than:${DOMAIN_TAGE}d -in:sent`);
    const adressen = (await s.absender(labelUids)).flatMap(e => e.adressen || []);
    const ohne = new Set(domainsOhne.map(x => String(x).toLowerCase()));
    const domains = [...new Set([...domainsAusAdressen(adressen), ...domainsExtra.map(x => String(x).toLowerCase())])].filter(d => !ohne.has(d)).sort();
    const mitLabel = new Set(await s.suche(`label:${label} newer_than:${tage}d -in:sent`));
    const domUids = domains.length ? await s.suche(`from:(${domains.map(d => `@${d}`).join(' OR ')}) newer_than:${tage}d -in:sent`) : [];
    const aus = [];
    for (const uid of new Set([...mitLabel, ...domUids])) {
      const k = kopfzeilen((await s.kopf(uid)).toString('utf8'));
      const von = dekodiereKopf(k.from || '');
      const betreff = dekodiereKopf(k.subject || '');
      if (EIGENE_ABSENDER.test(von)) continue;
      const hatLabel = mitLabel.has(uid);
      if (!hatLabel && !istRelevant(betreff)) continue;
      aus.push({ mid: k['message-id'] || '', von: von.slice(0, 80), betreff: betreff.slice(0, 100), zeit: new Date(k.date || Date.now()).toISOString(), ohneFilter: !hatLabel });
    }
    return { erwartet: aus, domains };
  }, verbindenOpt);
}

/** Ordnernamen aus LIST-Zeilen (roh, ohne Dekodierung von Umlauten – so wie der Server sie nennt). */
export function ordnerAusList(zeilen) {
  const aus = [];
  for (const z of zeilen) {
    const m = /^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (.+)$/i.exec(z);
    if (!m || /\\Noselect/i.test(m[1])) continue;
    aus.push(m[2].trim().replace(/^"(.*)"$/, '$1'));
  }
  return aus;
}

/** IONOS-Postfach, letzte `tage` + 1 Tage, alle Ordner: { ids: Message-IDs (normiert), kopien: nachgeleitete Kopien }. */
export async function angekommenAusLaden(zugang, { tage = STANDARD_TAGE, jetzt = new Date(), verbinden, zeitLimitMs = 120_000 } = {}) {
  const v = await verbinde({ host: zugang.host, port: zugang.port, verbinden, zeitLimitMs });
  const ids = new Set();
  const kopien = [];
  try {
    await anmelden(v, zugang);
    const ordner = ordnerAusList(pruefe(await v.befehl('LIST "" "*"'), 'LIST').zeilen);
    const seit = new Date(jetzt.getTime() - (tage + 1) * 86_400_000);
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const datum = `${seit.getUTCDate()}-${MON[seit.getUTCMonth()]}-${seit.getUTCFullYear()}`;
    for (const name of ordner) {
      const ex = await v.befehl(`EXAMINE ${imapText(name)}`);
      if (ex.status !== 'OK') continue;
      if (!/\[READ-ONLY\]/i.test(ex.text || '')) throw new Error('IONOS-Ordner nicht schreibgeschuetzt geoeffnet – Abbruch');
      const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH SINCE ${datum}`), 'SEARCH').zeilen);
      for (let i = 0; i < uids.length; i += 200) {
        const r = pruefe(await v.befehl(`UID FETCH ${uids.slice(i, i + 200).join(',')} (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID FROM SUBJECT DATE)])`), 'FETCH');
        for (const e of r.eintraege) {
          if (!e.literale[0]) continue;
          const k = kopfzeilen(e.literale[0].toString('utf8'));
          if (k['message-id']) ids.add(normMid(k['message-id']));
          const kopie = kopieAusKopf({ von: dekodiereKopf(k.from || ''), betreff: dekodiereKopf(k.subject || ''), datum: k.date });
          if (kopie) kopien.push(kopie);
        }
      }
    }
  } finally {
    await v.schliessen();
  }
  return { ids, kopien };
}

/** Netzstoerung (Zeitlimit, Verbindung weg), bei der ein zweiter Versuch sinnvoll ist? Nie bei Anmeldung oder Befehlsfehlern. */
export function istVoruebergehend(e) {
  return /Zeitlimit|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|EHOSTUNREACH|ENETUNREACH|socket hang up|Verbindung (?:beendet|geschlossen|getrennt)/i.test(`${e?.code || ''} ${e?.message || e}`);
}

/**
 * Fuehrt `arbeit` aus und wiederholt sie bei einer Netzstoerung genau einmal (frische Verbindung).
 * Ohne das blieb der Dienst nach einem einzelnen IMAP-Zeitlimit bis zum naechsten Takt rot (22.12.2026).
 */
export async function mitEinemNeuversuch(arbeit, { warteMs = 15_000, melde = () => {} } = {}) {
  try {
    return await arbeit();
  } catch (e) {
    if (!istVoruebergehend(e)) throw e;
    melde(e);
    await new Promise(r => setTimeout(r, warteMs));
    return arbeit();
  }
}

/** Kurztext fuer Meldungen: je fehlender Mail eine Zeile; ohne Filter und mit Filter getrennt. */
export function berichtText(erg) {
  const zeile = f => `  ${String(f.zeit).slice(0, 16).replace('T', ' ')} | ${f.von} | ${f.betreff}`;
  const ohne = erg.fehlend.filter(f => f.ohneFilter);
  const mit = erg.fehlend.filter(f => !f.ohneFilter);
  const kopf = `Zustellung kontakt@ -> verkauf@: ${erg.angekommen} von ${erg.erwartet} angekommen${erg.alsKopie ? ` (${erg.alsKopie} nur als nachgeleitete Kopie)` : ''}, ${erg.fehlend.length} fehlen${erg.zuJung ? `, ${erg.zuJung} noch zu jung` : ''}.`;
  if (!ohne.length) return [kopf, ...mit.map(zeile)].join('\n');
  return [kopf,
    `Filter griff nie (kein Label, Absender nicht im Gmail-Filter): ${ohne.length}`, ...ohne.map(zeile),
    ...(mit.length ? [`Filter griff, Mail kam nicht an: ${mit.length}`, ...mit.map(zeile)] : [])].join('\n');
}
