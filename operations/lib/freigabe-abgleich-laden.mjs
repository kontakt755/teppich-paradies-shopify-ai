/**
 * Zweite Quelle des Freigaben-Abgleichs (w-689): Kollegen antworten auch aus verkauf@ (IONOS), das sieht der
 * Gmail-Verlauf nicht. Eine Kundenmail gilt als beantwortet, wenn NACH ihrem Eingang im Gesendet-Ordner von verkauf@
 * eine Mail an genau ihre Kundenadresse (Reply-To, sonst From) liegt und
 *   - In-Reply-To/References ihre Message-ID nennt, oder
 *   - die Mail ganz ohne Bezug ist (neue Mail), denselben Betreffkern traegt und nur zu EINER offenen Kundenmail passt.
 * Eine Antwort mit Bezug auf eine andere Mail, eine Weiterleitung oder eine automatische Antwort schliesst nie.
 *
 * Nur lesend an beiden Postfaechern: EXAMINE und BODY.PEEK, nur Kopfzeilen.
 */

import { mitNurLesen, verbinde, anmelden, pruefe, imapText, suchErgebnis, ordnerMitKennzeichen } from './imap-lesen.mjs';
import { absenderAusFrom, dekodiereKopf, internaldate, kopfzeilen } from './laden-mails.mjs';
import { EIGENE_ABSENDER, ordnerAusList } from './zustellung-abgleich.mjs';

/** Kuerzere Betreffkerne ("Frage", "Anfrage") sagen nichts darueber, welcher Vorgang gemeint ist. */
const KERN_MIN = 12;

const betreffKern = s => String(s ?? '').replace(/^(\s*(re|aw|antw)\s*:)+/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const istWeiterleitung = s => /^(\s*(re|aw|antw)\s*:)*\s*(fwd?|wg|wtr)\s*:/i.test(String(s ?? ''));

/**
 * @param {{ mailId: string, adresse: string|null, messageId: string|null, betreff: string, am: number }[]} mails  offene Kundenmails
 * @param {{ an: string[], am: number, bezug: string[], betreff: string, automatisch: boolean }[]} gesendet  Gesendet-Ordner verkauf@
 * @returns {string[]} mailIds, die eindeutig beantwortet sind
 */
export function beantwortetAusLaden(mails, gesendet) {
  const beantwortet = new Set();
  const passt = (m, g) => m.adresse && Number.isFinite(m.am) && g.am > m.am && g.an.includes(m.adresse) && !g.automatisch && !istWeiterleitung(g.betreff);
  for (const g of gesendet) {
    const faellig = mails.filter(m => passt(m, g));
    if (g.bezug.length) {
      for (const m of faellig) if (m.messageId && g.bezug.includes(m.messageId)) beantwortet.add(m.mailId);
      continue;
    }
    const kern = betreffKern(g.betreff);
    if (kern.length < KERN_MIN) continue;
    const gleich = faellig.filter(m => betreffKern(m.betreff) === kern);
    if (gleich.length === 1) beantwortet.add(gleich[0].mailId);
  }
  return mails.filter(m => beantwortet.has(m.mailId)).map(m => m.mailId);
}

const messageIds = text => String(text ?? '').toLowerCase().match(/<[^<>\s]+>/g) || [];
const adressen = text => (String(text ?? '').replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[^\s<>,;()]+@[^\s<>,;()]+/g) || []).map(a => a.toLowerCase());

/** Kopfdaten der Kundenmails aus Gmail. Nicht (eindeutig) auffindbare Mails fehlen - ihre Karte bleibt offen. */
function kundenMails(zugang, mailIds, mitNurLesenFn) {
  return mitNurLesenFn(zugang, async (s) => {
    const aus = [];
    for (const mailId of mailIds) {
      const uids = await s.sucheId(mailId);
      if (uids.length !== 1) continue;
      const [d] = await s.daten(uids);
      const k = kopfzeilen((await s.kopf(uids[0])).toString('utf8'));
      const { adresse } = absenderAusFrom(k['reply-to'] || k.from);
      aus.push({
        mailId,
        adresse: adresse && !EIGENE_ABSENDER.test(adresse) ? adresse : null,
        messageId: messageIds(k['message-id'])[0] || null,
        betreff: dekodiereKopf(k.subject || ''),
        am: Date.parse(internaldate(d?.eingang) ?? ''),
      });
    }
    return aus;
  });
}

const MONAT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Kopfzeilen des Gesendet-Ordners von verkauf@ ab dem Tag `seitMs` (ein Tag Puffer fuer Zeitzonen). */
export async function gesendetAusLaden(zugang, seitMs, verbindeFn = verbinde) {
  const v = await verbindeFn({ host: zugang.host, port: zugang.port, zeitLimitMs: 90_000 });
  try {
    await anmelden(v, zugang);
    const liste = pruefe(await v.befehl('LIST "" "*"'), 'LIST').zeilen;
    const ordner = ordnerMitKennzeichen(liste, '\\Sent') || ordnerAusList(liste).find(n => n === 'Gesendete Objekte');
    if (!ordner) throw new Error('Ordner „Gesendete Objekte“ nicht gefunden');
    const offen = pruefe(await v.befehl(`EXAMINE ${imapText(ordner)}`), 'EXAMINE');
    if (!/\[READ-ONLY\]/i.test(offen.text || '')) throw new Error('Gesendet-Ordner nicht schreibgeschützt geöffnet – Abbruch');
    const s = new Date(seitMs - 86_400_000);
    const uids = suchErgebnis(pruefe(await v.befehl(`UID SEARCH SINCE ${s.getUTCDate()}-${MONAT[s.getUTCMonth()]}-${s.getUTCFullYear()}`), 'SEARCH').zeilen);
    const aus = [];
    for (let i = 0; i < uids.length; i += 200) {
      const r = pruefe(await v.befehl(`UID FETCH ${uids.slice(i, i + 200).join(',')} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (TO SUBJECT IN-REPLY-TO REFERENCES AUTO-SUBMITTED)])`), 'FETCH');
      for (const e of r.eintraege) {
        if (!e.literale[0]) continue;
        const am = Date.parse(internaldate(/\bINTERNALDATE "([^"]*)"/i.exec(e.aussen)?.[1]) ?? '');
        if (!Number.isFinite(am)) continue;
        const k = kopfzeilen(e.literale[0].toString('utf8'));
        aus.push({
          an: adressen(k.to), am,
          bezug: messageIds(`${k['in-reply-to'] || ''} ${k.references || ''}`),
          betreff: dekodiereKopf(k.subject || ''),
          automatisch: Boolean(k['auto-submitted'] && !/^no$/i.test(k['auto-submitted'])),
        });
      }
    }
    return aus;
  } finally {
    await v.schliessen();
  }
}

/** Welche dieser Kundenmails (Gmail-Kennungen) sind aus verkauf@ beantwortet? Wirft bei jedem Postfachfehler. */
export async function ladenAntworten({ gmailZugang, ladenZugang, mailIds, mitNurLesenFn = mitNurLesen, verbindeFn = verbinde }) {
  if (!mailIds.length) return [];
  const mails = (await kundenMails(gmailZugang, mailIds, mitNurLesenFn)).filter(m => m.adresse && Number.isFinite(m.am));
  if (!mails.length) return [];
  return beantwortetAusLaden(mails, await gesendetAusLaden(ladenZugang, Math.min(...mails.map(m => m.am)), verbindeFn));
}
