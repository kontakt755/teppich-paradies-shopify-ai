/**
 * Warnung "Als bestellt vermerkt, aber keine Bestellmail gefunden" (Benutzer 2026-12-23). Anlass: bei einer Bestellung
 * fiel erst nach neun Tagen auf, dass die Mail an den Lieferanten nie hinausging - im Control Center stand "bestellt".
 *
 * Quelle ist der Postfach-Abgleich (bestell-postfachabgleich.mjs, kontakt@). Bleibt danach eine Position ohne Mail,
 * wird zusaetzlich der Gesendet-Ordner von verkauf@ gelesen (nur lesend, nur Kopfzeilen, hoechstens stuendlich).
 *
 * Bestellmails nennen die Nummer nicht immer im Betreff. Nennt eine gesendete Mail an den Lieferanten Qualitaet und
 * Farbnummer genau einer offenen Bestellung, gilt sie als vermutlich bestellt: keine rote Warnung, das To-do
 * "AB fehlt" bleibt und fasst nach.
 *
 * Ergebnis: sekretaer/bestellt-ohne-mail.json, nur Kennungen. Das To-do baut docs/ai-dashboard/lib/todos.mjs.
 *
 * Nie geraten: ungeprueft (Nummer, Lieferant ohne bekannte Adresse, Abgleich zu alt) heisst keine Warnung.
 */
import fs from 'node:fs';
import path from 'node:path';
import { istLagerware } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { mitNurLesen } from './imap-lesen.mjs';
import { adressenAus, betreffNenntNummer, domainKarte, EIGENE_DOMAINS, kopfAuswerten, lieferantenFuer, MAX_TREFFER_JE_SUCHE, postfachBefund, POSTFACH_MAX_MIN } from './bestell-postfachabgleich.mjs';

const MIN = 60_000;
export const LADEN_PRUEFEN_MIN = 60;
/** Eine Bestellmail kann vor dem Haken hinausgegangen sein. */
const VORLAUF_TAGE = 14;
/** Notiz an der Bestellung, die sagt: ohne Mail bestellt. */
const OHNE_MAIL_NOTIZ = /telefon|angerufen|portal|online|whatsapp|vertreter|pers(ö|oe)nlich|vor ort/i;

/** Woerter im Produkttitel, die keine Qualitaet benennen. */
const GATTUNG = /^(kettel|ma(ß|ss)|raumma(ß|ss)|wunschma(ß|ss))?(teppich(boden|fliesen?)?|l(ä|ae)ufer|ma(ß|ss)|meterware|vinyl(boden)?|nach|auf|in|mit|und|für|rund|oval|gekettelt)$/i;

const worte = text => String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** { qualitaet, code } aus Titel und Farbe ("Beige (12A3)") oder null, wenn die Farbnummer fehlt. */
export function artikelKennung(position) {
  const code = /\(([^()]*\d[^()]*)\)\s*$/.exec(String(position?.farbe ?? ''))?.[1];
  const qualitaet = worte(position?.titel).filter(w => w.length > 2 && !GATTUNG.test(w)).pop();
  return code && worte(code).length === 1 && worte(code)[0].length > 1 && qualitaet ? { qualitaet, code: worte(code)[0] } : null;
}

export const ohneMailPfad = privat => path.join(privat, 'sekretaer', 'bestellt-ohne-mail.json');

export function leseOhneMail(privat) {
  try {
    const d = JSON.parse(fs.readFileSync(ohneMailPfad(privat), 'utf8'));
    return d && Array.isArray(d.faelle) && Number.isFinite(Date.parse(d.geprueftAm)) ? d : null;
  } catch { return null; }
}

/** Bestellte Ware, zu der weder eine Mail noch ein Beleg noch ein anderer Bestellweg bekannt ist. */
export function kandidatenOhneMail({ modell, statusAlle = {}, stammdaten, postfach, sendungen = [], jetzt = new Date() }) {
  const aus = [];
  const schluessel = p => { const k = p.istMuster ? null : artikelKennung(p); return k && p.lieferant ? `${p.lieferant}|${k.qualitaet}|${k.code}` : null; };
  // Derselbe Artikel in mehreren offenen Bestellungen: eine Mail ohne Nummer gehoert dann zu keiner eindeutig.
  const jeArtikel = new Map();
  for (const a of modell?.auftraege || []) if (a.offen && !a.storniert) for (const p of a.positionen || []) {
    const s = schluessel(p);
    if (s) jeArtikel.set(s, (jeArtikel.get(s) || new Set()).add(a.id));
  }
  const automatisch = new Set(sendungen.filter(s => ['gesendet', 'vermerkt'].includes(s.status)).map(s => `${s.orderId}|${s.lieferant}`));
  for (const a of modell?.auftraege || []) {
    if (!a.offen || a.storniert || a.testbestellung) continue;
    const andere = new Set((a.positionen || []).map(p => p.lieferant).filter(Boolean));
    for (const p of a.positionen || []) {
      const e = statusAlle[positionKey(a.id, p.lineItemId)];
      if (e?.status !== 'bestellt' || p.istMuster || p.eigenleistung || !p.lieferant || istLagerware(p, e)) continue;
      if (['portal', 'telefon'].includes(stammdaten?.lieferanten?.[p.lieferant]?.ware?.weg)) continue;
      const b = e.beschaffung || {};
      if (b.ab || b.liefertermin || b.wareneingang || Object.values(e.belegvermerke || {}).some(v => v?.belegId && !v.gesperrt)) continue;
      if (OHNE_MAIL_NOTIZ.test(`${b.bestellung?.notiz || ''} ${e.notiz || ''}`)) continue;
      if (automatisch.has(`${a.id}|${p.lieferant}`)) continue;
      const alle = postfachBefund(postfach, a.name, null, jetzt);
      if (!postfachBefund(postfach, a.name, p.lieferant, jetzt).geprueft) continue;
      // Auch beim Grosshaendler bestellt statt beim Hersteller: eine Mail an jemanden, der sonst nicht beteiligt ist, zaehlt.
      if (alle.treffer.some(t => !t.lieferant || t.lieferant === p.lieferant || !andere.has(t.lieferant))) continue;
      aus.push({ orderId: a.id, nummer: a.name, lineItemId: p.lineItemId, lieferant: p.lieferant, andere: [...andere], bestelltAm: e.bestelltAm || null,
        datum: a.datum || null, artikel: jeArtikel.get(schluessel(p))?.size === 1 ? artikelKennung(p) : null });
    }
  }
  return aus;
}

/** Bestellmails aus verkauf@ je Nummer: { "#1234": ["A"] }. */
export function ladenTreffer(kandidaten, gesendet, stammdaten) {
  const karte = domainKarte(stammdaten), aus = {};
  for (const nummer of new Set(kandidaten.map(k => k.nummer))) {
    const an = new Set(gesendet.filter(g => betreffNenntNummer(g.betreff, nummer)).flatMap(g => g.an.flatMap(x => [...lieferantenFuer(karte, x)])));
    if (an.size) aus[nummer] = [...an];
  }
  return aus;
}

/** Positionen, deren Artikel eine Mail an den Lieferanten im Betreff nennt - nach dem Kauf, ohne Bestellnummer, kein Muster. */
export function artikelTreffer(kandidaten, gesendet, stammdaten) {
  const karte = domainKarte(stammdaten);
  return kandidaten.filter(k => k.artikel && Number.isFinite(Date.parse(k.datum)) && gesendet.some(g => {
    if (!(g.am >= Date.parse(k.datum)) || /#\d{4}|muster/i.test(g.betreff)) return false;
    const w = worte(g.betreff);
    return w.includes(k.artikel.qualitaet) && w.includes(k.artikel.code) && g.an.some(x => lieferantenFuer(karte, x).has(k.lieferant));
  })).map(k => k.lineItemId);
}

/** Kopfzeilen der aus kontakt@ gesendeten Mails an diese Lieferanten seit `seitMs` (nur lesend). */
export async function gesendetAusKontakt(zugang, seitMs, { stammdaten, lieferanten }, sitzung = mitNurLesen) {
  const karte = domainKarte(stammdaten);
  const ziele = [...karte.domains, ...karte.adressen].filter(([, l]) => lieferanten.some(x => l.has(x))).map(([z]) => z);
  if (!ziele.length) return [];
  const seit = new Date(seitMs - 86_400_000).toISOString().slice(0, 10).replaceAll('-', '/');
  return sitzung(zugang, async s => {
    const uids = await s.suche(`in:sent to:(${ziele.join(' OR ')}) after:${seit}`);
    if (uids.length > MAX_TREFFER_JE_SUCHE) throw new Error('Zu viele gesendete Mails');
    const aus = [];
    for (const uid of uids) {
      const k = kopfAuswerten(await s.kopf(uid));
      if (adressenAus(k.from).some(a => EIGENE_DOMAINS.some(d => a.endsWith(`@${d}`)))) aus.push({ an: adressenAus(`${k.to}, ${k.cc}`), betreff: k.subject, am: Date.parse(k.date) });
    }
    return aus;
  });
}

/**
 * Rechnet neu und schreibt das Ergebnis. `laden(seitMs)` und `kontakt(seitMs, lieferanten)` liefern die gesendeten
 * Mails von verkauf@ und kontakt@; null = auf diesem Rechner nicht eingerichtet. Scheitert eins, bleibt die Warnung
 * stehen; bei verkauf@ nennt sie die Luecke.
 */
export async function pruefeOhneMail({ privat, laden = null, kontakt = null, jetzt = new Date(), ...daten }) {
  const kandidaten = kandidatenOhneMail({ ...daten, jetzt });
  const alt = leseOhneMail(privat);
  const nummern = [...new Set(kandidaten.map(k => k.nummer))].sort();
  const seit = Math.min(...kandidaten.map(k => Date.parse(k.bestelltAm)).map(t => (Number.isFinite(t) ? t : jetzt.getTime()))) - VORLAUF_TAGE * 86_400_000;
  const lies = async (vorher, holen) => {
    const leer = { geprueftAm: null, nummern: [], treffer: {}, artikel: [] };
    if (!nummern.length || !holen) return leer;
    const alter = jetzt.getTime() - Date.parse(vorher?.geprueftAm);
    if (alter >= 0 && alter < LADEN_PRUEFEN_MIN * MIN && Array.isArray(vorher.artikel) && nummern.every(n => vorher.nummern?.includes(n))) return vorher;
    try {
      const mails = await holen(seit, [...new Set(kandidaten.map(k => k.lieferant))]);
      return { geprueftAm: jetzt.toISOString(), nummern, treffer: ladenTreffer(kandidaten, mails, daten.stammdaten), artikel: artikelTreffer(kandidaten, mails, daten.stammdaten) };
    } catch { return leer; /* nicht erreichbar: geprueftAm bleibt null, das To-do sagt es */ }
  };
  const stand = await lies(alt?.laden, laden);
  const ausKontakt = await lies(alt?.kontakt, kontakt);
  const vermutlich = new Set([...stand.artikel, ...ausKontakt.artikel]);
  const faelle = kandidaten
    .filter(k => !vermutlich.has(k.lineItemId) && !(stand.treffer[k.nummer] || []).some(l => l === k.lieferant || !k.andere.includes(l)))
    .map(({ orderId, lineItemId }) => ({ orderId, lineItemId }));
  const wert = { version: 1, geprueftAm: jetzt.toISOString(), laden: stand, kontakt: ausKontakt, faelle };
  const datei = ohneMailPfad(privat), tmp = `${datei}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
  return { faelle: faelle.length, ladenGeprueft: !nummern.length || Boolean(stand.geprueftAm) };
}

/** Fuer die Bestellliste: Map orderId -> { positionen, ladenGeprueft }. Ein altes Ergebnis zaehlt nicht. */
export function ohneMailJeBestellung(privat, jetzt = new Date()) {
  const d = leseOhneMail(privat), aus = new Map();
  if (!d || jetzt.getTime() - Date.parse(d.geprueftAm) > POSTFACH_MAX_MIN * MIN) return aus;
  for (const f of d.faelle) {
    if (!aus.has(f.orderId)) aus.set(f.orderId, { positionen: [], ladenGeprueft: Boolean(d.laden?.geprueftAm) });
    aus.get(f.orderId).positionen.push(f.lineItemId);
  }
  return aus;
}
