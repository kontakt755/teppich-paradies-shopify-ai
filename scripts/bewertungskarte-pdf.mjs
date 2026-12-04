#!/usr/bin/env node
// Bewertungskarte fuers Warenpaket (A6 quer, und 4 Stueck auf A4 quer zum Schneiden).
// QR-Code lokal mit qrencode, PDF ueber Chromium wie die Ratgeber. Ergebnis liegt im
// Repository unter domains/shopify/ratgeber-pdf/pdf/ und wird vom Control Center ausgeliefert.
// Ziel: die Shop-Weiterleitung /bewerten (zeigt auf den Google-Bewertungslink, siehe
// docs/kundenbindung/bewertung-nach-zustellung.md, Abschnitt 1). Eine eigene Seite fuer
// Shop-Bewertungen gibt es nicht (Bewertungen nur je Produkt), deshalb nur ein QR-Code.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORDNER } from '../domains/shopify/ratgeber-pdf/vorlage.mjs';
import { mitBrowser } from '../domains/shopify/ratgeber-pdf/pdf.mjs';

export const KARTE_ZIEL = 'https://www.teppich-paradies.net/bewerten';

const datenUri = (datei, typ) => `data:${typ};base64,${readFileSync(join(ORDNER, datei)).toString('base64')}`;

function qrSvg() {
  const datei = join(ORDNER, 'qr', 'bewertungskarte.svg');
  execFileSync('qrencode', ['-t', 'SVG', '-l', 'M', '-m', '0', '--svg-path', '-o', datei, KARTE_ZIEL]);
  return readFileSync(datei, 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<svg /, '<svg preserveAspectRatio="xMidYMid meet" ');
}

function karte(logo, qr) {
  return `<div class="karte">
  <div class="text">
    <img class="logo" src="${logo}" alt="Teppich Paradies">
    <h1>Vielen Dank für Ihren Einkauf!</h1>
    <p>Wie gefällt Ihnen Ihr neuer Boden? Wir freuen uns über Ihre ehrliche Bewertung bei Google. Das dauert nur zwei Minuten und hilft anderen bei der Wahl.</p>
    <p class="fuss">Frage oder Problem? Schreiben Sie uns:<br><b>kontakt@teppich-paradies.net</b> – wir kümmern uns.</p>
  </div>
  <div class="qr-block">
    <div class="qr">${qr}</div>
    <div class="qr-titel">Bewertung bei Google</div>
    <div class="qr-url">teppich-paradies.net/bewerten</div>
  </div>
</div>`;
}

export function kartenHtml({ vier = false } = {}) {
  const schriften = [400, 500, 700].map((w) => `@font-face{font-family:'Inter';src:url(${datenUri(`inter-${w}.woff`, 'font/woff')}) format('woff');font-weight:${w};}`).join('\n');
  const k = karte(datenUri('logo.png', 'image/png'), qrSvg());
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Bewertungskarte – Teppich Paradies</title><style>${schriften}
@page { size: ${vier ? '297mm 210mm' : '148mm 105mm'}; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Inter', Arial, sans-serif; color: #1f1c1b; }
.blatt { display: grid; grid-template-columns: ${vier ? '148.5mm 148.5mm' : '148mm'}; grid-auto-rows: 105mm; }
.karte { display: flex; gap: 7mm; padding: 9mm 9mm 8mm; height: 105mm; ${vier ? 'outline: 0.2mm dashed #999;' : ''} }
.text { flex: 1; display: flex; flex-direction: column; }
.logo { height: 11mm; width: auto; align-self: flex-start; margin-bottom: 5mm; }
h1 { font-size: 14pt; font-weight: 700; line-height: 1.2; margin-bottom: 3mm; }
p { font-size: 10pt; line-height: 1.45; }
.fuss { margin-top: auto; font-size: 8.5pt; color: #3d3835; border-top: 0.3mm solid #1f1c1b; padding-top: 2.5mm; }
.qr-block { width: 44mm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.qr { width: 36mm; height: 36mm; }
.qr svg { width: 100%; height: 100%; }
.qr-titel { font-weight: 700; font-size: 10.5pt; margin-top: 3mm; }
.qr-url { font-size: 8pt; margin-top: 1mm; white-space: nowrap; }
</style></head><body><div class="blatt">${vier ? k.repeat(4) : k}</div></body></html>`;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await mitBrowser(async (page) => {
    for (const [vier, name] of [[false, 'bewertungskarte-a6.pdf'], [true, 'bewertungskarte-4-auf-a4.pdf']]) {
      const html = kartenHtml({ vier });
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const pdf = await page.pdf({ path: join(ORDNER, 'pdf', name), preferCSSPageSize: true, printBackground: true });
      console.log(name, pdf.length, 'Bytes');
    }
  });
}
