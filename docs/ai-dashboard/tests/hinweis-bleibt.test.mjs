// Fehlerhinweise der Ladenpost (toast(..., 'err')) bleiben stehen, bis jemand sie schliesst oder die naechste Aktion gelingt;
// alle anderen Rueckmeldungen verschwinden weiter von selbst. Kleiner Seitennachbau statt Browser, erfundene Texte.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class El {
  constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, attribute: {}, hoert: {}, className: '', textContent: '', eltern: null }); }
  append(...e) { for (const x of e) { x.eltern = this; this.children.push(x); } }
  appendChild(e) { this.append(e); return e; }
  get isConnected() { return Boolean(this.eltern); }
  /** Wie im Browser: der Fokus wandert, der neue Traeger erfaehrt, wo er vorher war. */
  focus() { const alt = document.activeElement; if (alt === this) return; document.activeElement = this; this.hoert.focus?.({ relatedTarget: alt }); }
  /** `maus`: erst mousedown (nimmt den Fokus, wenn ihn niemand haelt), dann click mit detail 1; sonst Tastatur (detail 0). */
  klick({ maus = false, safari = false } = {}) { if (maus) { let gehalten = false; this.hoert.mousedown?.({ preventDefault: () => { gehalten = true; } }); if (!gehalten) { if (safari) document.activeElement = null; else this.focus(); } } this.hoert.click({ detail: maus ? 1 : 0 }); }
  remove() { if (this.children.includes(document.activeElement) || document.activeElement === this) document.activeElement = null; if (this.eltern) this.eltern.children = this.eltern.children.filter(x => x !== this); this.eltern = null; }
  get firstElementChild() { return this.children[0]; }
  setAttribute(n, w) { this.attribute[n] = w; }
  addEventListener(art, fn) { this.hoert[art] = fn; }
}
let ablage; let uhren;
let seite;
globalThis.document = { activeElement: null, createElement: t => new El(t), querySelector: s => ({ '#toastRoot': ablage, '#main': seite })[s] ?? null, getElementById: id => seite.children.find(x => x.id === id) ?? null };
/** Textfeld in der Seite, in dem gerade geschrieben wird. */
const schreibfeld = () => { const f = new El('textarea'); f.id = 'briefText'; seite.append(f); f.focus(); return f; };
const { toast, stehendeHinweise, schliesseHinweis } = await import('../kern/helfer.mjs');
const echt = globalThis.setTimeout;
beforeEach(t => { ablage = new El('div'); seite = new El('main'); document.activeElement = null; uhren = []; globalThis.setTimeout = (fn, ms) => { uhren.push([fn, ms]); return 0; }; t.after?.(() => { globalThis.setTimeout = echt; }); });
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
  const feld = schreibfeld();
  k.focus();
  k.klick();
  assert.deepEqual(texte(), ['Fertig']);
  assert.equal(document.activeElement, feld);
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

test('Derselbe Fehler stapelt sich nicht; neue Hinweise verdraengen keinen Fehler, nur Kurzlebiges weicht', () => {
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
  const feld = schreibfeld();
  c.focus();
  c.klick(); assert.equal(document.activeElement, b);
  b.klick(); assert.equal(document.activeElement, a);
  a.klick(); assert.equal(document.activeElement, feld);
  assert.equal(ablage.children.length, 0);
  toast('D', 'err'); toast('E', 'err');
  const neueste = knopf(ablage.children[1]);
  stehendeHinweise('D')();
  assert.equal(neueste.textContent, 'Schließen', 'Zahl stimmt auch, wenn einer von selbst weggeht');
});

test('Maus auf „Schließen“ bei mehreren Hinweisen: der Fokus bleibt im Textfeld, die Leertaste trifft keinen Hinweis', () => {
  for (const t of ['A', 'B', 'C']) toast(t, 'err');
  const feld = schreibfeld();
  knopf(ablage.children.at(-1)).klick({ maus: true });
  assert.deepEqual([texte(), document.activeElement === feld], [['A', 'B'], true]);
  // Safari gibt einem angeklickten Knopf keinen Fokus, das Textfeld verliert ihn trotzdem - ausser der Knopf haelt ihn fest.
  toast('D', 'err');
  knopf(ablage.children.at(-1)).klick({ maus: true, safari: true });
  assert.equal(document.activeElement, feld);
  // Fokus stand schon per Tabulator auf dem Knopf, geklickt wird mit der Maus: zurueck ins Feld.
  knopf(ablage.children.at(-1)).focus();
  knopf(ablage.children.at(-1)).klick({ maus: true });
  assert.deepEqual([texte(), document.activeElement === feld], [['A'], true]);
});

test('Neuer Fehler: wer schreibt, behaelt den Fokus; steht er auf „Schließen“, geht er zum neuen Knopf und danach zurueck ins Feld', () => {
  const feld = schreibfeld();
  toast('A', 'err'); toast('B', 'err');
  assert.equal(document.activeElement, feld);
  knopf(ablage.children.at(-1)).focus();
  toast('C', 'err');
  assert.equal(document.activeElement, knopf(ablage.children.at(-1)), 'der alte Knopf ist verborgen, der neue hat den Fokus');
  toast('C', 'err');
  assert.equal(document.activeElement, knopf(ablage.children.at(-1)), 'auch wenn derselbe Fehler neu eingesetzt wird');
  stehendeHinweise()();
  assert.equal(document.activeElement, feld, 'gelungene Aktion raeumt alles weg');
});

test('Fokus nie im Nichts: neu gezeichnetes Feld findet sich ueber die Kennung wieder, sonst die Seite', () => {
  const feld = schreibfeld();
  toast('A', 'err');
  knopf(ablage.children[0]).focus();
  feld.remove();
  const neu = new El('textarea'); neu.id = 'briefText'; seite.append(neu);
  schliesseHinweis();
  assert.equal(document.activeElement, neu);
  toast('B', 'err');
  knopf(ablage.children[0]).focus();
  neu.remove();
  knopf(ablage.children[0]).klick();
  assert.equal(document.activeElement, seite);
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
  assert.match(lies('../stile/post.css'), /\.page:has\(> \.post-raster\) \{[^}]*height: calc\(100vh - var\(--post-oben, 0px\) - var\(--hinweis-h, 0px\)\)/);
  assert.match(lies('../stile/post.css'), /#main:has\(> \.post-raster\)::after \{ display: none; \}/, 'nicht doppelt abziehen');
  assert.match(lies('../ereignisse.mjs'), /'tp-sitzung-beendet', \(\) => stehendeHinweise\(\)\(\)/);
});
