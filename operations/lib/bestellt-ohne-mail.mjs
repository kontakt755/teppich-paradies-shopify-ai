/**
 * Warnung "Als bestellt vermerkt, aber keine Bestellmail gefunden" (Benutzer 2026-12-23). Anlass: bei einer Bestellung
 * fiel erst nach neun Tagen auf, dass die Mail an den Lieferanten nie hinausging - im Control Center stand "bestellt".
 *
 * Quelle ist der Postfach-Abgleich (bestell-postfachabgleich.mjs, kontakt@). Bleibt danach eine Position ohne Mail,
 * wird zusaetzlich der Gesendet-Ordner von verkauf@ gelesen (nur lesend, nur Kopfzeilen, hoechstens stuendlich).
 * Ergebnis: sekretaer/bestellt-ohne-mail.json, nur Kennungen. Das To-do baut docs/ai-dashboard/lib/todos.mjs.
 *
 * Nie geraten: ungeprueft (Nummer, Lieferant ohne bekannte Adresse, Abgleich zu alt) heisst keine Warnung.
 */
import fs from 'node:fs';
import path from 'node:path';
import { istLagerware } from '../../docs/ai-dashboard/lib/lieferweg.mjs';
import { positionKey } from './auftragsstatus.mjs';
import { betreffNenntNummer, domainKarte, lieferantenFuer, postfachBefund, POSTFACH_MAX_MIN } from './bestell-postfachabgleich.mjs';

const MIN = 60_000;
export const LADEN_PRUEFEN_MIN = 60;
/** Eine Bestellmail kann vor dem Haken hinausgegangen sein. */
const VORLAUF_TAGE = 14;
/** Notiz an der Bestellung, die sagt: ohne Mail bestellt. */
const OHNE_MAIL_NOTIZ = /telefon|angerufen|portal|online|whatsapp|vertreter|pers(ö|oe)nlich|vor ort/i;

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
      aus.push({ orderId: a.id, nummer: a.name, lineItemId: p.lineItemId, lieferant: p.lieferant, andere: [...andere], bestelltAm: e.bestelltAm || null });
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

/**
 * Rechnet neu und schreibt das Ergebnis. `laden(seitMs)` liefert die gesendeten Mails von verkauf@; null = auf diesem
 * Rechner nicht eingerichtet. Scheitert verkauf@, bleibt die Warnung stehen und nennt die Luecke.
 */
export async function pruefeOhneMail({ privat, laden = null, jetzt = new Date(), ...daten }) {
  const kandidaten = kandidatenOhneMail({ ...daten, jetzt });
  const alt = leseOhneMail(privat)?.laden;
  const nummern = [...new Set(kandidaten.map(k => k.nummer))].sort();
  let stand = { geprueftAm: null, nummern: [], treffer: {} };
  if (nummern.length && laden) {
    const alter = jetzt.getTime() - Date.parse(alt?.geprueftAm);
    if (alter >= 0 && alter < LADEN_PRUEFEN_MIN * MIN && nummern.every(n => alt.nummern?.includes(n))) stand = alt;
    else try {
      const seit = Math.min(...kandidaten.map(k => Date.parse(k.bestelltAm)).map(t => (Number.isFinite(t) ? t : jetzt.getTime()))) - VORLAUF_TAGE * 86_400_000;
      stand = { geprueftAm: jetzt.toISOString(), nummern, treffer: ladenTreffer(kandidaten, await laden(seit), daten.stammdaten) };
    } catch { /* nicht erreichbar: geprueftAm bleibt null, das To-do sagt es */ }
  }
  const faelle = kandidaten
    .filter(k => !(stand.treffer[k.nummer] || []).some(l => l === k.lieferant || !k.andere.includes(l)))
    .map(({ orderId, lineItemId }) => ({ orderId, lineItemId }));
  const wert = { version: 1, geprueftAm: jetzt.toISOString(), laden: stand, faelle };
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
