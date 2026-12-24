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
 * steht als `offen` da, was nur auffaellt (Position fehlt, zu viel bestaetigt, zweite AB) als Hinweis.
 */
import { ordneAbZu } from './ab-zuordnung.mjs';
import { gemeinsamerZuschnitt, KETTEL_PUFFER_CM } from './kettelpuffer.mjs';
import { lieferzeitAbgleich } from '../../docs/ai-dashboard/lib/lieferzeit-abgleich.mjs';

const TAG = 864e5;
const FEST = new Set(['sicher', 'bestaetigt']);
const tag = s => String(s ?? '').slice(0, 10);
const datumText = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : String(iso ?? '?'));
const name = p => p.titel ?? p.produktname ?? p.artikel ?? 'Position';
const nr = p => p?.pos ?? '?';
/** Was ein Kandidat belegt, in Worten fuer die Anzeige: genannt wird nur, was wirklich verglichen wurde. */
const VERGLICHEN = { artikel: 'Artikel', bezeichnung: 'Artikelname', kollektion: 'Kollektion', farbe: 'Farbe', mass: 'Maß', zuschnitt: 'Maß', menge: 'Menge' };

/** Kandidaten einer AB-Position unter den Positionen der zugeordneten Bestellung. Das Zeitfenster ist hier ohne Belang. */
const kandidatenFuer = (abPos, b, positionen) => ordneAbZu(
  { positionen: [{ ...abPos, pos: 'x' }], lieferant: b.lieferant, datum: b.datum },
  positionen, { fensterTage: 1e5, vorlaufTage: 1e5, streng: true }).kandidaten;

/**
 * Teilstuecke: mehrere AB-Zeilen desselben Artikels, die alle nur zu EINER Bestellposition gehoeren koennen (zwei Zuschnitte
 * fuer eine Flaeche), zaehlen zusammen - einzeln waere jede "Menge weicht ab".
 */
function zusammen(gruppe) {
  if (gruppe.length === 1) return gruppe[0];
  const summe = feld => (gruppe.every(p => typeof p[feld] === 'number') ? Math.round(gruppe.reduce((s, p) => s + p[feld], 0) * 1000) / 1000 : null);
  return { ...gruppe[0], pos: gruppe.map(nr).join('+'), menge: gruppe.every(p => p.einheit === gruppe[0].einheit) ? summe('menge') : null, stueck: summe('stueck'),
    masse: gruppe.flatMap(p => p.masse ?? []) };
}

/** Rohstueck: so viel laenger als noetig ist nur ein Hinweis (Mindestabschnitt des Lieferanten), darueber bleibt es eine Abweichung. */
const ROHSTUECK_ZUGABE_CM = 10;
const ROHSTUECK_MEHR_CM = 50;
/** Ab so vielen Teppichen wird nicht mehr geschachtelt gerechnet (Rechenzeit), nur noch Streifen fuer Streifen. */
const SCHACHTELN_MAX = 6;

/** Fertigmasse einer Position als Schnittstuecke; null = nicht aus einem Rohstueck pruefbar (nicht gekettelt, ohne Mass, eigenes Bestellmass in voller Breite). */
function schnittstuecke(pos) {
  if (!pos?.gekettelt || pos.masse?.length !== 1 || pos.bestellmass?.volleBreite || pos.bestellmass?.gemeinsam) return null;
  const { laengeCm: w, breiteCm: l } = pos.masse[0]; // "Fertigmass: Breite x Laenge": der erste Wert liegt quer zur Rolle
  const anteil = (pos.menge?.m2 ?? 0) / (w * l / 1e4);
  // Die verkaufte Flaeche kann ein Mindestpreis hochsetzen: mehrere Stuecke nur, wenn sie genau aufgeht.
  const n = pos.bestellmass ? pos.bestellmass.stueck : Math.abs(anteil - Math.round(anteil)) <= 0.03 ? Math.max(1, Math.round(anteil)) : 1;
  return Array.from({ length: n }, () => ({ w, l, fest: pos.florVerlauf === true }));
}

/** Laenge, wenn jeder Teppich seinen eigenen Streifen ueber die Rollenbreite bekommt; null = einer passt nicht in die Breite. */
function streifenLaenge(stuecke, rolleCm) {
  const je = stuecke.map(s => Math.min(...(s.fest ? [[s.w, s.l]] : [[s.w, s.l], [s.l, s.w]]).filter(([quer]) => quer + KETTEL_PUFFER_CM <= rolleCm + 1).map(([, laengs]) => laengs + KETTEL_PUFFER_CM)));
  return je.every(Number.isFinite) ? je.reduce((x, y) => x + y, 0) : null;
}

/**
 * Rohstueck-Regel (w-505): Der Lieferant bestaetigt EIN Stueck, aus dem unser Kettler die Teppiche schneidet. Passen alle Fertigmasse
 * mit Zugabe zusammen hinein, ist das Mass in Ordnung - auch wenn es keinem einzelnen Fertigmass gleicht.
 * @returns {null|{mehrCm:number, nurGedreht:boolean}}  null = passt nicht hinein, viel zu gross oder nicht pruefbar
 */
function ausRohstueck(p, mitglieder) {
  if (p.masse?.length !== 1 || !mitglieder.length) return null;
  // Ein einzelner Teppich mit gespeichertem Bestellmass: nur dieses zaehlt, ein groesseres Stueck kostet mehr.
  if (mitglieder.length === 1 && mitglieder[0].bestellmass) return null;
  const { laengeCm, breiteCm } = p.masse[0];
  const flaeche = laengeCm * breiteCm / 1e4;
  // Genau ein Stueck, und die bestaetigte Flaeche ist die dieses Stuecks.
  if (p.einheit === 'm2' ? !(Math.abs(p.menge - flaeche) <= 0.03 * flaeche) : !(p.einheit === 'stk' && p.menge === 1)) return null;
  if (typeof p.stueck === 'number' && p.stueck !== 1) return null;
  const listen = mitglieder.map(schnittstuecke);
  if (listen.includes(null)) return null;
  const pruefe = (stuecke) => {
    const einzeln = streifenLaenge(stuecke, breiteCm);
    if (einzeln === null) return null;
    const passt = einzeln <= laengeCm + 1 || (stuecke.length > 1 && stuecke.length <= SCHACHTELN_MAX && gemeinsamerZuschnitt(stuecke, breiteCm).laengeCm <= laengeCm + 1);
    return passt && laengeCm - einzeln <= ROHSTUECK_MEHR_CM ? { mehrCm: Math.max(0, Math.round(laengeCm - einzeln)) } : null;
  };
  const stuecke = listen.flat();
  const wieBestellt = pruefe(stuecke);
  if (wieBestellt) return { ...wieBestellt, nurGedreht: false };
  const gedreht = stuecke.some(s => s.fest) ? pruefe(stuecke.map(s => ({ ...s, fest: false }))) : null;
  return gedreht && { ...gedreht, nurGedreht: true };
}

function pruefeBeleg(b, positionen, vergeben) {
  const abweichungen = [];
  const hinweise = [];
  const offen = [];
  const flaechen = [];
  const getroffen = new Set();
  const hier = new Set(); // Positionen, die schon eine andere Zeile dieser AB bestaetigt
  let verglichen = null;
  const verglichenJe = {}; // lineItemId -> was an dieser Position verglichen wurde (bei mehreren Zeilen: an jeder)
  const merke = (id, worte) => { verglichenJe[id] = verglichenJe[id] ? verglichenJe[id].filter(w => worte.has(w)) : [...worte]; };
  const worteVon = k => new Set(k.gruende.map(g => VERGLICHEN[g]).filter(Boolean));
  const nichtVerglichen = new Set();
  const ware = b.pdf.ab.positionen.filter(p => !p.nebenkosten);
  const gruppen = new Map();
  for (const p of ware) {
    const k = kandidatenFuer(p, b, positionen);
    if (!k.length) { hinweise.push({ art: 'nicht_bestellt', abPos: nr(p), lineItemId: null, text: `AB-Position ${nr(p)} (${p.bezeichnung ?? p.artikel ?? 'ohne Bezeichnung'}) finden wir nicht in der Bestellung` }); continue; }
    const schluessel = k.length === 1 ? [k[0].lineItemId, p.artikel, p.bezeichnung, p.zusatz, p.farbe].join('|') : `${k.map(x => x.lineItemId).join('|')}#${nr(p)}`;
    gruppen.set(schluessel, [...(gruppen.get(schluessel) ?? []), p]);
  }
  // Zeilen mit nur einer passenden Position zuerst: sonst nimmt ihnen eine mehrdeutige Zeile ihre Position weg.
  const zeilen = [...gruppen.values()].map((gruppe) => { const p = zusammen(gruppe); const k = kandidatenFuer(p, b, positionen); return { p, k, gut: k.filter(x => !x.abweichend.length) }; })
    .filter(x => x.k.length).sort((x, y) => (x.gut.length || 1e3) - (y.gut.length || 1e3));
  const posVon = id => positionen.find(x => x.lineItemId === id);
  for (const zeile of zeilen) {
    const { p, k, gut } = zeile;
    // Bestaetigte Flaeche fuer die Verschnitt-Auswertung (verschnitt.mjs) - nur, wenn die Zeile einer Position allein gehoert.
    if (k.length === 1 && p.einheit === 'm2' && p.menge > 0) flaechen.push({ lineItemId: k[0].lineItemId, m2: p.menge });
    // Rohstueck: nur, wenn keine andere Zeile dieser AB dieselbe Ware nennt. Passt schon ein Teppich allein, geht es um die uebrigen,
    // die vor der AB bestellt waren - sonst hiesse es, sie stuenden auf keiner AB.
    const allein = !zeilen.some(z => z !== zeile && z.k.some(x => k.some(y => y.lineItemId === x.lineItemId)));
    const dabei = !allein ? [] : k.filter(x => !vergeben.has(x.lineItemId) && !x.abweichend.includes('farbe')
      && (!gut.length || gut.includes(x) || (posVon(x.lineItemId).bestelltAm && tag(posVon(x.lineItemId).bestelltAm) <= tag(b.datum))));
    const roh = !gut.length || dabei.length > 1 ? ausRohstueck(p, dabei.map(x => posVon(x.lineItemId))) : null;
    if (roh) {
      const ids = dabei.map(x => x.lineItemId);
      const worte = new Set([...dabei.map(worteVon).reduce((x, y) => new Set([...x].filter(w => y.has(w)))), 'Maß']);
      for (const id of ids) { getroffen.add(id); vergeben.add(id); hier.add(id); merke(id, worte); }
      for (const grund of new Set([...dabei.flatMap(x => x.offen), ...(roh.nurGedreht ? ['Teppiche passen nur gegen die Florrichtung in das bestätigte Stück'] : [])])) offen.push({ abPos: nr(p), lineItemIds: ids, text: `AB-Position ${nr(p)}: ${grund}` });
      dabei.flatMap(x => x.nichtVerglichen).forEach(w => nichtVerglichen.add(w));
      if (roh.mehrCm > ROHSTUECK_ZUGABE_CM) hinweise.push({ art: 'rohstueck_gross', abPos: nr(p), lineItemId: ids[0], text: `${name(posVon(ids[0]))}: bestätigtes Stück ${massText(p.masse)} reicht, ist aber ${roh.mehrCm} cm länger als nötig` });
      verglichen = verglichen ? verglichen.filter(w => worte.has(w)) : [...worte];
      continue;
    }
    // Passt die Zeile zu einer der moeglichen Positionen, ist nichts zu melden.
    if (gut.length) {
      // Eine AB-Zeile bestaetigt genau eine Position: bei gleichen die naechste, die noch keine AB nennt.
      const rang = x => (hier.has(x.lineItemId) ? 4 : 0) + (x.stufe === 'moeglich' || x.offen.length ? 2 : 0) + (vergeben.has(x.lineItemId) ? 1 : 0);
      const wahl = [...gut].sort((x, y) => rang(x) - rang(y))[0];
      const pos = positionen.find(x => x.lineItemId === wahl.lineItemId);
      const bm = pos?.bestellmass;
      if (hier.has(wahl.lineItemId) && wahl.stufe !== 'moeglich') hinweise.push({ art: 'zu_viel', abPos: nr(p), lineItemId: wahl.lineItemId, text: `AB-Position ${nr(p)} (${name(pos)}): mehr bestätigt als bestellt – alle passenden Positionen bestätigt schon eine andere Zeile dieser AB` });
      // Gemeinsamer Zuschnitt: das eine Stueck bestaetigt alle Teppiche, die daraus geschnitten werden.
      const mit = bm?.gemeinsam ? positionen.filter(x => bm.gruppeIds.includes(String(x.lineItemId))).map(x => x.lineItemId) : [];
      for (const id of [wahl.lineItemId, ...mit]) { getroffen.add(id); vergeben.add(id); hier.add(id); }
      for (const grund of [...(wahl.stufe === 'moeglich' ? [wahl.dagegen[0] ?? 'nicht vergleichbar'] : []), ...wahl.offen]) offen.push({ abPos: nr(p), lineItemIds: [wahl.lineItemId, ...mit], text: `AB-Position ${nr(p)}: ${grund}` });
      wahl.nichtVerglichen.forEach(w => nichtVerglichen.add(w));
      const worte = worteVon(wahl);
      for (const id of new Set([wahl.lineItemId, ...mit])) merke(id, worte);
      verglichen = verglichen ? verglichen.filter(w => worte.has(w)) : [...worte];
      continue;
    }
    k.forEach(x => getroffen.add(x.lineItemId));
    // Sonst zaehlt die Position mit den wenigsten Widerspruechen; bei mehreren moeglichen steht das dabei.
    const beste = [...k].sort((x, y) => x.abweichend.length - y.abweichend.length)[0];
    merke(beste.lineItemId, worteVon(beste));
    const pos = positionen.find(x => x.lineItemId === beste.lineItemId);
    const texte = beste.dagegen.filter(t => /weicht ab/.test(t));
    beste.abweichend.forEach((art, i) => {
      const mass = art === 'mass' && !pos.bestellmass ? `: AB ${massText(p.masse)}, unser Maß ${massText(pos.masse)}` : '';
      abweichungen.push({ art, abPos: nr(p), lineItemId: beste.lineItemId, orderName: beste.orderName,
        text: `${name(pos)}: ${art === 'mass' && !pos.bestellmass ? 'Maß weicht ab' : texte[i] ?? `${art} weicht ab`}${mass}${k.length > 1 ? ` (passt zu keiner der ${k.length} möglichen Positionen)` : ''}` });
    });
  }
  return { abweichungen, hinweise, offen, flaechen, getroffen, verglichenJe, nichtVerglichen: [...nichtVerglichen],
    // Belegt die Nummer den Artikel, sagt der Name nichts Zusaetzliches.
    verglichen: (verglichen ?? []).filter(w => w !== 'Artikelname' || !verglichen.includes('Artikel')) };
}

const cm = n => String(Math.round(n * 10) / 10).replace('.', ',');
const massText = (masse = []) => masse.slice(0, 3).map(m => `${cm(m.breiteCm)} × ${cm(m.laengeCm)} cm`).join(' und ') || '?';

/**
 * Liefertermin der AB gegen die Lieferzeit, die der Kunde im Shop gelesen hat (dieselbe Rechnung wie das To-do "Lieferzeit im
 * Shop pruefen"), und gegen einen Termin, den schon jemand an der Position eingetragen hat.
 */
function pruefeTermin(b, alle) {
  // Schon unterwegs oder angekommen (Haken oder Rechnung am Versandtag): der angekuendigte Termin ist ueberholt.
  const positionen = alle.filter(p => !p.unterwegs);
  if (!positionen.length) return { abweichungen: [], hinweise: [], verglichen: false };
  if (!b.liefertermin) return { abweichungen: [], verglichen: false, hinweise: [{ art: 'termin_fehlt', abPos: null, lineItemId: null, text: 'Kein Liefertermin auf der AB gelesen' }] };
  const abweichungen = [];
  let verglichen = true;
  for (const p of positionen) {
    const basis = { art: 'termin', abPos: null, lineItemId: p.lineItemId, orderName: p.orderName };
    if (p.termin && b.liefertermin > p.termin) {
      abweichungen.push({ ...basis, text: `${name(p)}: Liefertermin ${datumText(b.liefertermin)}, eingetragen war ${datumText(p.termin)}` });
      continue;
    }
    const r = p.shopLieferzeit ? lieferzeitAbgleich({ bestelltAm: p.bestellungVom, tag: b.liefertermin, angaben: b.lieferangaben ?? null, direkt: p.direkt === true, shop: p.shopLieferzeit }) : null;
    if (!p.termin && !r) verglichen = false;
    if (r?.stand === 'laenger') abweichungen.push({ ...basis, text: `${name(p)}: Liefertermin ${datumText(b.liefertermin)}, im Shop steht „${r.shop.spanne}“ (${r.ueberTage} Tage länger)` });
  }
  return { abweichungen, hinweise: [], verglichen };
}

/** So viele Postleitzahlen merkt sich der Belegdienst hoechstens (pdfLieferPlz): sind es so viele, fehlen vielleicht welche. */
const PLZ_MAX = 4;

/**
 * Lieferanschrift: Postleitzahlen im Anschriftfeld der AB gegen den Lieferweg der Positionen (`direkt`: true = zum Kunden,
 * false = zu uns oder zum Kettler, null = nicht vermerkt). `eigenePlz` = wir und der Kettler.
 * `abweichung`: ein Lieferziel fehlt und dafuer steht eine Postleitzahl da, die niemand kennt; Ware fuer uns oder den Kettler
 * geht zum Kunden; Abholung statt Direktlieferung. Was nur vielleicht falsch ist, steht als `offen` da.
 * Bei Abholung druckt der Lieferant irgendeine Adresse (Niederlassung, auch die des Kunden): sie zaehlt dann nicht.
 */
function pruefeAnschrift(b, positionen, eigenePlz) {
  // Mit 00 beginnt keine Postleitzahl: das ist die Positionsnummer aus der Zeile unter der Anschrift ("00500 Teppichboden").
  const ist = (b.pdf.lieferPlz ?? []).map(String).filter(x => !x.startsWith('00'));
  const versandweg = b.lieferangaben?.versandart?.weg ?? null;
  const kunden = positionen.filter(p => p.direkt === true);
  const andere = (versandweg ?? b.lieferangaben?.art) === 'abholung' ? [] : positionen.filter(p => p.direkt === null || p.direkt === false);
  const soll = [...new Set(kunden.map(p => p.lieferPlz).filter(Boolean))];
  const fehlt = soll.filter(x => !ist.includes(x));
  const fremd = ist.filter(x => !eigenePlz.includes(x) && !positionen.some(p => p.lieferPlz === x));
  const befund = { abweichungen: [], offen: [], verglichen: false };
  const falsch = (betroffen, text) => ({ ...befund, verglichen: true, abweichungen: [{ art: 'anschrift', abPos: null, lineItemId: null, orderName: [...new Set(betroffen.map(p => p.orderName))].join(', '), text: `Lieferanschrift: ${text}` }] });
  const nicht = text => ({ ...befund, offen: [{ abPos: null, text: `Lieferanschrift nicht prüfbar: AB nennt Postleitzahl ${ist.join(', ')}, ${text}` }] });
  if (kunden.length && versandweg === 'abholung') return falsch(kunden, 'AB sagt Abholung, die Ware soll direkt zum Kunden');
  if (!ist.length) return befund;
  if (fehlt.length && fremd.length && b.pdf.lieferPlz.length < PLZ_MAX) return falsch(kunden.filter(p => fehlt.includes(p.lieferPlz)), `AB nennt Postleitzahl ${fremd.join(', ')}, in der Bestellung steht ${fehlt.join(', ')}`);
  // Ware fuer uns oder den Kettler, und die AB nennt die Adresse des Kunden.
  const zumKunden = andere.filter(p => p.direkt === false && ist.includes(p.lieferPlz) && !eigenePlz.includes(p.lieferPlz));
  const eigeneDabei = ist.some(x => eigenePlz.includes(x));
  const allein = zumKunden.filter(p => !soll.includes(p.lieferPlz));
  if (allein.length && !eigeneDabei) return falsch(allein, `AB nennt Postleitzahl ${[...new Set(allein.map(p => p.lieferPlz))].join(', ')} des Kunden, die Ware soll zuerst zu uns oder zum Kettler`);
  if (fehlt.length) return nicht(`in der Bestellung steht ${fehlt.join(', ')}`);
  if (kunden.some(p => !p.lieferPlz)) return nicht('in der Bestellung steht keine');
  if (allein.length || (zumKunden.length && !eigeneDabei)) return nicht('die Ware soll zuerst zu uns oder zum Kettler');
  if (fremd.length && andere.length) return nicht(andere.some(p => p.direkt === null) ? 'der Lieferweg ist nicht vermerkt' : 'die Ware soll zu uns oder zum Kettler');
  return { ...befund, verglichen: soll.length > 0 };
}

/** Was sich zwischen zwei Fassungen derselben AB geaendert hat (Menge, Mass, Farbe, Artikel, Termin); leer = nur noch einmal geschickt. */
function fassungsAenderungen(alt, neu) {
  const je = b => new Map((b.pdf?.ab?.positionen ?? []).filter(p => !p.nebenkosten).map(p => [nr(p), p]));
  const [a, n] = [je(alt), je(neu)];
  if (!a.size || !n.size) return [];
  const menge = p => `${String(p.menge ?? '?').replace('.', ',')} ${p.einheit ?? ''}`.trim();
  const aenderungen = [];
  for (const [pos, p] of n) {
    const v = a.get(pos);
    if (!v) { aenderungen.push(`Position ${pos} neu`); continue; }
    for (const [wort, wert] of [['Artikel', x => x.artikel], ['Farbe', x => x.farbe], ['Menge', menge], ['Maß', x => massText(x.masse ?? [])]]) {
      if (wert(v) !== wert(p)) aenderungen.push(`Position ${pos} ${wort} ${wert(v) ?? '?'} → ${wert(p) ?? '?'}`);
    }
  }
  for (const pos of a.keys()) if (!n.has(pos)) aenderungen.push(`Position ${pos} entfallen`);
  if (alt.liefertermin && neu.liefertermin && alt.liefertermin !== neu.liefertermin) aenderungen.push(`Liefertermin ${datumText(alt.liefertermin)} → ${datumText(neu.liefertermin)}`);
  return aenderungen;
}

/**
 * @param {object[]} belege  Belege mit `art`, `datum`, `lieferant`, `zuordnung`, `pdf.ab`, `liefertermin` (_belegKontext im Server)
 * @param {object[]} positionen  `offenePositionenAus` (ab-zuordnung.mjs), wahlweise ergaenzt um `termin` (eingetragener
 *   Liefertermin), `shopLieferzeit` (Text der Produktseite), `direkt` (geht vom Lieferanten zum Kunden; false = belegt zu uns oder zum Kettler, null = nicht vermerkt), `lieferPlz` (Lieferadresse
 *   der Bestellung) und `unterwegs` (schon raus oder am Versandtag berechnet)
 * @param {{jetzt?:Date, tage?:number, eigenePlz?:string[]}} [opt]  nur AB der letzten `tage`; `eigenePlz` = wir und unser Kettler
 * @returns {{befunde:{belegId:string, datum:string, lieferant:string, belegnummer:string|null, orderIds:string[], orderNames:string[],
 *   stand:'abweichung'|'hinweis'|'offen'|'passt', verglichen:string[], nichtVerglichen:string[], abweichungen:object[], hinweise:object[], offen:object[], flaechen:{lineItemId:string, m2:number}[],
 *   positionen:string[], neuereFassung?:string}[],  (positionen = Bestellpositionen, die diese AB nennt; neuereFassung = Datum der neuen
 *   Fassung derselben AB, die diese Abweichungen nicht geklaert hat)
 *   zahlen:{ab:number, geprueft:number, ohneBestellung:number, nichtGelesen:number, passt:number, abweichung:number, hinweis:number, offen:number}}}
 */
export function abAbgleich(belege = [], positionen = [], { jetzt = new Date(), tage = 45, eigenePlz = [] } = {}) {
  const grenze = jetzt.getTime() - tage * TAG;
  const zahlen = { ab: 0, geprueft: 0, ohneBestellung: 0, nichtGelesen: 0, passt: 0, abweichung: 0, hinweis: 0, offen: 0 };
  // Dieselbe AB kommt oft zweimal (Nachsendung, korrigierte Fassung): je Lieferant und Belegnummer zaehlt die neueste.
  const neueste = new Map();
  const vorige = new Map(); // Belegkennung der neuesten Fassung -> die Fassung davor
  const ersetzt = []; // [verdraengte Fassung, Schluessel], aelteste zuerst
  for (const b of [...(belege ?? [])].sort((x, y) => String(x?.datum).localeCompare(String(y?.datum)))) {
    if (b?.art !== 'ab' || !(Date.parse(b.datum) >= grenze)) continue;
    const schluessel = b.pdf?.ab?.belegnummer ? `${b.lieferant}|${b.pdf.ab.belegnummer}` : b.id;
    if (neueste.has(schluessel)) { vorige.set(b.id, neueste.get(schluessel)); ersetzt.push([neueste.get(schluessel), schluessel]); }
    neueste.set(schluessel, b);
  }
  const befunde = [];
  const vergeben = new Set(); // Positionen, die schon eine AB-Zeile haben
  const bestaetigt = new Map(); // lineItemId -> Befunde, deren AB sie nennt
  const jeBestellung = new Map(); // orderId|lieferant -> Befunde
  const eigeneVon = b => (FEST.has(b.zuordnung?.stufe) ? positionen.filter(p => b.zuordnung.orderIds.includes(p.orderId) && p.lieferant === b.lieferant) : []);
  const gelesen = b => Boolean(b.pdf?.ab?.positionen?.some(p => !p.nebenkosten));
  const befundVon = (b, eigene, schonVergeben) => {
    const r = pruefeBeleg(b, eigene, schonVergeben);
    const genannt = eigene.filter(p => r.getroffen.has(p.lineItemId));
    const t = pruefeTermin(b, genannt);
    const a = pruefeAnschrift(b, genannt.length ? genannt : eigene, eigenePlz);
    const geaendert = vorige.has(b.id) ? fassungsAenderungen(vorige.get(b.id), b) : [];
    const fassung = geaendert.length ? [{ art: 'fassung', abPos: null, lineItemId: null, text: `Neue Fassung der AB: ${geaendert.join('; ')}` }] : [];
    return { belegId: b.id, datum: b.datum, lieferant: b.lieferant, belegnummer: b.pdf.ab.belegnummer ?? null,
      orderIds: [...new Set(eigene.map(p => p.orderId))], orderNames: [...new Set(eigene.map(p => p.orderName))],
      abweichungen: [...a.abweichungen, ...r.abweichungen, ...t.abweichungen], hinweise: [...fassung, ...r.hinweise, ...t.hinweise], offen: [...a.offen, ...r.offen], flaechen: r.flaechen, positionen: [...r.getroffen], verglichenJe: r.verglichenJe,
      verglichen: [...r.verglichen, ...(t.verglichen ? ['Liefertermin'] : []), ...(a.verglichen ? ['Postleitzahl'] : [])], nichtVerglichen: r.nichtVerglichen };
  };
  for (const b of [...neueste.values()].sort((x, y) => String(x.datum).localeCompare(String(y.datum)))) {
    zahlen.ab += 1;
    const eigene = eigeneVon(b);
    if (!eigene.length) { zahlen.ohneBestellung += 1; continue; }
    if (!gelesen(b)) { zahlen.nichtGelesen += 1; continue; }
    zahlen.geprueft += 1;
    const befund = befundVon(b, eigene, vergeben);
    befunde.push(befund);
    for (const id of befund.positionen) bestaetigt.set(id, [...(bestaetigt.get(id) ?? []), befund]);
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
  // Eine neue Fassung verdraengt die alte erst, wenn sie deren Abweichungen geklaert hat: ungelesen oder nicht vergleichbar bleibt die
  // alte Fassung als eigener Befund stehen (`neuereFassung` = Datum der neuen) - eine Warnung verschwindet nie ohne geprueften Punkt.
  const fruehere = ersetzt.map(([b, schluessel]) => ({ b, eigene: eigeneVon(b), neu: neueste.get(schluessel) })).filter(x => x.eigene.length && gelesen(x.b))
    .map(x => ({ ...befundVon(x.b, x.eigene, new Set()), neuereFassung: x.neu.datum }));
  const neuere = [...befunde];
  fruehere.forEach((f, i) => {
    const spaeter = [...neuere.filter(n => n.lieferant === f.lieferant && String(n.datum) >= String(f.datum)), ...fruehere.slice(i + 1).filter(n => n.lieferant === f.lieferant)];
    const bleibt = f.abweichungen.filter(x => !geklaertDurch(spaeter, f, x));
    if (!bleibt.length) return;
    zahlen.ab += 1; zahlen.geprueft += 1;
    befunde.push({ ...f, abweichungen: bleibt, flaechen: [], hinweise: [{ art: 'fassung_offen', abPos: null, lineItemId: null, text: `Neuere Fassung vom ${datumText(tag(f.neuereFassung))} noch nicht prüfbar` }] });
  });
  for (const f of befunde) {
    f.stand = f.abweichungen.length ? 'abweichung' : f.hinweise.length ? 'hinweis' : f.offen.length ? 'offen' : 'passt';
    zahlen[f.stand] += 1;
  }
  const rang = { abweichung: 0, hinweis: 1, offen: 2, passt: 3 };
  befunde.sort((a, b) => rang[a.stand] - rang[b.stand] || String(b.datum).localeCompare(String(a.datum)));
  return { befunde, zahlen };
}

const WORT_JE_ART = { menge: 'Menge', mass: 'Maß', farbe: 'Farbe', termin: 'Liefertermin', anschrift: 'Postleitzahl' };
/**
 * Geklaert ist ein Punkt nur, wenn eine neuere AB dieselbe Position nennt, diese Position ganz pruefbar war und dort genau das verglichen
 * wurde (passt oder weicht selbst ab). Offenes an einer anderen Position zaehlt nicht. Termin und Anschrift gelten der ganzen AB.
 */
const geklaertDurch = (neuere, alt, x) => {
  const ids = x.lineItemId ? [x.lineItemId] : alt.positionen;
  const wort = WORT_JE_ART[x.art];
  return neuere.some(n => ids.every(id => n.positionen.includes(id)) && !n.offen.some(o => (o.lineItemIds ?? []).some(id => ids.includes(id)))
    && ((x.art === 'termin' || x.art === 'anschrift' ? n.verglichen.includes(wort) : (n.verglichenJe[x.lineItemId] ?? []).includes(wort))
      || n.abweichungen.some(y => y.art === x.art && y.lineItemId === x.lineItemId)));
};

/**
 * Abweichungen aelterer AB, die keine neuere geklaert hat (`geklaertDurch`) - die Ansicht zeigt je Bestellung sonst nur die neueste AB.
 * @param {object[]} befunde  aus `abAbgleich`
 * @param {{belegId:string, datum:string, orderId:string, lieferant:string}} neueste  die AB, die an der Bestellung steht
 * @returns {object[]} Befunde (neueste zuerst), `abweichungen` nur mit den ungeklaerten Punkten
 */
export function ungeklaerteAeltere(befunde, neueste) {
  const hier = befunde.filter(f => f.lieferant === neueste.lieferant && f.orderIds.includes(neueste.orderId));
  const geklaert = (alt, x) => geklaertDurch(hier.filter(n => String(n.datum) > String(alt.datum)), alt, x);
  return hier.filter(f => f.belegId !== neueste.belegId && String(f.datum) < String(neueste.datum))
    .map(f => ({ ...f, abweichungen: f.abweichungen.filter(x => !geklaert(f, x)), hinweise: [], offen: [] }))
    .filter(f => f.abweichungen.length).sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
}

/** Eine Zeile je Befund fuer Terminal und Beleg-Zeile: erst Abweichungen, dann Hinweise, dann was nicht pruefbar war. */
export const befundZeilen = f => Object.entries({ abweichung: f.abweichungen, hinweis: f.hinweise, offen: f.offen }).flatMap(([art, l]) => l.map(x => ({ art, text: x.text })));
export const befundTexte = f => befundZeilen(f).map(z => z.text);

/** Ausgabe fuer `npm run -s belege -- ab-abgleich`: Bestellnummern und Artikel, keine Kundennamen. */
export function abAbgleichText({ befunde, zahlen }, { alle = false } = {}) {
  const WORT = { abweichung: 'ABWEICHUNG', hinweis: 'Hinweis', offen: 'nicht vergleichbar', passt: 'passt' };
  const kopf = `AB-Abgleich: ${zahlen.ab} Auftragsbestätigungen, ${zahlen.geprueft} gegen die Bestellung geprüft – ${zahlen.abweichung} mit Abweichung, ${zahlen.hinweis} mit Hinweis, ${zahlen.offen} nicht vergleichbar, ${zahlen.passt} passen. `
    + `Nicht geprüft: ${zahlen.ohneBestellung} ohne Shop-Bestellung, ${zahlen.nichtGelesen} ohne gelesene Positionen.`;
  const zeilen = befunde.filter(f => alle || f.stand !== 'passt').flatMap(f => [
    `${WORT[f.stand]}${f.stand === 'passt' ? ` (${f.verglichen.join(', ')}${f.nichtVerglichen.length ? `; nicht verglichen: ${f.nichtVerglichen.join(', ')}` : ''})` : ''}  ${f.orderNames.join(', ')} · Lieferant ${f.lieferant} · AB ${f.belegnummer ?? '?'} vom ${datumText(tag(f.datum))}`,
    ...befundTexte(f).map(t => `    ${t}`)]);
  return [kopf, ...zeilen].join('\n');
}
