/**
 * Meldet :has()-Regeln, deren Ziel keine Klasse hat, z. B.
 *   .karte:has(> .herz) > a > *          body:has(.x) #kopf > :not(.y)
 *
 * Warum: Der Browser merkt sich zu jeder :has()-Regel, welche Elemente er bei
 * einer Aenderung neu berechnen muss. Steht am Ende nur *, :not(...) oder
 * :first-child, sind das alle. Eine einzige solche Regel genuegt, dann kostet
 * jeder Tastendruck im Rechner und jeder Tipp auf eine Farbe eine
 * Neuberechnung grosser Teile der Seite. Gemessen am 2026-12-29 (Handy, CPU
 * 4-fach gebremst): Kategorie 66 statt 32 ms, Produktseite 24 statt 10 ms je
 * Aenderung; neun Regeln waren schuld, die uebrigen rund 360 kosten fast nichts.
 *
 * Abhilfe: am Ende eine Klasse, ein Attribut oder ein Element nennen. Soll die
 * Spezifitaet gleich bleiben: :where(.klasse).
 */
import fs from 'node:fs';
import path from 'node:path';

export const ORDNER = ['assets', 'blocks', 'layout', 'sections', 'snippets'];

/** Teilt an einem Zeichen, aber nicht innerhalb von Klammern. */
function teile(text, trenner) {
  const aus = [];
  let tiefe = 0;
  let stueck = '';
  for (const z of text) {
    if (z === '(' || z === '[') tiefe += 1;
    if (z === ')' || z === ']') tiefe -= 1;
    if (tiefe === 0 && trenner.test(z)) {
      aus.push(stueck);
      stueck = '';
    } else {
      stueck += z;
    }
  }
  aus.push(stueck);
  return aus.map((s) => s.trim()).filter(Boolean);
}

/** Hat der letzte Teil eines Selektors weder Klasse, ID, Attribut noch Element? */
export function istNackt(compound) {
  let rest = compound;
  const gruppe = /:(?:is|where)\(/.exec(rest);
  if (gruppe) {
    let tiefe = 1;
    let i = gruppe.index + gruppe[0].length;
    const von = i;
    for (; i < rest.length && tiefe > 0; i += 1) {
      if (rest[i] === '(') tiefe += 1;
      if (rest[i] === ')') tiefe -= 1;
    }
    const wahl = teile(rest.slice(von, i - 1), /,/);
    // Eine benannte Gruppe reicht: alle Moeglichkeiten tragen einen Namen.
    if (wahl.every((w) => !istNackt(teile(w, /[\s>+~]/).at(-1) ?? ''))) return false;
    rest = rest.slice(0, gruppe.index) + rest.slice(i);
    return istNackt(rest || '*');
  }
  let ohneKlammern = '';
  let tiefe = 0;
  for (const z of rest) {
    if (z === '(') tiefe += 1;
    if (tiefe === 0) ohneKlammern += z;
    if (z === ')') tiefe -= 1;
  }
  // [class*="..."] hilft nicht: "class" steht an fast jedem Element.
  ohneKlammern = ohneKlammern.replace(/\[class\b[^\]]*\]/g, '');
  return !/[.#[]/.test(ohneKlammern) && !/^[a-z]/i.test(ohneKlammern);
}

/** Teuer ist :has() vor einem Ziel ohne Namen. */
export function istTeuer(selektor) {
  if (!selektor.includes(':has(')) return false;
  const glieder = teile(selektor, /[\s>+~]/);
  if (glieder.length < 2 || !istNackt(glieder.at(-1))) return false;
  return glieder.slice(0, -1).some((g) => g.includes(':has('));
}

const leeren = (s) => s.replace(/[^\n]/g, ' ');

/** Nur CSS uebrig lassen; Zeilen bleiben, wo sie sind. */
export function nurCss(text, datei) {
  let t = text;
  if (!datei.endsWith('.css')) {
    let css = '';
    let ende = 0;
    const stil = /(\{%-?\s*(stylesheet|style)\s*-?%\})([\s\S]*?)\{%-?\s*end\2\s*-?%\}|(<style[^>]*>)([\s\S]*?)<\/style>/g;
    for (const m of t.matchAll(stil)) {
      const kopf = m[1] ?? m[4];
      const inhalt = m[3] ?? m[5];
      const von = m.index + kopf.length;
      css += leeren(t.slice(ende, von)) + inhalt;
      ende = von + inhalt.length;
    }
    t = css;
  }
  return t
    .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, leeren)
    .replace(/\/\*[\s\S]*?\*\//g, leeren)
    .replace(/\{%[\s\S]*?%\}/g, leeren)
    .replace(/\{\{[\s\S]*?\}\}/g, (s) => s.replace(/[^\n]/g, 'x'));
}

/** Teure Selektoren eines Dateiinhalts, verschachtelte Regeln eingeschlossen. */
export function befundeIn(text, datei) {
  const css = nurCss(text, datei);
  const treffer = [];
  const stapel = [];
  let anfang = 0;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === ';') anfang = i + 1;
    if (css[i] === '}') {
      stapel.pop();
      anfang = i + 1;
    }
    if (css[i] !== '{') continue;
    const roh = css.slice(anfang, i);
    const kopf = roh.replace(/\s+/g, ' ').trim();
    const eltern = stapel.at(-1) ?? [''];
    if (kopf.startsWith('@')) {
      stapel.push(eltern);
    } else {
      const ganz = teile(kopf, /,/).flatMap((s) =>
        eltern.map((e) => (!e ? s : s.includes('&') ? s.replaceAll('&', e) : `${e} ${s}`)));
      stapel.push(ganz);
      const zeile = css.slice(0, anfang + roh.search(/\S/)).split('\n').length;
      for (const selektor of ganz.filter(istTeuer)) treffer.push({ datei, zeile, selektor });
    }
    anfang = i + 1;
  }
  return treffer;
}

export function pruefe(wurzel) {
  const befunde = [];
  for (const ordner of ORDNER) {
    const abs = path.join(wurzel, ordner);
    if (!fs.existsSync(abs)) continue;
    for (const name of fs.readdirSync(abs).sort()) {
      if (!/\.(css|liquid)$/.test(name)) continue;
      const datei = `${ordner}/${name}`;
      befunde.push(...befundeIn(fs.readFileSync(path.join(wurzel, datei), 'utf8'), datei));
    }
  }
  return befunde;
}
