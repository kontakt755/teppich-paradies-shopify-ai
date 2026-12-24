/**
 * Strenge Leser des Rechnungspruefers (w-414) fuer Beleg-Layouts, die die allgemeine Rechenprobe in
 * rechnungspruefung.mjs nicht lesen kann: der Preis gilt je m2 und die Flaeche steht in einer anderen Zeile,
 * oder der PDF-Text klebt Spalten zusammen. Erkannt wird ein Layout nur am Aufbau (Spaltenkoepfe), nie am Namen
 * des Lieferanten.
 *
 * Fuer alle gilt: ist ein Layout erkannt, muss jede Betragszeile der Positionstabelle bekannt sein, jede
 * Position und jeder Prozentsatz nachrechnen und die Summe gedruckt dastehen. Sonst ist der Beleg nicht lesbar -
 * ohne Rueckfall auf die allgemeine Leseweise.
 *
 * Jeder Leser: (zeilen, o) => { positionen, probe, grund }, Positionen wie positionenAusText sie liefert;
 * Zuschlaege und Rabatte auf eine Position stecken in deren Betrag (Effektivpreis).
 */

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const r4 = x => Math.round(x * 10000) / 10000;
const nah = (a, b, tol = 0.02) => Math.abs(a - b) <= tol + 1e-9;
const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const summe = liste => r2(liste.reduce((s, x) => s + x.betrag, 0));
const glatt = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const position = (felder, kennungen = []) => ({ art: null, ...felder, kennungen: { zeile: kennungen, danach: [], davor: [] } });

const unlesbar = grund => ({ positionen: [], probe: false, grund });
const gelesen = (positionen, gedruckt) => {
  if (!positionen.some(p => !p.art)) return unlesbar('keine Position sicher lesbar');
  if (gedruckt === null || !nah(summe(positionen), gedruckt, 0.03)) return unlesbar(`Summe der gelesenen Zeilen (${summe(positionen).toFixed(2)}) steht nicht auf dem Beleg`);
  return { positionen, probe: true, grund: null };
};

/**
 * Betrag samt Prozentzeilen, oder null, wenn eine nicht nachrechnet. Basis ist der Betrag selbst oder der Betrag
 * mit den uebrigen Zeilen (Rabatt auf den Preis samt Aufschlag) - die Druckreihenfolge ist je Beleg verschieden.
 */
function mitProzenten(basis, zeilen) {
  const alle = zeilen.reduce((s, z) => s + z.betrag, 0);
  const stimmt = z => [basis, basis + alle - z.betrag].some(b => nah(Math.abs(b) * z.prozent / 100, Math.abs(z.betrag)));
  return zeilen.every(stimmt) ? r2(basis + alle) : null;
}

// ------------------------------------------------------------------ Preis je m2, Flaeche in eigener Zeile

const PROZENT_SPAET = /^\s*\S.*?\s+([\d.]+,\d+)\s*%\s+(-?[\d.]+,\d{2})\s*$/;
const BETRAG_IRGENDWO = /\d,\d{2}(?!\d)/;

/** AB: je Position ein Block "Material:" mit Preis je m2, Wert, Prozentzeilen und "Oberflaeche". */
function abJeFlaeche(zeilen) {
  const positionen = [];
  let p = null;
  let total = null;
  let end = null;
  const abschliessen = () => {
    if (!p) return true;
    const flaeche = p.flaeche ?? (p.einheit === 'M2' ? p.menge : null);
    if (!flaeche || !p.wert || !nah(flaeche / p.je * p.preis, p.wert)) return false;
    const betrag = mitProzenten(p.wert, p.prozente);
    if (betrag === null) return false;
    positionen.push(position({ menge: flaeche, preis: r4(p.preis / p.je), betrag, text: p.text, ...(p.prozente.length ? { eingerechnet: p.prozente } : {}) }, [p.code]));
    p = null;
    return true;
  };
  for (const z of zeilen) {
    let m;
    if (total !== null) {
      if ((m = /^\s*Endbetrag\s+([\d.]+,\d{2})\s*$/.exec(z))) end = num(m[1]);
    } else if ((m = /^\s*\d{1,4}\s+Material:\s+([A-Z0-9]{6,})\s+(.*)$/.exec(z))) {
      if (!abschliessen()) return unlesbar('Fläche × Preis geht in einer Position nicht auf');
      p = { code: m[1].slice(0, 16), text: glatt(m[2]), prozente: [] };
    } else if ((m = /^\s*Total\s+EUR\s+([\d.]+,\d{2})\s*$/.exec(z))) {
      if (!abschliessen()) return unlesbar('Fläche × Preis geht in einer Position nicht auf');
      total = num(m[1]);
    } else if (!p) {
      continue;
    } else if ((m = /^\s*Menge:\s+([\d.]+(?:,\d+)?)\s+([A-Z0-9]+)/.exec(z))) {
      Object.assign(p, { menge: num(m[1]), einheit: m[2] });
    } else if ((m = /^\s*([\d.]+,\d{2})\s+EUR\s+per\s+(\d+)\s+M2\s+([\d.]+,\d{2})\s*$/.exec(z)) && !p.wert) {
      Object.assign(p, { preis: num(m[1]), je: num(m[2]), wert: num(m[3]) });
    } else if ((m = /^\s*Oberfläche\s+([\d.]+,\d+)\s+M2\s*$/.exec(z))) {
      p.flaeche = num(m[1]);
    } else if ((m = PROZENT_SPAET.exec(z))) {
      p.prozente.push({ prozent: num(m[1]), betrag: num(m[2]) });
    } else if (BETRAG_IRGENDWO.test(z)) {
      return unlesbar('unbekannte Betragszeile in einer Position');
    }
  }
  if (end !== null && !nah(end, total)) return unlesbar('Endbetrag weicht von der Positionssumme ab');
  return gelesen(positionen, total);
}

/** Rechnung: Positionszeile mit m2-Preis und Betrag (samt Zuschlag), darunter Teilstuecke mit ihrer Flaeche. */
function rechnungJeFlaeche(zeilen) {
  const positionen = [];
  let p = null;
  let total = null;
  let end = null;
  const abschliessen = () => {
    if (!p) return true;
    const flaeche = r4(p.flaechen.reduce((s, f) => s + f, 0));
    const basis = r2(p.betrag - p.prozente.reduce((s, x) => s + x.betrag, 0));
    if (!flaeche || !nah(flaeche * p.preis, basis) || mitProzenten(basis, p.prozente) === null) return false;
    positionen.push(position({ menge: flaeche, preis: p.preis, betrag: p.betrag, text: p.text, ...(p.prozente.length ? { eingerechnet: p.prozente } : {}) }, [p.code]));
    p = null;
    return true;
  };
  for (const z of zeilen) {
    let m;
    if (total !== null) {
      if ((m = /^\s*Gesamtbetrag:\s+([\d.]+,\d{2})\s*$/.exec(z))) end = num(m[1]);
    } else if ((m = /^\s*\d{6,10}\s+\d{6}\s+(.*?)\s+([\d.]+,\d{2})\s*(?:\/\s*|1\s*)M2\s+([\d.]+,\d{2})\s*$/.exec(z))) {
      if (!abschliessen()) return unlesbar('Fläche × Preis geht in einer Position nicht auf');
      // Die Kundenreferenz klebt vor der Artikelnummer; dahinter Farbnummer, Name und Stueckzahl.
      const teile = [...m[1].matchAll(/([A-Z]{3,}\d{2}[A-Z0-9]*)\s+\d{2}\s+/g)].at(-1);
      if (!teile) return unlesbar('Position ohne Artikelnummer');
      const name = m[1].slice(teile.index + teile[0].length).replace(/\s+[\d.,]+(?:\s+[A-Z][A-Z0-9]{1,3})?\s*$/, '');
      p = { code: teile[1].slice(0, 16), text: glatt(name), preis: num(m[2]), betrag: num(m[3]), flaechen: [], prozente: [] };
    } else if ((m = /^\s*Positionen gesamt:\s+([\d.]+,\d{2})\s*$/.exec(z))) {
      if (!abschliessen()) return unlesbar('Fläche × Preis geht in einer Position nicht auf');
      total = num(m[1]);
    } else if (!p) {
      continue;
    } else if ((m = /^\s*\d{9}\s+\d{13}\s.*?([\d.]+,\d{2,3})\s+[A-Z]{2}\s+[A-Z](?:\s+\d{8,})?\s*$/.exec(z))) {
      p.flaechen.push(num(m[1]));
    } else if ((m = PROZENT_SPAET.exec(z))) {
      p.prozente.push({ prozent: num(m[1]), betrag: num(m[2]) });
    } else if (BETRAG_IRGENDWO.test(z)) {
      return unlesbar('unbekannte Betragszeile in einer Position');
    }
  }
  if (total !== null && (end === null || !nah(end, total))) return unlesbar('Gesamtbetrag weicht von der Positionssumme ab');
  return gelesen(positionen, total);
}

// ------------------------------------------------------------------ verklebte Spalten, Preis je m2 ueber "Flaeche:"

const BETRAG = '(-?[\\d.]+,\\d{2})';
const MENGE = '(\\d+(?:,\\d+)?)';
const EINHEIT = '(Stk|m²|m2|m)';
// Rechnung: Pos, Betrag, Menge, Artikel / Nummer, Einheit, Preis. AB: Pos, Menge, Einheit, Betrag, Artikel / Nummer, Preis.
const POSITIONSZEILEN = [
  [new RegExp(`^(\\d+(?:-\\d+)?) ${BETRAG} EUR ?${MENGE} (\\S+) / (\\d{5}) ?${EINHEIT} ?${BETRAG} EUR$`),
    m => ({ pos: m[1], betrag: m[2], menge: m[3], artikel: m[4], nr: m[5], einheit: m[6], preis: m[7] })],
  [new RegExp(`^(\\d+(?:-\\d+)?) ${MENGE} ${EINHEIT} ${BETRAG} ?(\\S+) / (\\d{5}) ?${BETRAG} ?EUREUR$`),
    m => ({ pos: m[1], menge: m[2], einheit: m[3], betrag: m[4], artikel: m[5], nr: m[6], preis: m[7] })],
  // Betrag ohne Menge (Pauschale) und Positionskopf ohne Betrag (die Betraege stehen in den Unterzeilen).
  [new RegExp(`^(\\d+(?:-\\d+)?) ${BETRAG} EUR ?(\\d{8}) / (\\d{5})$`), m => ({ pos: m[1], betrag: m[2], artikel: m[3], nr: m[4] })],
  [new RegExp(`^(\\d+(?:-\\d+)?) ${BETRAG} ?(\\d{8}) / (\\d{5}) ?EUR$`), m => ({ pos: m[1], betrag: m[2], artikel: m[3], nr: m[4] })],
  [/^(\d+) (?:Stk ?\d+|\d+ Stk) (\S+) \/ (\d{5})$/, m => ({ pos: m[1], artikel: m[2], nr: m[3] })],
];
const GELDZEILE = /\d,\d{2} ?(?:EUR|%)|EUR ?-?\d|EUREUR/;

function verklebteSpalten(zeilen, { zuschlagArt }) {
  const bloecke = [];
  let total = null;
  for (const roh of zeilen) {
    const z = roh.replace(/\s+/g, ' ').trim();
    const ende = /^Gesamt (?:EUR ?([\d.]+,\d{2})|([\d.]+,\d{2}) EUR)$/.exec(z);
    if (ende) { total = num(ende[1] ?? ende[2]); break; }
    const treffer = POSITIONSZEILEN.map(([re, felder]) => { const m = re.exec(z); return m && felder(m); }).find(Boolean);
    const b = bloecke.at(-1);
    let m;
    if (treffer) bloecke.push({ ...treffer, name: null, flaeche: null, prozente: [] });
    else if (!b || z.startsWith('Übertrag')) continue;
    else if ((m = /^\S.*? ([\d.]+,\d{2}) ?% (-?[\d.]+,\d{2}) EUR$/.exec(z))) b.prozente.push({ prozent: num(m[1]), betrag: num(m[2]) });
    else if (GELDZEILE.test(z)) return unlesbar('unbekannte Betragszeile in der Positionstabelle');
    else if ((m = /Fläche: ([\d.]+(?:,\d+)?)(?!\d)/.exec(z))) b.flaeche ??= num(m[1]);
    else if (!b.name && /^[A-ZÄÖÜ]/.test(z) && !/:|^EAN|^Seite|^Position ist|^Lieferschein|^Versandtermin/.test(z)) b.name = z;
  }
  const positionen = [];
  for (const b of bloecke) {
    const kopf = b.pos.includes('-') ? bloecke.find(x => x.pos === b.pos.split('-')[0]) : null;
    if (b.betrag === undefined) {
      if (b.prozente.length) return unlesbar('Prozentzeile ohne Betrag');
      continue;
    }
    const betrag = mitProzenten(num(b.betrag), b.prozente);
    if (betrag === null) return unlesbar('Zuschlag oder Rabatt passt nicht zum Prozentsatz');
    if (b.preis === undefined) {
      const art = zuschlagArt(b.name);
      if (!art) return unlesbar('Betrag ohne Menge und Preis');
      positionen.push(position({ art, betrag, text: glatt(b.name) }));
      continue;
    }
    const menge = num(b.menge);
    const preis = num(b.preis);
    const flaeche = b.flaeche ?? kopf?.flaeche;
    // Entweder Menge x Preis, oder Stueck x Flaeche x Preis (Preis je m2) - dann zaehlt die Flaeche als Menge.
    const gerechnet = nah(menge * preis, num(b.betrag)) ? menge
      : b.einheit === 'Stk' && flaeche && nah(menge * flaeche * preis, num(b.betrag)) ? r4(menge * flaeche) : null;
    if (gerechnet === null) return unlesbar('Menge × Preis geht in einer Position nicht auf');
    positionen.push(position({ menge: gerechnet, preis, betrag, text: glatt(b.name ?? kopf?.name ?? b.artikel), ...(b.prozente.length ? { eingerechnet: b.prozente } : {}) },
      [`${b.artikel}/${b.nr}${kopf ? `|${kopf.artikel}` : ''}`]));
  }
  return gelesen(positionen, total);
}

// ------------------------------------------------------------------ AB mit Stueckpreis je Massanfertigung

function abJeStueck(zeilen, { zuschlagArt }) {
  const positionen = [];
  const stuecke = [];
  let total = null;
  for (const z of zeilen) {
    let m;
    if ((m = /^\s*Exklusive\s+MwSt\.?\s+([\d.]+,\d{2})\s+EUR\s*$/.exec(z))) { total = num(m[1]); break; }
    if ((m = /^\s*(\S.*?)\s+(\d{4}\/\d{3})\s+ca\.\s+[\d.]+,\d+\s*m\s*x\s*[\d.]+,\d+\s*m\s+([\d.]+,\d{2})\s+EUR\s*$/.exec(z))) {
      stuecke.push({ text: glatt(m[1]), code: m[2].replace('/', ''), preis: num(m[3]), prozente: [], stelle: positionen.length });
      positionen.push(null);
    } else if ((m = /^\s*([\d.]+,\d+)\s*%\s+\D.*?\s(-?[\d.]+,\d{2})\s*EUR\s*$/.exec(z))) {
      if (!stuecke.length) return unlesbar('Prozentzeile ohne Position');
      stuecke.at(-1).prozente.push({ prozent: num(m[1]), betrag: num(m[2]) });
    } else if ((m = /^\s*(\S.*?)\s+(-?[\d.]+,\d{2})\s+EUR\s*$/.exec(z)) && zuschlagArt(m[1])) {
      positionen.push(position({ art: zuschlagArt(m[1]), betrag: num(m[2]), text: glatt(m[1]) }));
    } else if (BETRAG_IRGENDWO.test(z)) {
      return unlesbar('unbekannte Betragszeile in der Positionstabelle');
    }
  }
  for (const s of stuecke) {
    const betrag = mitProzenten(s.preis, s.prozente);
    if (betrag === null) return unlesbar('Zuschlag passt nicht zum Prozentsatz');
    positionen[s.stelle] = position({ menge: 1, preis: s.preis, betrag, text: s.text, nurStueck: true, ...(s.prozente.length ? { eingerechnet: s.prozente } : {}) }, [s.code]);
  }
  return gelesen(positionen, total);
}

// ------------------------------------------------------------------ Belege mit Vorgangsbloecken ("Pos. 00500", "Warenwert")

const POS_KOPF = /^\s*Pos\.\s*(\d{3,})\*?(?=\s|$)(.*)$/;
// Menge (fehlt bei Pauschalen), Einheit, Preis, Betrag EUR - am Zeilenende.
const POS_BETRAG = /(?:^|\s)(?:(\d[\d.]*(?:,\d+)?)\s+)?(m2|m²|qm|lfm|lfdm|m|St|Stk|Stck|kg|Pak|Rol|Rll|Eimer|Ktn|Sack)\.?\s+(-?[\d.]+,\d{2,4})\s+(-?[\d.]+,\d{2})\s*EUR\s*$/i;
/** Vorgangsnummer im Kopf eines Blocks ("VORGANG: 0101", "Vorgang : KD777/0101"): nur die Ziffern, ohne fuehrende Nullen. */
const VORGANG_ZEILE = /\bvorgang\s*:?\s*(?:[A-Z]{0,4}\d*\/)?(\d{2,})(?!\d)/i;

/**
 * Sammelrechnung oder AB mit einem Block je Vorgang: jede Position beginnt mit "Pos. <Nummer>", die Betragszeile steht
 * auf dieser Zeile (Rechnung) oder darunter (AB); eine wiederholte Betragszeile am Ende der Position zaehlt nicht.
 * Jede Position merkt sich ihren Vorgang; die Kennung ist "<Vorgang>/<Positionsnummer>", damit Rechnung und AB
 * desselben Vorgangs Position fuer Position zusammenfinden. Positionen ohne Betrag (Lademittel, Hinweise) zaehlen nicht.
 * Ein Seitenumbruch zwischen Kopf und Bezeichnung schiebt den Seitenkopf dazwischen ("… Seite 2" bis zur Spaltenzeile):
 * der ist keine Bezeichnung, sonst wuerde aus einem Zuschlag eine Ware.
 */
function vorgangsBloecke(zeilen, { zuschlagArt }) {
  const roh = [];
  let vorgang = null;
  let total = null;
  let seitenkopf = false;
  for (const z of zeilen) {
    let m;
    if ((m = /^\s*Warenwert\s*:?\s*(-?[\d.]+,\d{2})/i.exec(z))) { total = num(m[1]); break; }
    if ((m = VORGANG_ZEILE.exec(z))) vorgang = m[1].replace(/^0+(?=\d)/, '');
    if ((m = POS_KOPF.exec(z))) {
      seitenkopf = false;
      roh.push({ nr: m[1], vorgang, betragZeile: POS_BETRAG.test(m[2]) ? m[2] : null, text: null });
      continue;
    }
    const p = roh.at(-1);
    if (!p) continue;
    if (POS_BETRAG.test(z)) { p.betragZeile ??= z; continue; }
    if (/\bSeite\s+\d+\s*$/.test(z)) seitenkopf = true;
    if (seitenkopf) { if (/^\s*Bezeichnung\b.*\bBetrag\s*$/.test(z)) seitenkopf = false; continue; }
    if (!p.text && /[A-Za-zÄÖÜäöüß]{4,}/.test(z) && !/:\s*$/.test(z)) p.text = glatt(z);
  }
  const positionen = [];
  for (const p of roh) {
    if (!p.betragZeile) continue;
    const m = POS_BETRAG.exec(p.betragZeile);
    const menge = m[1] ? num(m[1]) : 1;
    const preis = num(m[3]);
    const betrag = num(m[4]);
    if (!nah(menge * preis, betrag, 0.01 + menge * 0.002)) return unlesbar('Menge × Preis geht in einer Position nicht auf');
    const art = zuschlagArt(p.text);
    const kennung = `${p.vorgang ?? ''}/${p.nr.replace(/^0+(?=\d)/, '')}`;
    positionen.push(art
      ? { ...position({ art, betrag, text: p.text || `Pos. ${p.nr}` }, [kennung]), vorgang: p.vorgang }
      : { ...position({ menge, preis, betrag, text: p.text || `Pos. ${p.nr}` }, [kennung]), vorgang: p.vorgang });
  }
  return gelesen(positionen, total);
}

// ------------------------------------------------------------------ Erkennen

const LAYOUTS = [
  [[/^\s*Pos\.\s*\d{3,}\*?(?:\s|$)/m, /\bvorgang\s*:/i, /^\s*Warenwert\s*:/im], vorgangsBloecke],
  [[/^\s*Pos\.\s+Positionsdetail\s*$/m, /\bMaterial:\s/], abJeFlaeche],
  [[/Auftrags\s*-\s+Pos\.\s+Kundenreferenz\s+Qualität/, /Positionen gesamt:/], rechnungJeFlaeche],
  [[/^\s*Pos\.\s+Artikel\s*Menge\s+Einzelpreis\s+Betrag\s*$/m], verklebteSpalten],
  [[/Grundware\s+Material-Nr\.\s+Breite\s+x\s+Länge/, /Exklusive\s+MwSt/], abJeStueck],
];

/**
 * @param {string} text  PDF-Text des Belegs
 * @param {{ zuschlagArt: (s: string) => string|null }} o
 * @returns {null | { positionen: object[], probe: boolean, grund: string|null }}  null = kein bekanntes Layout
 */
export function leseLayout(text, o) {
  const s = String(text ?? '');
  const leser = LAYOUTS.find(([merkmale]) => merkmale.every(re => re.test(s)))?.[1];
  return leser ? leser(s.split(/\r?\n/).filter(l => l.trim()), o) : null;
}
