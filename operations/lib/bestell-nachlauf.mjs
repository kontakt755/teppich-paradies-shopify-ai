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
 * Art "geliefert" (2026-12-04): zu einer Bestellung, die als "Verzug" oder "Termin" gemeldet wuerde, liegt im Belegarchiv
 * ein Lieferschein oder eine Rechnung des Lieferanten, nicht aelter als die Bestellung - die Ware ist raus, nur die
 * Position wurde nicht abgehakt. Dieser Eintrag traegt zusaetzlich belegArt und belegDatum (kein Name, kein Betrag).
 */

import fs from 'node:fs';
import path from 'node:path';
import { leiteTodosAb } from '../../docs/ai-dashboard/lib/todos.mjs';
import { verzugAmpel } from '../../docs/ai-dashboard/lib/auftrags-ablauf.mjs';
import { liegendeWare, istAbholware } from './liegende-ware.mjs';

export const nachlaufPfad = privat => path.join(privat, 'sekretaer', 'nachlauf.json');

/** To-do-Art des Control Centers -> Art im Nachlauf. */
export const NACHLAUF_ARTEN = Object.freeze({
  ohne_bestellmail: 'ohne-mail',
  keine_bestaetigung: 'ab-fehlt',
  ab_abweichung: 'ab-abweichung',
  liefertermin: 'termin',
  nachhaken: 'verzug',
});
/** Arten aus lib/liegende-ware.mjs: der Sendungswaechter meldet sie zusaetzlich per Telegram. */
export const LIEGEND_ARTEN = Object.freeze(['abholung-offen', 'versand-fehlt']);
/** "geliefert" entsteht nur aus Beleg und Bestellung, nie aus einer To-do-Art. */
export const NACHLAUF_KENNUNGEN = Object.freeze([...Object.values(NACHLAUF_ARTEN), 'geliefert', ...LIEGEND_ARTEN]);
/** Belege, die beweisen, dass der Lieferant geliefert hat (ein Avis kuendigt nur an, eine AB bestaetigt nur). */
export const LIEFERBELEG_ARTEN = Object.freeze(['lieferschein', 'rechnung']);

const NUMMER = /^#?\d{3,8}$/;
const iso = v => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
const tag = v => iso(v)?.slice(0, 10) ?? null;
/**
 * Zwei feste Ziele im Control Center (die Oberflaeche laesst nur diese zu): Verzug -> Einkauf "Im Verzug" mit dem
 * fertigen Nachfragetext; alles andere -> Bestellen > Je Auftrag mit der Vorgangsnummer in der Suche.
 */
export const nachlaufLink = (art, nr) => (art === 'verzug' ? '#/einkauf?ab=verzug' : `#/einkauf?abq=${encodeURIComponent(`#${nr}`)}`);

/**
 * Hat der Lieferant zu ALLEN bestellten Positionen dieser Bestellung geliefert (Lieferschein oder Rechnung, Zuordnung
 * wie im Belegabgleich des Control Centers: nur sichere oder bestaetigte, je Bestellung und Lieferant)? Der Beleg darf
 * nicht vor der Bestellung der Position liegen - ein alter Beleg derselben Nummer beweist nichts.
 * Teilweise Deckung gilt nicht: sonst verschwaende die Meldung fuer den Lieferanten, der noch nichts geschickt hat.
 * @returns {{ belegArt: string, belegDatum: string }|null}
 */
function lieferbelegFuer(orderId, alle, belegZeilen) {
  // Eigenleistung (Kettelservice, Fertigungspauschale) bestellt niemand beim Lieferanten: kein Beleg dafuer noetig.
  const positionen = alle.filter(p => !p.eigen);
  if (!positionen.length) return null;
  let bester = null;
  for (const p of positionen) {
    const ab = tag(p.bestelltAm);
    if (!p.lieferant || !ab) return null;
    const treffer = [];
    for (const zeile of belegZeilen) {
      if (zeile?.orderId !== orderId || zeile.lieferant !== p.lieferant) continue;
      for (const art of LIEFERBELEG_ARTEN) {
        // Im Feld "lieferschein" steht auch ein Avis (nur angekuendigt): zaehlt nicht.
        if (zeile[art] && zeile[art].art !== art) continue;
        const d = tag(zeile[art]?.datum);
        if (d && d >= ab) treffer.push({ belegArt: art, belegDatum: d });
      }
    }
    if (!treffer.length) return null;
    for (const t of treffer) {
      if (!bester || t.belegDatum > bester.belegDatum || (t.belegDatum === bester.belegDatum && t.belegArt === 'lieferschein')) bester = t;
    }
  }
  return bester;
}

/**
 * Je Bestellung und Art eine Zeile.
 * @param {{ bestellzeilen: object[], statusAlle: object, belegZeilen: object[]|null, jetzt?: Date }} p
 *   belegZeilen null = Belege nicht geladen: dann meldet die To-do-Ableitung nie "AB fehlt" (nicht belegt).
 *   Verzug/Termin wird zu "geliefert", wenn ein Lieferschein oder eine Rechnung des Lieferanten nach der Bestellung vorliegt.
 * @returns {{ art: string, nr: string, seit: string|null, stufe: 'rot'|'gelb', link: string, belegArt?: string, belegDatum?: string }[]}
 */
export function nachlaufEintraege({ bestellzeilen = [], statusAlle = {}, belegZeilen = null, kettelversand = null, jetzt = new Date() } = {}) {
  const todos = leiteTodosAb({ bestellzeilen, statusAlle, belegZeilen }, { sicht: 'alles', alle: true, jetzt });
  // Lieferant je Position (lineItemId) aus den Bestellzeilen - die Status-Eintraege kennen ihn nicht.
  const lieferantJe = new Map();
  for (const z of bestellzeilen || []) {
    for (const p of z?.auftrag?.positionen || []) if (p?.lineItemId) lieferantJe.set(`${z.orderId}::${p.lineItemId}`, { lieferant: p.lieferant || null, eigen: Boolean(p.eigenleistung) });
  }
  const nrZu = new Map((bestellzeilen || []).map(z => [z?.orderId, String(z?.orderName ?? '')]));
  // Bestellte Positionen je Bestellung: fuer "seit" (aelteste Bestellung beim Lieferanten) und die Stufe.
  const bestellt = new Map();
  for (const [key, p] of Object.entries(statusAlle || {})) {
    if (p?.status !== 'bestellt' || !p.orderId) continue;
    if (!bestellt.has(p.orderId)) bestellt.set(p.orderId, []);
    // Ohne Eintrag in den Bestellzeilen gilt "kein Lieferant" = nicht gedeckt (lieber Verzug als eine falsche Entwarnung).
    const je = lieferantJe.get(key);
    bestellt.get(p.orderId).push({ ...p, lieferant: je?.lieferant ?? null, eigen: je?.eigen === true });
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
      // Ware laut Beleg schon geliefert: statt "ueberfaellig" die Aufforderung, die Bestellung abzuschliessen.
      // Nur mit geladenen Belegen; ohne sie bleibt alles wie bisher.
      // Bei Abholware beweist die Rechnung nicht, dass die Ware bei uns ist: keine Entwarnung.
      const geliefert = (art === 'verzug' || art === 'termin') && Array.isArray(belegZeilen) && !pos.some(p => p.status === 'bestellt' && istAbholware(p))
        ? lieferbelegFuer(orderId, pos, belegZeilen)
        : null;
      if (geliefert) {
        const k = `geliefert:${nr}`;
        if (!zeilen.has(k)) zeilen.set(k, { art: 'geliefert', nr, seit: `${geliefert.belegDatum}T00:00:00.000Z`, stufe: 'gelb', link: nachlaufLink('geliefert', nr), ...geliefert });
        continue;
      }
      const schluessel = `${art}:${nr}`;
      if (!zeilen.has(schluessel)) zeilen.set(schluessel, { art, nr, seit, stufe: rot ? 'rot' : 'gelb', link: nachlaufLink(art, nr) });
    }
  }
  for (const f of liegendeWare({ bestellzeilen, statusAlle, kettelversand, jetzt })) {
    const name = nrZu.get(f.orderId) || '';
    if (!NUMMER.test(name)) continue;
    const nr = name.replace(/^#/, '');
    zeilen.set(`${f.art}:${nr}`, { art: f.art, nr, seit: f.seit, stufe: 'rot', link: nachlaufLink(f.art, nr) });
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
    // "geliefert" nur mit Belegart und Belegdatum - sonst kennt die Karte ihren Satz nicht: lieber weglassen als raten.
    .filter(e => e.art !== 'geliefert' || (LIEFERBELEG_ARTEN.includes(e.belegArt) && tag(e.belegDatum)))
    .map(e => ({
      art: e.art, nr: String(e.nr), seit: iso(e.seit), stufe: e.stufe === 'rot' ? 'rot' : 'gelb', link: nachlaufLink(e.art, String(e.nr)),
      ...(e.art === 'geliefert' ? { belegArt: e.belegArt, belegDatum: tag(e.belegDatum) } : {}),
    }));
  return { erzeugtAm: iso(daten?.erzeugtAm), belege: daten?.belege === true, eintraege };
}
