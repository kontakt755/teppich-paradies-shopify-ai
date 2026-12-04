/**
 * Bestell-Nachlauf (Inhaber 2026-12-04): was nach dem Bestellen beim Lieferanten haengt, als Quelle der
 * Freigabe-Liste - Auftragsbestaetigung fehlt, AB weicht ab, Liefertermin ueberschritten, Lieferung ueberfaellig.
 *
 * Keine neue Regel: die Entscheidung, WAS haengt, trifft weiter allein die To-do-Ableitung des Control
 * Centers (docs/ai-dashboard/lib/todos.mjs, dieselben Schwellen wie "Heute" und Einkauf). Hier wird nur
 * je Bestellung eine Zeile daraus gemacht und als kleine Datei abgelegt, damit Freigabe-Liste, Sekretaer
 * und Stand-Datei dasselbe sehen, ohne den Dashboard-Dienst zu fragen.
 *
 * Schreiber ist NUR der Dashboard-Dienst (scripts/serve-dashboard.mjs, alle 15 Minuten): er hat Bestellungen,
 * Auftragsstatus und Belege ohnehin geladen. Ein zweiter Prozess, der dafuer den Shopify-Abgleich anstiesse,
 * koennte einen Klick im Dashboard ueberschreiben.
 *
 * Datensparsamkeit: die Datei traegt nur Vorgangsnummer, Art, Datum und Stufe - keine Namen, Produkte,
 * Lieferanten oder Betraege.  $TP_PRIVAT_DIR/sekretaer/nachlauf.json
 *   { version: 1, erzeugtAm: ISO, belege: boolean, eintraege: [{ art, nr, seit, stufe, link }] }
 */

import fs from 'node:fs';
import path from 'node:path';
import { leiteTodosAb } from '../../docs/ai-dashboard/lib/todos.mjs';
import { verzugAmpel } from '../../docs/ai-dashboard/lib/auftrags-ablauf.mjs';

export const nachlaufPfad = privat => path.join(privat, 'sekretaer', 'nachlauf.json');

/** To-do-Art des Control Centers -> Art im Nachlauf. */
export const NACHLAUF_ARTEN = Object.freeze({
  keine_bestaetigung: 'ab-fehlt',
  ab_abweichung: 'ab-abweichung',
  liefertermin: 'termin',
  nachhaken: 'verzug',
});
export const NACHLAUF_KENNUNGEN = Object.freeze(Object.values(NACHLAUF_ARTEN));

const NUMMER = /^#?\d{3,8}$/;
const iso = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
/**
 * Zwei feste Ziele im Control Center (die Oberflaeche laesst nur diese zu): Verzug -> Einkauf "Im Verzug" mit dem
 * fertigen Nachfragetext; alles andere -> Bestellen > Je Auftrag mit der Vorgangsnummer in der Suche.
 */
export const nachlaufLink = (art, nr) => (art === 'verzug' ? '#/einkauf?ab=verzug' : `#/einkauf?abq=${encodeURIComponent(`#${nr}`)}`);

/**
 * Je Bestellung und Art eine Zeile.
 * @param {{ bestellzeilen: object[], statusAlle: object, belegZeilen: object[]|null, jetzt?: Date }} p
 *   belegZeilen null = Belege nicht geladen: dann meldet die To-do-Ableitung nie "AB fehlt" (nicht belegt).
 * @returns {{ art: string, nr: string, seit: string|null, stufe: 'rot'|'gelb', link: string }[]}
 */
export function nachlaufEintraege({ bestellzeilen = [], statusAlle = {}, belegZeilen = null, jetzt = new Date() } = {}) {
  const todos = leiteTodosAb({ bestellzeilen, statusAlle, belegZeilen }, { sicht: 'alles', alle: true, jetzt });
  const nrZu = new Map((bestellzeilen || []).map(z => [z?.orderId, String(z?.orderName ?? '')]));
  // Bestellte Positionen je Bestellung: fuer "seit" (aelteste Bestellung beim Lieferanten) und die Stufe.
  const bestellt = new Map();
  for (const p of Object.values(statusAlle || {})) {
    if (p?.status !== 'bestellt' || !p.orderId) continue;
    if (!bestellt.has(p.orderId)) bestellt.set(p.orderId, []);
    bestellt.get(p.orderId).push(p);
  }
  const zeilen = new Map();
  for (const t of todos) {
    const art = NACHLAUF_ARTEN[t?.art];
    if (!art) continue;
    for (const orderId of t.orderIds || []) {
      const name = nrZu.get(orderId) || '';
      if (!NUMMER.test(name)) continue; // nie etwas anderes als eine Vorgangsnummer ablegen
      const nr = name.replace(/^#/, '');
      const pos = bestellt.get(orderId) || [];
      const zeiten = pos.map(p => Date.parse(p.bestelltAm)).filter(Number.isFinite);
      const seit = zeiten.length ? new Date(Math.min(...zeiten)).toISOString() : null;
      const rot = art === 'termin' || (art === 'verzug'
        ? pos.some(p => verzugAmpel(p, jetzt)?.stufe === 'rot')
        : t.ton === 'crit');
      // Verzug erst ab Rot (14 Tage, lib/ampel.mjs): Gelb (ab 7 Tagen) bleibt im Einkauf - die Liste soll ruhig bleiben.
      if (art === 'verzug' && !rot) continue;
      const schluessel = `${art}:${nr}`;
      if (!zeilen.has(schluessel)) zeilen.set(schluessel, { art, nr, seit, stufe: rot ? 'rot' : 'gelb', link: nachlaufLink(art, nr) });
    }
  }
  return [...zeilen.values()].sort((a, b) => a.nr.localeCompare(b.nr) || a.art.localeCompare(b.art));
}

/** Atomar schreiben (Datei 600, Ordner 700). */
export function schreibeNachlauf(privat, eintraege, { jetzt = new Date(), belege = false } = {}) {
  const datei = nachlaufPfad(privat);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  const stand = { version: 1, erzeugtAm: jetzt.toISOString(), belege: Boolean(belege), eintraege };
  fs.writeFileSync(tmp, `${JSON.stringify(stand, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
  return stand;
}

/**
 * Lesen fuer die Freigabe-Liste: fehlt die Datei -> null; ist sie kaputt -> Fehler (nie still leer).
 * Eintraege werden streng geprueft - eine fremde Zeile kommt nie in die Liste.
 */
export function liesNachlauf(privat) {
  let roh;
  try { roh = fs.readFileSync(nachlaufPfad(privat), 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return null; throw e; }
  const daten = JSON.parse(roh);
  const eintraege = (Array.isArray(daten?.eintraege) ? daten.eintraege : [])
    .filter(e => e && NACHLAUF_KENNUNGEN.includes(e.art) && /^\d{3,8}$/.test(String(e.nr)))
    .map(e => ({ art: e.art, nr: String(e.nr), seit: iso(e.seit), stufe: e.stufe === 'rot' ? 'rot' : 'gelb', link: nachlaufLink(e.art, String(e.nr)) }));
  return { erzeugtAm: iso(daten?.erzeugtAm), belege: daten?.belege === true, eintraege };
}
