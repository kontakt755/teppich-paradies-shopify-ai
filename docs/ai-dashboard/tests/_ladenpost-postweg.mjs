/**
 * Echter Postweg fuer den Monats-Haertetest (_ladenpost-monat.mjs, `postweg: 'imap'`): die Ladenpost liest, sucht,
 * verschiebt, sendet und legt ab wie im Betrieb (operations/lib/ladenpost.mjs und ladenpost-schreiben.mjs), nur steht am
 * anderen Ende der nachgebaute Mailserver (operations/tests/_ladenpost-server.mjs) und der SMTP-Versand ist eine Liste.
 * Dazu Outlook als zweites Programm am selben Postfach (`s.outlook`): sendet, verschiebt und loescht an der Ladenpost vorbei.
 * Nur erfundene Daten, kein Netz.
 */
import * as echt from '../../../operations/lib/ladenpost.mjs';
import * as schreib from '../../../operations/lib/ladenpost-schreiben.mjs';
import { kodiereKopf } from '../../../operations/lib/smtp.mjs';
import { mailserver } from '../../../operations/tests/_ladenpost-server.mjs';

const GUELTIG = 77; // UIDVALIDITY des nachgebauten Servers
const name64 = n => Buffer.from(n).toString('base64url');
const anzeige = (name, adresse) => (name ? `${/^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/["\\]/g, '')}"` : kodiereKopf(name)} <${adresse}>` : adresse);
const text1 = t => `("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" ${Buffer.byteLength(t)} 1 NIL NIL NIL NIL)`;
const pdf = (datei, bytes) => `("APPLICATION" "PDF" ("NAME" "${datei}") NIL NIL "BASE64" ${bytes} NIL ("ATTACHMENT" ("FILENAME" "${datei}")) NIL NIL)`;

/** Haengt den echten Postweg an die Attrappe `s` und gibt { lib, schreiben } fuer createLadenpost zurueck. */
export function echterPostweg(s, { laden }) {
  const ordner = { INBOX: {}, Gesendet: {}, Archiv: {}, Papierkorb: {}, Spam: {} };
  const server = mailserver(ordner, { nachDatum: true, jetzt: () => s.uhr });
  const o = { verbinden: server.verbinden };
  s.server = server;
  s.ziel = name64;
  const idVon = (ordnerName, uid) => echt.idBauen(ordnerName, GUELTIG, uid);
  const uidVon = id => { const x = echt.idLesen(id); return [x.ordner, x.uid]; };

  /** Eine Mail liegt im Postfach (ankommend oder aus der Vorgeschichte). `m` wie in der Attrappe, dazu an, kopie, antwortAn, anhang. */
  s.lege = m => {
    const uid = server.naechste++;
    const id = idVon(m.ordner, uid);
    const von = m.vonUns ? anzeige('Testladen', laden) : anzeige(m.name, m.von || m.adresse);
    const kopf = [
      `From: ${von}`, `To: ${m.an || (m.vonUns ? m.adresse : laden)}`, ...(m.kopie ? [`Cc: ${m.kopie}`] : []),
      ...(m.antwortAn ? [`Reply-To: ${m.antwortAn}`] : []), `Subject: ${kodiereKopf(m.betreff)}`, `Message-ID: ${m.messageId || `<${uid}@example.com>`}`,
    ].join('\r\n');
    const eintrag = { kopf: `${kopf}\r\n`, text: m.text || '', am: new Date(m.am), flaggen: new Set(m.beantwortet ? ['\\Seen', '\\Answered'] : m.gelesen ? ['\\Seen'] : []) };
    if (m.anhang) {
      const inhalt = Buffer.alloc(m.anhang.bytes, 65).toString('base64');
      Object.assign(eintrag, { struktur: `(${text1(eintrag.text)}${pdf(m.anhang.name, inhalt.length)} "MIXED" NIL NIL NIL NIL)`, teile: { 1: eintrag.text, 2: inhalt } });
    }
    ordner[m.ordner][uid] = eintrag;
    const neu = { ...m, id, messageId: m.messageId || `<${uid}@example.com>` };
    s.mails.set(id, neu);
    return neu;
  };
  /** Dieselbe Mail liegt nach einem Umzug unter neuer Kennung (UID des Zielordners). */
  const umgezogen = (alt, ziel, uid) => {
    const m = s.mails.get(alt);
    const id = idVon(ziel, uid);
    s.mails.delete(alt);
    if (m) s.mails.set(id, { ...m, id, ordner: ziel });
    s.beiUmzug?.(alt, id);
    s.umgezogen = id;
    return id;
  };
  const eigen = a => a.endsWith(laden.slice(laden.indexOf('@')));

  const lib = {
    ...echt,
    ordnerListe: z => echt.ordnerListe(z, o),
    juengsteMails: (z, x) => echt.juengsteMails(z, { ...x, ...o }),
    mailListe: (z, x, y) => echt.mailListe(z, x, { ...y, ...o }),
    mailLesen: (z, x, y) => echt.mailLesen(z, x, { ...y, ...o }),
    mailsMit: (z, a, x) => echt.mailsMit(z, a, { ...x, ...o }),
    anhaengeLesen: (z, x) => echt.anhaengeLesen(z, x, o),
    anhangLesen: (z, x) => echt.anhangLesen(z, x, o),
  };
  const schreiben = {
    ...schreib,
    markiereGelesen: (z, x) => schreib.markiereGelesen(z, x, o),
    verschiebe: async (z, x) => {
      const r = await schreib.verschiebe(z, x, o);
      umgezogen(x.id, r.nach, server.naechste - 1);
      return r;
    },
    sendeLadenmail: async (z, x) => {
      const vorher = server.naechste;
      const art = s.stoerung; s.stoerung = null;
      const versenden = async (_, mail) => {
        if (art === 'vorher') throw Object.assign(new Error('Verbindung weg'), { schritt: 'Verbindung' });
        const empfaenger = [...mail.an, ...(mail.bcc || [])].map(a => a.toLowerCase());
        const zu = { am: s.uhr.toISOString(), an: empfaenger, betreff: mail.betreff, antwortAuf: x.antwortAuf, versuch: s.versuch, dateien: mail.anhaenge.map(a => a.inhalt.length) };
        s.zugestellt.push(zu);
        s.beiZustellung?.(zu);
        if (art === 'unklar') throw Object.assign(new Error('Antwort fehlt'), { unklar: true });
        if (art === 'absturz') await new Promise(() => {});
        if (art === 'ablage') server.ohneAblage = true;
        return {};
      };
      const r = await schreib.sendeLadenmail(z, x, { ...o, versenden });
      server.ohneAblage = false;
      if (server.naechste > vorher) {
        const id = idVon('Gesendet', server.naechste - 1);
        const ziel = [...x.an, ...(x.kopie || [])].map(a => a.toLowerCase()).find(a => !eigen(a)) || x.an[0].toLowerCase();
        s.mails.set(id, { id, adresse: ziel, name: '', am: s.uhr.toISOString(), betreff: x.betreff, vonUns: true, intern: false, ordner: 'Gesendet', gelesen: true, art: 'aus', text: x.text });
      }
      return r;
    },
  };

  /** Outlook am selben Postfach. Die Ladenpost erfaehrt davon nur, was sie selbst im Postfach findet. */
  s.outlook = {
    nr: 0,
    sende({ an, kopie = '', betreff, auf = null }) {
      const adresse = an.toLowerCase();
      const m = s.lege({ adresse, name: '', am: s.uhr.toISOString(), betreff, vonUns: true, intern: false, ordner: 'Gesendet', gelesen: true, art: 'aus', kopie, text: 'Aus Outlook' });
      if (auf && s.mails.has(auf)) { const [box, uid] = uidVon(auf); ordner[box][uid]?.flaggen.add('\\Answered'); }
      const z = { am: m.am, an: [adresse, ...kopie.split(',').map(x => x.trim().toLowerCase()).filter(Boolean)], betreff, antwortAuf: auf, versuch: { wer: 'outlook', platz: 'outlook', seit: m.am, sendeId: `outlook-${(s.outlook.nr += 1)}` } };
      s.zugestellt.push(z);
      s.beiZustellung?.(z);
      return z;
    },
    verschiebe(id, ziel) {
      const [box, uid] = uidVon(id);
      const neu = server.naechste++;
      ordner[ziel][neu] = ordner[box][uid];
      delete ordner[box][uid];
      return umgezogen(id, ziel, neu);
    },
  };
  return { lib, schreiben };
}
