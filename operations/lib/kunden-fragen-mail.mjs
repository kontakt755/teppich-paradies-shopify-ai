/**
 * Kunden nach Produkt fragen - Tagesmail an den Laden (Inhaber 08.12.2026): "Die Verkaeufer im Laden bekommen eine
 * vorbereitete E-Mail mit 2 bis 5 Kunden pro Tag." Eine INTERNE Mail an das Laden-Postfach, werktags (Mo-Fr) einmal
 * ab 8:00 Uhr. Die Kunden sind genau die der Tagesliste im Dashboard (docs/ai-dashboard/lib/muster-anrufe.mjs
 * heuteFragen) - dort wird das Ergebnis mit einem Klick eingetragen.
 *
 * Dateien (unter $TP_PRIVAT_DIR/sekretaer/, nur diese schreibt der Lauf):
 *   kunden-fragen.json        { "aktiv": true, "an": "<Adresse>", "link": "<Dashboard-URL>", "anzahl": 5 } - Schalter;
 *                             fehlt er oder steht aktiv nicht auf true, wird die Mail nur vorbereitet (Vorschau im Journal)
 *   kunden-fragen-mails.json  Journal je Tag: vorbereitet | reserviert -> gesendet | unklar (nie doppelt, unklar nie wiederholt)
 * Empfaenger: `an` der Konfig, sonst `verkaufAn` der Rechnungspruefung - wie die Zuschnitt-Bitte.
 * Kundendaten: Name, Bestellnummer, Muster und - nur wenn der Anruf freigegeben ist - die Telefonnummer (die Liste
 * liefert sie sonst gar nicht). Keine Anschrift.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { heuteFragen, FRAGEN_JE_TAG } from '../../docs/ai-dashboard/lib/muster-anrufe.mjs';
import { leseEinstellungen, einstellungenPfad } from './rechnungspruefung.mjs';
import { lesePostfach, postfachPfad } from './nachfass-versand.mjs';
import { sendeMail, adresse } from './smtp.mjs';
import { leseTelegram } from './sekretaer.mjs';

/** Ab dieser Stunde (Berlin) geht die Mail raus - vor Ladenoeffnung gelesen. */
export const MAIL_AB_STUNDE = 8;

const privatDirVon = dir => dir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
export const kundenFragenKonfigPfad = dir => path.join(privatDirVon(dir), 'sekretaer', 'kunden-fragen.json');
export const kundenFragenJournalPfad = dir => path.join(privatDirVon(dir), 'sekretaer', 'kunden-fragen-mails.json');

/** Nur eine FEHLENDE Datei gilt als Vorgabe; eine beschaedigte wirft (nie still leer, sonst ginge die Mail doppelt raus). */
function lesen(file, vorgabe) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return vorgabe;
    throw new Error(`Kunden fragen: ${path.basename(file)} nicht lesbar`);
  }
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new Error(`Kunden fragen: ${path.basename(file)} beschädigt – nichts wird gesendet`); }
}

function schreiben(file, wert) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Berliner Tag (JJJJ-MM-TT), Stunde und Wochentag (0 = So). */
function berlin(d) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(d).map(p => [p.type, p.value]));
  return { tag: `${teile.year}-${teile.month}-${teile.day}`, stunde: Number(teile.hour), wochentag: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(teile.weekday) };
}

const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const basisLink = (link) => {
  if (!link) return null;
  try { const u = new URL(link); return `${u.origin}${u.pathname.replace(/\/+$/, '')}`; } catch { return null; }
};
const nummer = z => String(z.orderNames?.[0] || '').replace(/^#/, '');

/**
 * Betreff und Text der Tagesmail. Kein Versand. Reiner Text (das Laden-Postfach liest Thunderbird), deshalb klare
 * Bloecke statt Tabelle: je Kunde Name und Nummer, wie erreichen, welche Muster, ein Link direkt zum Eintragen.
 * @param {{ zeilen: object[] }} tag  Ergebnis von heuteFragen()
 */
export function kundenFragenMail(tag, { jetzt = new Date(), link = null } = {}) {
  const offen = (tag?.zeilen || []).filter(z => !z.erledigtHeute);
  if (!offen.length) return null;
  const b = berlin(jetzt);
  const datum = `${WOCHENTAG[b.wochentag]}, ${b.tag.slice(8, 10)}.${b.tag.slice(5, 7)}.`;
  const basis = basisLink(link);
  const ziel = q => (basis ? `${basis}/#/kunden?${new URLSearchParams({ tab: 'anrufe', ...(q ? { aq: q } : {}) })}` : null);
  const strich = '─'.repeat(40);
  const bloecke = offen.map((z, i) => [
    `${i + 1}. ${z.kundenname || 'Kunde'}  ·  Bestellung ${z.orderNames.join(', ')}`,
    z.telefon ? `   Anrufen: ${z.telefon}` : z.email ? '   Kein Anruf: Rückfrage-Mail im Dashboard öffnen' : '   Weder Telefon noch E-Mail – im Dashboard ansehen',
    z.muster?.length ? `   Muster: ${z.muster.join(' · ')}` : null,
    `   Seit ${z.tage} ${z.tage === 1 ? 'Tag' : 'Tagen'} beim Kunden${z.rueckrufWunsch ? ' · hat um Rückruf gebeten' : ''}${z.versuche ? ` · ${z.versuche}. Versuch` : ''}`,
    ziel(nummer(z)) ? `   Ergebnis eintragen: ${ziel(nummer(z))}` : null,
  ].filter(Boolean).join('\n'));
  return {
    betreff: offen.length === 1 ? `Heute 1 Kunde nach seinen Mustern fragen (${datum})` : `Heute ${offen.length} Kunden nach ihren Mustern fragen (${datum})`,
    text: [
      'Hallo,', '',
      `heute bitte ${offen.length === 1 ? 'diesen Kunden' : `diese ${offen.length} Kunden`} fragen, wie ihnen die Muster gefallen:`,
      '„Guten Tag, hier ist … vom Teppich Paradies in Oranienburg. Sie hatten Muster von uns –',
      'wie gefallen sie Ihnen, haben Sie sich schon entschieden?“', '',
      strich,
      ...bloecke.flatMap(x => [x, strich]),
      '',
      'Danach im Dashboard das Ergebnis anklicken (ein Klick: Nicht erreicht, Überlegt noch, Will bestellen,',
      'Hat bestellt, Gefällt nicht, Zu teuer, Woanders gekauft). Oben gibt es eine Suche nach Name oder Nummer.',
      ...(ziel() ? ['', `Zur Liste: ${ziel()}`] : []),
      '', 'Diese Mail kommt jeden Werktag automatisch aus dem Control Center.',
    ].join('\n'),
  };
}

/**
 * Ein Lauf (Dienst, alle 15 Minuten). Hoechstens eine Mail je Berliner Tag, Mo-Fr ab MAIL_AB_STUNDE.
 * @param {{ dir?: string, holeListe: () => object, jetzt?: Date, senden?: Function }} o
 *   holeListe: Ergebnis von /api/kunden/muster-anrufe (verfuegbar + musterAnrufliste)
 */
export async function kundenFragenLauf({ dir, holeListe, jetzt = new Date(), senden = sendeMail } = {}) {
  const privat = privatDirVon(dir);
  const b = berlin(jetzt);
  if (b.wochentag === 0 || b.wochentag === 6 || b.stunde < MAIL_AB_STUNDE) return { status: 'nicht-jetzt' };
  const konfig = lesen(kundenFragenKonfigPfad(privat), { aktiv: false });
  const journal = lesen(kundenFragenJournalPfad(privat), { version: 1, tage: {} });
  if (!journal.tage || typeof journal.tage !== 'object') throw new Error('Kunden fragen: Journal beschädigt – nichts wird gesendet');
  const eintrag = journal.tage[b.tag];
  if (eintrag && eintrag.status !== 'vorbereitet') return { status: 'schon-erledigt', tag: b.tag, stand: eintrag.status };

  const liste = holeListe();
  if (!liste?.verfuegbar) return { status: 'daten-fehlen' };
  const tag = heuteFragen(liste, { jetzt, anzahl: konfig.anzahl ?? FRAGEN_JE_TAG });
  const link = (typeof konfig.link === 'string' && konfig.link.trim()) || (() => { try { const t = leseTelegram(privat); return t.ok ? t.link : null; } catch { return null; } })();
  const mail = kundenFragenMail(tag, { jetzt, link });
  const sichern = () => schreiben(kundenFragenJournalPfad(privat), journal);
  if (!mail) return { status: 'niemand-dran' };

  const einstellungen = (() => { try { return leseEinstellungen(einstellungenPfad(privat)); } catch { return { verkaufAn: null }; } })();
  const an = adresse(konfig.an) || adresse(einstellungen.verkaufAn);
  const kunden = tag.zeilen.filter(z => !z.erledigtHeute).map(z => z.orderNames[0]);
  if (konfig.aktiv !== true || !an) {
    // Trockenlauf: nur die fertige Mail ins Journal (Vorschau), nichts gesendet.
    journal.tage[b.tag] = { status: 'vorbereitet', am: jetzt.toISOString(), an: an || null, kunden, betreff: mail.betreff, text: mail.text };
    sichern();
    return { status: konfig.aktiv === true ? 'ohne-empfaenger' : 'inaktiv', kunden: kunden.length };
  }

  const pf = lesePostfach(postfachPfad(privat));
  if (!pf.zugang) return { status: 'postfach-fehlt', hinweis: pf.hinweis };
  const neu = { status: 'reserviert', am: jetzt.toISOString(), an, kunden, betreff: mail.betreff, messageId: `<${randomUUID()}@${pf.zugang.absender.split('@')[1]}>` };
  // Die Reservierung steht vor SMTP auf der Platte: stuerzt der Prozess dazwischen ab, geht nie doppelt etwas raus.
  journal.tage[b.tag] = neu; sichern();
  try {
    await senden(pf.zugang, { von: { name: pf.zugang.absenderName, adresse: pf.zugang.absender }, an: [an], betreff: mail.betreff, text: mail.text, messageId: neu.messageId, datum: jetzt });
  } catch (e) {
    neu.status = 'unklar'; neu.fehler = String(e?.message || e).slice(0, 120); sichern();
    return { status: 'unklar', fehler: neu.fehler };
  }
  neu.status = 'gesendet'; neu.gesendetAm = jetzt.toISOString(); sichern();
  return { status: 'gesendet', kunden: kunden.length };
}
