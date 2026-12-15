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
 * Nur lesend: Gmail ueber mitNurLesen (EXAMINE, BODY.PEEK), IONOS ueber EXAMINE + BODY.PEEK.
 * Kein STORE, COPY, MOVE oder EXPUNGE, kein Versand. Das Passwort geht nur in den LOGIN-Befehl.
 */
import { mitNurLesen, verbinde, anmelden, pruefe, imapText, suchErgebnis } from './imap-lesen.mjs';
import { kopfzeilen, dekodiereKopf } from './laden-mails.mjs';

export const KARENZ_MIN = 30;
export const STANDARD_TAGE = 3;
export const WEITERLEITUNGS_LABEL = 'Laden-Test';
export const EIGENE_ABSENDER = /(@|\.)(teppich-paradies\.net|tp-oranienburg\.de)\b/i;

/** Message-ID vergleichbar machen: ohne Leerraum und spitze Klammern, kleingeschrieben. */
export const normMid = s => String(s ?? '').replace(/\s+/g, '').replace(/^<|>$/g, '').toLowerCase();

/**
 * Reiner Vergleich. `erwartet`: [{ mid, von, betreff, zeit }], `angekommen`: Iterable normierter
 * Message-IDs. Ergebnis { erwartet, angekommen, fehlend, zuJung }.
 */
export function vergleiche({ erwartet = [], angekommen = [], jetzt = new Date(), karenzMin = KARENZ_MIN } = {}) {
  const da = angekommen instanceof Set ? angekommen : new Set(angekommen);
  const grenze = jetzt.getTime() - karenzMin * 60_000;
  const fehlend = [];
  let zuJung = 0;
  let ok = 0;
  for (const e of erwartet) {
    if (!e.mid) continue;
    if (da.has(normMid(e.mid))) { ok++; continue; }
    if (new Date(e.zeit).getTime() > grenze) { zuJung++; continue; }
    fehlend.push(e);
  }
  fehlend.sort((a, b) => new Date(a.zeit) - new Date(b.zeit));
  return { erwartet: erwartet.length, angekommen: ok, fehlend, zuJung };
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

/** IONOS-Postfach: alle Message-IDs der letzten `tage` + 1 Tage aus allen Ordnern (normiert). */
export async function angekommenAusLaden(zugang, { tage = STANDARD_TAGE, jetzt = new Date(), verbinden, zeitLimitMs = 120_000 } = {}) {
  const v = await verbinde({ host: zugang.host, port: zugang.port, verbinden, zeitLimitMs });
  const ids = new Set();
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
        const r = pruefe(await v.befehl(`UID FETCH ${uids.slice(i, i + 200).join(',')} (BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])`), 'FETCH');
        for (const e of r.eintraege) {
          const m = e.literale[0] && kopfzeilen(e.literale[0].toString('utf8'))['message-id'];
          if (m) ids.add(normMid(m));
        }
      }
    }
  } finally {
    await v.schliessen();
  }
  return ids;
}

/** Kurztext fuer Meldungen: je fehlender Mail eine Zeile. */
export function berichtText(erg) {
  const kopf = `Zustellung kontakt@ -> verkauf@: ${erg.angekommen} von ${erg.erwartet} angekommen, ${erg.fehlend.length} fehlen${erg.zuJung ? `, ${erg.zuJung} noch zu jung` : ''}.`;
  return [kopf, ...erg.fehlend.map(f => `  ${String(f.zeit).slice(0, 16).replace('T', ' ')} | ${f.von} | ${f.betreff}`)].join('\n');
}
