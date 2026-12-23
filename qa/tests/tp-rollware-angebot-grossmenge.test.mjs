// Kundenreise 23.12. (B3): Ueber 50 m verschwand der Angebotskasten, es blieb nur
// "bitte kurz anrufen". Grossmengen sind die wertvollsten Anfragen - der Kasten
// bleibt stehen und nimmt Breite und Laenge mit auf die Kontaktseite.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../../assets/tp-rollware-rechner.js', import.meta.url), 'utf8');

test('calculate(): ueber der Hoechstlaenge Angebotskasten zeigen, nicht bei Sonderposten mit Bestand', () => {
  assert.match(js, /if \(angebotBox && tooLong && !tpRcCfg\.bestandGefuehrt && w > 0 && !wErr\) angebotBox\.hidden = false;/);
  // Die Zeile steht nach dem Zuruecksetzen am Anfang von calculate().
  const reset = js.indexOf('if (angebotBox) angebotBox.hidden = true;');
  const zeigen = js.indexOf('if (angebotBox && tooLong');
  assert.ok(reset > 0 && zeigen > reset);
});

function klick({ laenge, fehlt, feld = 'laenge', fehler = '' }) {
  const start = js.indexOf("  [root.querySelector('[data-rwc-verlegung]'), angebotBox].forEach");
  const end = js.indexOf("\n  cta.addEventListener('click'", start);
  assert.ok(start > 0 && end > start, 'Anker fehlt');
  let handler;
  const link = {
    href: '/pages/kontakt?thema=angebot&produkt=Titavo&handle=titavo',
    getAttribute() { return this.href; },
    addEventListener: (_e, fn) => { handler = fn; },
  };
  const c = vm.createContext({
    URL, window: { location: { origin: 'https://www.teppich-paradies.net' } },
    root: { querySelector: () => null }, angebotBox: link, MAX_LENGTH_CM: 5000,
    fehlendesFeld: () => (fehlt ? { feld } : null), selectedWidth: () => 400,
    getEffectiveLengthCm: () => laenge, lengthInput: { value: String(laenge) }, einheitAktiv: 'cm',
    ART: { parseMass: () => ({ fehler }) },
  });
  vm.runInContext(js.slice(start, end), c);
  handler();
  return new URL(link.href, 'https://www.teppich-paradies.net').searchParams;
}

test('Angebotslink: 55 m nimmt Produkt, Breite und Laenge mit', () => {
  const q = klick({ laenge: 5500, fehlt: true });
  assert.equal(q.get('produkt'), 'Titavo');
  assert.equal(q.get('breite'), '400 cm');
  assert.equal(q.get('laenge_cm'), '5500');
});

test('Angebotslink: gueltige Masse wie bisher, fehlende Breite oder unlesbare Zahl ohne Masse', () => {
  assert.equal(klick({ laenge: 3500, fehlt: false }).get('laenge_cm'), '3500');
  assert.equal(klick({ laenge: 5500, fehlt: true, feld: 'breite' }).get('laenge_cm'), null);
  assert.equal(klick({ laenge: 5001, fehlt: true, fehler: 'zu_gross' }).get('laenge_cm'), null);
  assert.equal(klick({ laenge: 50, fehlt: true }).get('laenge_cm'), null);
});
