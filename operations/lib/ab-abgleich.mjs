/**
 * AB-Abgleich: was der Lieferant bestaetigt hat, gegen das, was bestellt ist - Menge, Mass, Farbe, Artikel, Liefertermin.
 * Reine Bibliothek: nur Daten rein, Befunde raus. Kein Netz, keine Datei, keine Buchung, kein Haken "AB geprueft".
 *
 * Baut auf dem auf, was es schon gibt: der Belegdienst liest die AB (operations/lib/ab-parser.mjs) und legt die Positionen am
 * Beleg ab (`pdf.ab`), die Zuordnung zur Bestellung macht docs/ai-dashboard/lib/lieferbelege.mjs, der Vergleich je Position
 * ist derselbe wie beim Vorschlag ohne Bestellnummer (ordneAbZu, ab-zuordnung.mjs: Zuschnitt deckt Fertigmass, Shop rundet
 * auf ganze m2, Farbnummern ohne fuehrende Nullen). Hier wird er nur auf AB angewandt, die schon sicher zugeordnet sind.
 *
 * Grundsatz: nie raten. `abweichung` nur, wenn beide Seiten lesbar sind und sich widersprechen. Was nicht vergleichbar ist,
 * steht als `offen` da, was nur auffaellt (Position fehlt, zweite AB) als Hinweis.
 */
import { ordneAbZu } from './ab-zuordnung.mjs';
import { lieferzeitAbgleich } from '../../docs/ai-dashboard/lib/lieferzeit-abgleich.mjs';

const TAG = 864e5;
const FEST = new Set(['sicher', 'bestaetigt']);
const tag = s => String(s ?? '').slice(0, 10);
const datumText = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : String(iso ?? '?'));
const name = p => p.titel ?? p.produktname ?? p.artikel ?? 'Position';
const nr = p => p?.pos ?? '?';

/** Kandidaten einer AB-Position unter den Positionen der zugeordneten Bestellung. Das Zeitfenster ist hier ohne Belang. */
const kandidatenFuer = (abPos, b, positionen) => ordneAbZu(
  { positionen: [{ ...abPos, pos: 'x' }], lieferant: b.lieferant, datum: b.datum },
  positionen, { fensterTage: 1e5, vorlaufTage: 1e5 }).kandidaten;

/**
 * Teilstuecke: mehrere AB-Zeilen desselben Artikels, die alle nur zu EINER Bestellposition gehoeren koennen (zwei Zuschnitte
 * fuer eine Flaeche), zaehlen zusammen - einzeln waere jede "Menge weicht ab".
 */
function zusammen(gruppe) {
  if (gruppe.length === 1) return gruppe[0];
  const gleicheEinheit = gruppe.every(p => p.einheit === gruppe[0].einheit && typeof p.menge === 'number');
  return { ...gruppe[0], pos: gruppe.map(nr).join('+'), menge: gleicheEinheit ? Math.round(gruppe.reduce((s, p) => s + p.menge, 0) * 1000) / 1000 : null,
    masse: gruppe.flatMap(p => p.masse ?? []) };
}

function pruefeBeleg(b, positionen) {
  const abweichungen = [];
  const hinweise = [];
  const offen = [];
  const flaechen = [];
  const getroffen = new Set();
  const ware = b.pdf.ab.positionen.filter(p => !p.nebenkosten);
  const gruppen = new Map();
  for (const p of ware) {
    const k = kandidatenFuer(p, b, positionen);
    if (!k.length) { hinweise.push({ art: 'nicht_bestellt', abPos: nr(p), lineItemId: null, text: `AB-Position ${nr(p)} (${p.bezeichnung ?? p.artikel ?? 'ohne Bezeichnung'}) finden wir nicht in der Bestellung` }); continue; }
    k.forEach(x => getroffen.add(x.lineItemId));
    const schluessel = k.length === 1 ? [k[0].lineItemId, p.artikel, p.bezeichnung, p.zusatz, p.farbe].join('|') : `${k.map(x => x.lineItemId).join('|')}#${nr(p)}`;
    gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), p]);
  }
  for (const gruppe of gruppen.values()) {
    const p = zusammen(gruppe);
    const k = kandidatenFuer(p, b, positionen);
    if (!k.length) continue;
    // Bestaetigte Flaeche fuer die Verschnitt-Auswertung (verschnitt.mjs) - nur, wenn die Zeile einer Position allein gehoert.
    if (k.length === 1 && p.einheit === 'm2' && p.menge > 0) flaechen.push({ lineItemId: k[0].lineItemId, m2: p.menge });
    // Passt die Zeile zu einer der moeglichen Positionen, ist nichts zu melden.
    const gut = k.filter(x => !x.abweichend.length);
    if (gut.length) {
      if (gut.every(x => x.stufe === 'moeglich')) offen.push({ abPos: nr(p), text: `AB-Position ${nr(p)}: ${gut[0].dagegen[0] ?? 'nicht vergleichbar'}` });
      if (gruppe.length > 1 && gut.some(x => x.gruende.includes('mass') || x.gruende.includes('zuschnitt'))) {
        hinweise.push({ art: 'mehrfach', abPos: nr(p), lineItemId: gut[0].lineItemId, text: `AB-Positionen ${nr(p)} nennen ${gruppe.length} Stücke für dieselbe Bestellposition – Stückzahl prüfen` });
      }
      continue;
    }
    // Sonst zaehlt die Position mit den wenigsten Widerspruechen; bei mehreren moeglichen steht das dabei.
    const beste = [...k].sort((x, y) => x.abweichend.length - y.abweichend.length)[0];
    const pos = positionen.find(x => x.lineItemId === beste.lineItemId);
    const texte = beste.dagegen.filter(t => /weicht ab/.test(t));
    beste.abweichend.forEach((art, i) => {
      const mass = art === 'mass' ? `: AB ${massText(p.masse)}, unser Maß ${massText(pos.masse)}` : '';
      abweichungen.push({ art, abPos: nr(p), lineItemId: beste.lineItemId, orderName: beste.orderName,
        text: `${name(pos)}: ${art === 'mass' ? 'Maß weicht ab' : texte[i] ?? `${art} weicht ab`}${mass}${k.length > 1 ? ` (passt zu keiner der ${k.length} möglichen Positionen)` : ''}` });
    });
  }
  return { abweichungen, hinweise, offen, flaechen, getroffen };
}

const cm = n => String(Math.round(n * 10) / 10).replace('.', ',');
const massText = (masse = []) => masse.slice(0, 3).map(m => `${cm(m.breiteCm)} × ${cm(m.laengeCm)} cm`).join(' und ') || '?';

/**
 * Liefertermin der AB gegen die Lieferzeit, die der Kunde im Shop gelesen hat (dieselbe Rechnung wie das To-do "Lieferzeit im
 * Shop pruefen"), und gegen einen Termin, den schon jemand an der Position eingetragen hat.
 */
function pruefeTermin(b, positionen) {
  if (!b.liefertermin) return { abweichungen: [], hinweise: [{ art: 'termin_fehlt', abPos: null, lineItemId: null, text: 'Kein Liefertermin auf der AB gelesen' }] };
  const abweichungen = [];
  for (const p of positionen) {
    const basis = { art: 'termin', abPos: null, lineItemId: p.lineItemId, orderName: p.orderName };
    if (p.termin && b.liefertermin > p.termin) {
      abweichungen.push({ ...basis, text: `${name(p)}: Liefertermin ${datumText(b.liefertermin)}, eingetragen war ${datumText(p.termin)}` });
      continue;
    }
    const r = p.shopLieferzeit ? lieferzeitAbgleich({ bestelltAm: p.bestellungVom, tag: b.liefertermin, angaben: b.lieferangaben ?? null, direkt: p.direkt === true, shop: p.shopLieferzeit }) : null;
    if (r?.stand === 'laenger') abweichungen.push({ ...basis, text: `${name(p)}: Liefertermin ${datumText(b.liefertermin)}, im Shop steht „${r.shop.spanne}“ (${r.ueberTage} Tage länger)` });
  }
  return { abweichungen, hinweise: [] };
}

/**
 * @param {object[]} belege  Belege mit `art`, `datum`, `lieferant`, `zuordnung`, `pdf.ab`, `liefertermin` (_belegKontext im Server)
 * @param {object[]} positionen  `offenePositionenAus` (ab-zuordnung.mjs), wahlweise ergaenzt um `termin` (eingetragener
 *   Liefertermin), `shopLieferzeit` (Text der Produktseite) und `direkt` (geht vom Lieferanten zum Kunden)
 * @param {{jetzt?:Date, tage?:number}} [opt]  nur AB der letzten `tage`
 * @returns {{befunde:{belegId:string, datum:string, lieferant:string, belegnummer:string|null, orderIds:string[], orderNames:string[],
 *   stand:'abweichung'|'hinweis'|'offen'|'passt', abweichungen:object[], hinweise:object[], offen:object[], flaechen:{lineItemId:string, m2:number}[]}[],
 *   zahlen:{ab:number, geprueft:number, ohneBestellung:number, nichtGelesen:number, passt:number, abweichung:number, hinweis:number, offen:number}}}
 */
export function abAbgleich(belege = [], positionen = [], { jetzt = new Date(), tage = 45 } = {}) {
  const grenze = jetzt.getTime() - tage * TAG;
  const zahlen = { ab: 0, geprueft: 0, ohneBestellung: 0, nichtGelesen: 0, passt: 0, abweichung: 0, hinweis: 0, offen: 0 };
  // Dieselbe AB kommt oft zweimal (Nachsendung, korrigierte Fassung): je Lieferant und Belegnummer zaehlt die neueste.
  const neueste = new Map();
  for (const b of belege ?? []) {
    if (b?.art !== 'ab' || !(Date.parse(b.datum) >= grenze)) continue;
    const schluessel = b.pdf?.ab?.belegnummer ? `${b.lieferant}|${b.pdf.ab.belegnummer}` : b.id;
    const alt = neueste.get(schluessel);
    if (!alt || String(b.datum) > String(alt.datum)) neueste.set(schluessel, b);
  }
  const befunde = [];
  const bestaetigt = new Map(); // lineItemId -> Befunde, deren AB sie nennt
  const jeBestellung = new Map(); // orderId|lieferant -> Befunde
  for (const b of neueste.values()) {
    zahlen.ab += 1;
    if (!FEST.has(b.zuordnung?.stufe)) { zahlen.ohneBestellung += 1; continue; }
    const eigene = positionen.filter(p => b.zuordnung.orderIds.includes(p.orderId) && p.lieferant === b.lieferant);
    if (!eigene.length) { zahlen.ohneBestellung += 1; continue; }
    if (!b.pdf?.ab?.positionen?.some(p => !p.nebenkosten)) { zahlen.nichtGelesen += 1; continue; }
    zahlen.geprueft += 1;
    const r = pruefeBeleg(b, eigene);
    const t = pruefeTermin(b, eigene.filter(p => r.getroffen.has(p.lineItemId)));
    const befund = { belegId: b.id, datum: b.datum, lieferant: b.lieferant, belegnummer: b.pdf.ab.belegnummer ?? null,
      orderIds: [...new Set(eigene.map(p => p.orderId))], orderNames: [...new Set(eigene.map(p => p.orderName))],
      abweichungen: [...r.abweichungen, ...t.abweichungen], hinweise: [...r.hinweise, ...t.hinweise], offen: r.offen, flaechen: r.flaechen };
    befunde.push(befund);
    for (const id of r.getroffen) bestaetigt.set(id, [...(bestaetigt.get(id) ?? []), befund]);
    for (const id of befund.orderIds) jeBestellung.set(`${id}|${b.lieferant}`, [...(jeBestellung.get(`${id}|${b.lieferant}`) ?? []), befund]);
  }
  for (const p of positionen) {
    const abs = bestaetigt.get(p.lineItemId) ?? [];
    // Zwei AB mit verschiedenen Nummern fuer dieselbe Position: Aenderung, Teilung - oder doppelt bestellt.
    if (abs.length > 1) {
      const letzte = [...abs].sort((a, b) => String(a.datum).localeCompare(String(b.datum))).at(-1);
      letzte.hinweise.push({ art: 'zweite_ab', abPos: null, lineItemId: p.lineItemId, text: `${name(p)}: ${abs.length} Auftragsbestätigungen nennen diese Position (${abs.map(a => a.belegnummer ?? '?').join(', ')}) – doppelt bestellt?` });
    }
    // Fehlt eine Position? Nur, wenn sie vor der AB als bestellt vermerkt war - sonst ist sie vielleicht erst spaeter bestellt.
    if (abs.length || !p.bestelltAm) continue;
    const andere = (jeBestellung.get(`${p.orderId}|${p.lieferant}`) ?? []).filter(a => tag(p.bestelltAm) <= tag(a.datum));
    if (andere.length) andere.at(-1).hinweise.push({ art: 'fehlt_in_ab', abPos: null, lineItemId: p.lineItemId, text: `${name(p)} ist bestellt, steht aber auf keiner gelesenen AB dieser Bestellung` });
  }
  for (const f of befunde) {
    f.stand = f.abweichungen.length ? 'abweichung' : f.hinweise.length ? 'hinweis' : f.offen.length ? 'offen' : 'passt';
    zahlen[f.stand] += 1;
  }
  const rang = { abweichung: 0, hinweis: 1, offen: 2, passt: 3 };
  befunde.sort((a, b) => rang[a.stand] - rang[b.stand] || String(b.datum).localeCompare(String(a.datum)));
  return { befunde, zahlen };
}

/** Eine Zeile je Befund fuer Terminal und Beleg-Zeile: erst Abweichungen, dann Hinweise. */
export const befundTexte = f => [...f.abweichungen, ...f.hinweise].map(x => x.text);

/** Ausgabe fuer `npm run -s belege -- ab-abgleich`: Bestellnummern und Artikel, keine Kundennamen. */
export function abAbgleichText({ befunde, zahlen }, { alle = false } = {}) {
  const WORT = { abweichung: 'ABWEICHUNG', hinweis: 'Hinweis', offen: 'nicht vergleichbar', passt: 'passt' };
  const kopf = `AB-Abgleich: ${zahlen.ab} Auftragsbestätigungen, ${zahlen.geprueft} gegen die Bestellung geprüft – ${zahlen.abweichung} mit Abweichung, ${zahlen.hinweis} mit Hinweis, ${zahlen.offen} nicht vergleichbar, ${zahlen.passt} passen. `
    + `Nicht geprüft: ${zahlen.ohneBestellung} ohne Shop-Bestellung, ${zahlen.nichtGelesen} ohne gelesene Positionen.`;
  const zeilen = befunde.filter(f => alle || f.stand !== 'passt').flatMap(f => [
    `${WORT[f.stand]}  ${f.orderNames.join(', ')} · Lieferant ${f.lieferant} · AB ${f.belegnummer ?? '?'} vom ${datumText(tag(f.datum))}`,
    ...[...befundTexte(f), ...f.offen.map(x => x.text)].map(t => `    ${t}`)]);
  return [kopf, ...zeilen].join('\n');
}
