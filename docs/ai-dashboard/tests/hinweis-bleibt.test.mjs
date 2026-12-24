// Fehlerhinweise der Ladenpost (toast(..., 'err')) bleiben stehen, bis jemand sie schliesst oder die naechste Aktion gelingt;
// alle anderen Rueckmeldungen verschwinden weiter von selbst. Kleiner Seitennachbau statt Browser, erfundene Texte.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class El {
  constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, attribute: {}, hoert: {}, className: '', textContent: '', eltern: null }); }
  append(...e) { for (const x of e) { x.eltern = this; this.children.push(x); } }
  appendChild(e) { this.append(e); return e; }
  remove() { if (this.eltern) this.eltern.children = this.eltern.children.filter(x => x !== this); this.eltern = null; }
  get firstElementChild() { return this.children[0]; }
  setAttribute(n, w) { this.attribute[n] = w; }
  addEventListener(art, fn) { this.hoert[art] = fn; }
}
let ablage; let uhren;
globalThis.document = { createElement: t => new El(t), querySelector: s => (s === '#toastRoot' ? ablage : null) };
const { toast, stehendeHinweise, schliesseHinweis } = await import('../kern/helfer.mjs');
const echt = globalThis.setTimeout;
beforeEach(t => { ablage = new El('div'); uhren = []; globalThis.setTimeout = (fn, ms) => { uhren.push([fn, ms]); return 0; }; t.after?.(() => { globalThis.setTimeout = echt; }); });
const texte = () => ablage.children.map(e => e.dataset.text || e.textContent);
const zeitVergeht = () => { for (const [fn] of uhren) fn(); };
const knopf = el => el.children.find(x => x.className === 'toast-knopf');

test('Fehlerhinweis bleibt stehen, Erfolgsmeldung verschwindet nach 4,2 s', () => {
  toast('Bestelldaten sind gerade nicht lesbar.', 'err');
  toast('Notiz gespeichert');
  toast('Nicht gespeichert', 'crit');
  assert.deepEqual(uhren.map(u => u[1]), [4200, 4200], 'die Uhr laeuft nur fuer die zwei anderen');
  zeitVergeht();
  assert.deepEqual(texte(), ['Bestelldaten sind gerade nicht lesbar.']);
});

test('Schliessen-Knopf: beschriftet, nimmt den Hinweis weg und gibt den Fokus zurueck', () => {
  toast('Fehler', 'err');
  toast('Fertig');
  const [fehler, fertig] = ablage.children;
  assert.equal(knopf(fertig), undefined);
  const k = knopf(fehler);
  assert.equal(k.type, 'button');
  assert.equal(k.attribute['aria-label'], 'Hinweis schließen');
  let fokus = null;
  const feld = { isConnected: true, focus: o => { fokus = o; } };
  k.hoert.focus({ relatedTarget: feld });
  k.hoert.click();
  assert.deepEqual(texte(), ['Fertig']);
  assert.deepEqual(fokus, { preventScroll: true });
});

test('Gelungene Aktion nimmt nur weg, was beim Klick schon stand', () => {
  toast('Alter Fehler', 'err');
  const alteWeg = stehendeHinweise();
  toast('Fehler der Aktion davor, gerade erst gemeldet', 'err');
  alteWeg();
  assert.deepEqual(texte(), ['Fehler der Aktion davor, gerade erst gemeldet']);
  toast('Bitte oben auswählen, wer du bist.', 'err');
  stehendeHinweise('Bitte oben auswählen, wer du bist.')();
  assert.equal(ablage.children.length, 1);
});

test('Derselbe Fehler stapelt sich nicht; kein Fehler faellt ungelesen weg, nur Kurzlebiges weicht', () => {
  toast('A', 'err'); toast('A', 'err');
  assert.deepEqual(texte(), ['A']);
  for (const t of ['B', 'C', 'D', 'E']) toast(t, 'err');
  assert.deepEqual(texte(), ['A', 'B', 'C', 'D', 'E']);
  for (const t of ['kurz 1', 'kurz 2', 'kurz 3']) toast(t);
  assert.deepEqual(texte(), ['A', 'B', 'C', 'D', 'E', 'kurz 2', 'kurz 3'], 'zu sehen: ein Fehler und zwei Rueckmeldungen');
});

test('Mehrere Fehler: der Knopf des neuesten zaehlt die uebrigen, „Schließen“ fuehrt zum naechsten und am Ende zurueck ins Feld', () => {
  for (const t of ['A', 'B', 'C']) toast(t, 'err');
  const [a, b, c] = ablage.children.map(knopf);
  assert.deepEqual([a, b, c].map(k => k.textContent), ['Schließen', 'Schließen (1 weiterer)', 'Schließen (2 weitere)']);
  assert.equal(c.attribute['aria-label'], 'Hinweis schließen (2 weitere)');
  const fokus = [];
  const feld = { isConnected: true, focus: () => fokus.push('feld') };
  b.focus = () => fokus.push('b'); a.focus = () => fokus.push('a');
  c.hoert.focus({ relatedTarget: feld });
  c.hoert.click(); b.hoert.focus({ relatedTarget: null }); b.hoert.click(); a.hoert.click();
  assert.deepEqual(fokus, ['b', 'a', 'feld']);
  assert.equal(ablage.children.length, 0);
  toast('D', 'err'); toast('E', 'err');
  const neueste = knopf(ablage.children[1]);
  stehendeHinweise('D')();
  assert.equal(neueste.textContent, 'Schließen', 'Zahl stimmt auch, wenn einer von selbst weggeht');
});

test('Der Hinweis gehoert erkennbar zur Ladenpost, auch in anderen Bereichen; andere Rueckmeldungen unveraendert', () => {
  toast('Nicht verschoben.', 'err'); toast('Nicht gespeichert', 'crit');
  assert.deepEqual(ablage.children.map(e => e.textContent), ['Ladenpost: Nicht verschoben.', 'Nicht gespeichert']);
});

test('Aufraeumen haengt nie: auch wenn ein Hinweis sich nicht entfernen laesst, kommt toast() zurueck', () => {
  let versuche = 0;
  for (let i = 0; i < 6; i += 1) {
    toast(`Nr. ${i}`);
    // Bricht eine Endlosschleife ab, statt den ganzen Testlauf anzuhalten.
    ablage.children.at(-1).remove = () => { versuche += 1; if (versuche > 50) throw new Error('Endlosschleife beim Aufraeumen'); };
  }
  assert.equal(ablage.children.length, 6);
  assert.equal(versuche, 1 + 2 + 3);
});

test('Esc schliesst den neuesten stehenden Hinweis, sonst nichts', () => {
  assert.equal(schliesseHinweis(), false);
  toast('A', 'err'); toast('B', 'err'); toast('kurz');
  assert.equal(schliesseHinweis(), true);
  assert.deepEqual(texte(), ['A', 'kurz']);
});

test('Vorlesen, Platz unter dem Hinweis, Sitzungsende: Anschluss in Seite und Stil', () => {
  const lies = d => fs.readFileSync(new URL(d, import.meta.url), 'utf8');
  assert.match(lies('../index.html'), /id="toastRoot"[^>]*aria-live="assertive"/);
  assert.match(lies('../app.css'), /body:has\(\.toast\.err\) #main::after \{[^}]*height: var\(--hinweis-h, 0px\)/);
  assert.match(lies('../app.css'), /body\.nav-offen \.toast\.err, body:has\(#dialogRoot [^{]*\.toast\.err \{ display: none; \}/, 'nie ueber Dialog oder Menue');
  assert.match(lies('../app.css'), /\.toast\.err:has\(~ \.toast\.err\) \{ display: none; \}/, 'nur der neueste ist zu sehen');
  assert.match(lies('../stile/post.css'), /\.post-raster \{[^}]*height: calc\(100vh - 130px - var\(--hinweis-h, 0px\)\)/);
  assert.match(lies('../ereignisse.mjs'), /'tp-sitzung-beendet', \(\) => stehendeHinweise\(\)\(\)/);
});
