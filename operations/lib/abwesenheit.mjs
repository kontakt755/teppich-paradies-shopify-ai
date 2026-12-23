/**
 * Abwesenheitsantwort auf eine Bestellmail (Benutzer 16.12.2026: "soll automatisch gelesen und
 * erledigt werden, sodass man nicht bestellt, ohne eine Antwort zu bekommen").
 *
 * Kommt auf unsere Mail "Bestellung ... #1234" eine automatische Antwort, wird zuerst gewartet
 * (WARTE_MIN). Hat der Lieferant bis dahin mit der Bestellnummer geantwortet, passiert nichts.
 * Sonst geht die Bestellung genau einmal an die in der Notiz genannte Vertretung - aber nur, wenn
 * dort genau eine Adresse derselben Domain steht und die Bestellmail keinen Anhang hat. In jedem
 * anderen Fall geht nur eine Meldung raus.
 *
 * Die Notiz ist fremder Text: aus ihr wird ausschliesslich diese eine Adresse gelesen. Der Text
 * der weitergesendeten Mail stammt ganz aus unserer eigenen gesendeten Bestellmail.
 */
import { leseMail } from './nachfass-antworten.mjs';
import { FREEMAIL } from '../../docs/ai-dashboard/lib/lieferbelege.mjs';

export const WARTE_MIN = 120;
export const MAX_TAGE = 3;
export const SUCHE_NOTIZEN = `subject:("Automatische Antwort" OR "Abwesenheit" OR "Abwesenheitsnotiz" OR "Automatic reply" OR "Out of Office") subject:Bestellung -from:me newer_than:${MAX_TAGE + 1}d`;

const PRAEFIX = /^(?:\s*(?:automatische antwort|abwesenheitsnotiz|abwesenheit|automatic reply|out of office|autoreply|auto-reply|aw|re)\s*:\s*)+/i;
const glatt = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const domain = a => String(a).split('@')[1] || '';
const datumVon = m => { const t = Date.parse(m.kopf.get('date')?.[0] || ''); return Number.isFinite(t) ? t : null; };
const empfaengerVon = m => [...new Set((`${m.kopf.get('to')?.join(',') || ''},${m.kopf.get('cc')?.join(',') || ''}`.toLowerCase().match(/[^\s<>"',;]+@[^\s<>"',;]+/g) || []))];

/** Eine Abwesenheitsnotiz auf eine Bestellmail, oder null. */
export function notizAus(roh) {
  const m = leseMail(roh);
  if (!m.absender || !PRAEFIX.test(m.betreff)) return null;
  const betreff = glatt(m.betreff.replace(PRAEFIX, ''));
  const nummern = [...new Set([...betreff.matchAll(/#\s?(\d{4,6})(?!\d)/g)].map(x => x[1]))];
  if (!/^(?:Muster)?bestellung\b/i.test(betreff) || !nummern.length) return null;
  const am = datumVon(m);
  if (am === null) return null;
  return { absender: m.absender, betreff, nummern, am, text: m.text };
}

/** Genau eine andere Adresse derselben Firmendomain im Text der Notiz, sonst null. */
export function vertretungAus(notiz, eigene = []) {
  const d = domain(notiz.absender);
  if (!d || FREEMAIL.includes(d)) return null;
  const meine = new Set(eigene.map(a => String(a).toLowerCase()));
  const gefunden = new Set((notiz.text.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [])
    .filter(a => a !== notiz.absender && !meine.has(a)));
  if (gefunden.size !== 1) return null;
  const [a] = gefunden;
  return domain(a) === d && !/^(?:no-?reply|noreply)@/.test(a) ? a : null;
}

export const schluessel = n => `${n.absender}|${n.betreff.toLowerCase()}`;

/**
 * Was ist mit dieser Notiz zu tun? Reine Funktion.
 * @param {object} p.notiz    aus notizAus()
 * @param {Buffer[]} p.mails  unsere gesendeten Mails und alle Mails der Lieferanten-Domain
 * @returns {{ tun: 'warten'|'fertig'|'melden'|'senden', grund: string, an?: string, text?: string }}
 */
export function entscheide({ notiz, mails, eigene, jetzt }) {
  const meine = new Set(eigene.map(a => String(a).toLowerCase()));
  const d = domain(notiz.absender);
  const alle = mails.map(leseMail);
  const originale = alle.filter(m => meine.has(m.absender) && glatt(m.betreff).toLowerCase() === notiz.betreff.toLowerCase()
    && empfaengerVon(m).includes(notiz.absender) && datumVon(m) !== null && datumVon(m) <= notiz.am + 300_000)
    .sort((a, b) => datumVon(b) - datumVon(a));
  const original = originale[0];
  if (!original) return { tun: 'melden', grund: 'Die zugehörige Bestellmail wurde nicht gefunden.' };
  const seit = datumVon(original);
  const nennt = m => notiz.nummern.some(n => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(m.betreff));
  if (alle.some(m => m.absender && domain(m.absender) === d && !m.automatisch && !PRAEFIX.test(m.betreff) && nennt(m) && datumVon(m) > seit)) {
    return { tun: 'fertig', grund: 'Lieferant hat bereits geantwortet.' };
  }
  const an = vertretungAus(notiz, eigene);
  if (alle.some(m => meine.has(m.absender) && nennt(m) && datumVon(m) > seit && empfaengerVon(m).some(e => domain(e) === d && e !== notiz.absender))) {
    return { tun: 'fertig', grund: 'Wurde schon an eine andere Adresse des Lieferanten gesendet.' };
  }
  if (!an) return { tun: 'melden', grund: 'In der Abwesenheitsnotiz steht keine eindeutige Vertretungsadresse.' };
  if (original.teile.some(t => t.anhang)) return { tun: 'melden', grund: `Die Bestellmail hat einen Anhang – bitte von Hand an ${an} weiterleiten.` };
  if (!original.text.trim()) return { tun: 'melden', grund: 'Der Text der Bestellmail ist nicht lesbar.' };
  if (jetzt - notiz.am < WARTE_MIN * 60_000) return { tun: 'warten', grund: 'Wartezeit läuft.' };
  const tag = new Date(seit).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  return {
    tun: 'senden', an, grund: 'Keine Antwort nach Abwesenheitsnotiz.',
    text: `Guten Tag,\n\nunsere Bestellung vom ${tag} ging an ${notiz.absender}. Von dort kam eine Abwesenheitsnotiz mit Verweis an Sie.\nBitte bearbeiten Sie die Bestellung und bestätigen Sie uns kurz den Eingang. Falls sie schon erfasst ist, bitte nicht doppelt ausführen.\n\n---------- Ursprüngliche Bestellung ----------\n${original.text.trim()}\n`,
  };
}
