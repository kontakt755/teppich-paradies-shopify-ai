/**
 * Haelt Farben und Radien bei den Gestaltungs-Tokens (snippets/tp-gestaltung.liquid).
 *
 * Warum: Bis 2026-12-05 gab es kein Designsystem - sechs Rottoene, vier
 * Gruentoene und 36 verschiedene Radien, weil jeder Baustein seine eigenen
 * festen Werte setzte (Bestandsaufnahme Shop Next Level, Befund 17). Seitdem
 * stehen Farbe, Radius, Schatten, Abstand und Bewegung als Tokens im Kopf der
 * Seite: var(--tp-ink), var(--tp-r-karte, 10px) ...
 *
 * Der Bestand laesst sich nicht in einem Zug umstellen. Deshalb zaehlt der
 * Guard je Datei die festen Hex-Farben und die festen Radien und vergleicht
 * mit der Baseline (qa/gestaltung-baseline.json): mehr als dort ist ein
 * Fehler, weniger ist erwuenscht (dann die Baseline mit --schreiben senken).
 * Eine neue Datei hat die Baseline 0.
 *
 * Nicht gezaehlt: Rueckfallwerte in var(--name, #hex) - so sollen Bausteine
 * schreiben -, Weiss und Schwarz, Werte aus Theme-Einstellungen ({{ ... }}),
 * Hex in Anfuehrungszeichen (Schema-Vorgaben, SVG-Attribute, Sprungmarken),
 * die Radien 0, 50 % und inherit. Ausgenommen sind die Token-Quelle selbst und
 * die Horizon-Basis.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ORDNER = ['blocks', 'snippets', 'sections', 'assets', 'layout'];

export const AUSGENOMMEN = new Set([
  'assets/base.css',
  'snippets/theme-styles-variables.liquid',
  'snippets/color-schemes.liquid',
  'snippets/tp-gestaltung.liquid',
]);

const NEUTRAL = new Set(['#fff', '#ffffff', '#000', '#000000']);
const HEX = /(^|[^"'&\w/])(#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4}))(?![0-9a-z_-])/gi;
const RADIUS = /border(?:-[a-z]+){0,2}-radius\s*:\s*([^;}"'\n]+)/gi;

/** Entfernt var(...) samt Rueckfallwert (auch verschachtelt) und Liquid-Ausgaben. */
export function ohneTokens(text) {
  let s = text.replace(/\{\{.*?\}\}/g, ' ');
  let vorher;
  do {
    vorher = s;
    s = s.replace(/var\(\s*--[\w-]+\s*(?:,[^()]*)?\)/g, 'TOKEN');
  } while (s !== vorher);
  return s;
}

/** Feste Hex-Farben in einer Zeile. */
export function hexIn(zeile) {
  const treffer = [];
  for (const m of ohneTokens(zeile).matchAll(HEX)) {
    if (!NEUTRAL.has(m[2].toLowerCase())) treffer.push(m[2]);
  }
  return treffer;
}

/** Ist ein border-radius-Wert eine feste Zahl ausserhalb der Tokens? */
export function radiusIstFest(wert) {
  const v = ohneTokens(wert).replace(/!important/g, '').trim();
  return v.split(/[\s/]+/).some((teil) => /\d/.test(teil) && !/^(0+(px|rem|em|%)?|50%)$/.test(teil));
}

/** Zaehlt feste Farben und Radien eines Dateiinhalts, mit Fundstellen. */
export function zaehle(text) {
  const stellen = [];
  text.split('\n').forEach((zeile, i) => {
    for (const h of hexIn(zeile)) stellen.push({ art: 'hex', zeile: i + 1, wert: h });
    for (const m of zeile.matchAll(RADIUS)) {
      if (radiusIstFest(m[1])) stellen.push({ art: 'radius', zeile: i + 1, wert: m[1].trim() });
    }
  });
  return {
    hex: stellen.filter((s) => s.art === 'hex').length,
    radius: stellen.filter((s) => s.art === 'radius').length,
    stellen,
  };
}

/** Alle geprueften Dateien mit ihren Zahlen. */
export function bestand(wurzel) {
  const dateien = {};
  const gehe = (rel) => {
    const abs = path.join(wurzel, rel);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) { gehe(r); continue; }
      if (!/\.(liquid|css)$/.test(e.name) || /\.min\./.test(e.name)) continue;
      if (AUSGENOMMEN.has(r)) continue;
      dateien[r] = zaehle(fs.readFileSync(path.join(wurzel, r), 'utf8'));
    }
  };
  ORDNER.forEach(gehe);
  return dateien;
}

/** Baseline aus dem Bestand: nur Dateien mit Befund, sortiert. */
export function alsBaseline(dateien) {
  const aus = {};
  for (const datei of Object.keys(dateien).sort()) {
    const { hex, radius } = dateien[datei];
    if (hex || radius) aus[datei] = { hex, radius };
  }
  return aus;
}

/** Vergleicht Bestand und Baseline. */
export function vergleiche(dateien, baseline) {
  const fehler = [];
  const gesunken = [];
  for (const [datei, ist] of Object.entries(dateien)) {
    const soll = baseline[datei] ?? { hex: 0, radius: 0 };
    for (const art of ['hex', 'radius']) {
      if (ist[art] > soll[art]) {
        fehler.push({ datei, art, ist: ist[art], soll: soll[art], stellen: ist.stellen.filter((s) => s.art === art) });
      } else if (ist[art] < soll[art]) {
        gesunken.push({ datei, art, ist: ist[art], soll: soll[art] });
      }
    }
  }
  for (const datei of Object.keys(baseline)) {
    if (!dateien[datei]) gesunken.push({ datei, art: 'datei', ist: 0, soll: baseline[datei].hex + baseline[datei].radius });
  }
  return { fehler, gesunken };
}
