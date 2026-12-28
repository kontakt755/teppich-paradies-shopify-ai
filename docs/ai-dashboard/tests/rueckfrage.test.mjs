/**
 * Rueckfrage mit "Abbrechen" als Vorgabe (bausteine/rueckfrage.mjs, Pruefung PR 3553): Fokus auf "Abbrechen", Escape,
 * Enter auf dem Fokus, Klick daneben und Seitenwechsel sind nie Zustimmung; danach steht der Fokus wieder, wo er war.
 * Nachgebaute Seite ohne Browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function seite() {
  const hoerer = {};
  const fenster = {};
  const doc = { activeElement: null };
  const knopf = wert => ({ dataset: { rueckfrage: wert }, isConnected: true, focus() { doc.activeElement = this; }, closest: sel => (sel === '[data-rueckfrage]' ? knopfVon(wert) : sel === '.dialog' ? {} : null) });
  let knoepfe = [];
  const knopfVon = wert => knoepfe.find(k => k.dataset.rueckfrage === wert) || null;
  const root = {
    html: '',
    get children() { return this.html ? [1] : []; },
    set innerHTML(html) { this.html = html; knoepfe = html ? [knopf('nein'), knopf('ja')] : []; },
    get innerHTML() { return this.html; },
    addEventListener(typ, fn) { hoerer[typ] = fn; },
    removeEventListener(typ) { delete hoerer[typ]; },
    querySelector: sel => (sel === '[data-rueckfrage="nein"]' ? knopfVon('nein') : null),
    querySelectorAll: sel => (sel === '[data-rueckfrage]' ? knoepfe : []),
  };
  doc.querySelector = sel => (sel === '#dialogRoot' ? root : null);
  const senden = { isConnected: true, focus() { doc.activeElement = this; } };
  const taste = (key, mehr = {}) => hoerer.keydown?.({ key, stopPropagation() {}, preventDefault() {}, ...mehr });
  const klick = target => hoerer.click?.({ target });
  return {
    doc, root, senden, taste, klick, knopfVon,
    fenster: { addEventListener: (t, fn) => { fenster[t] = fn; }, removeEventListener: t => { delete fenster[t]; }, confirm: () => { throw new Error('window.confirm darf nicht kommen'); } },
    seitenwechsel: () => fenster.hashchange?.(),
    hoertSeite: () => Boolean(fenster.hashchange && fenster.popstate),
  };
}

async function mitSeite(fn) {
  const s = seite();
  const alt = { document: globalThis.document, add: globalThis.addEventListener, remove: globalThis.removeEventListener, window: globalThis.window };
  Object.assign(globalThis, { document: s.doc, addEventListener: s.fenster.addEventListener, removeEventListener: s.fenster.removeEventListener, window: s.fenster });
  try {
    const { rueckfrage } = await import('../bausteine/rueckfrage.mjs');
    s.senden.focus();
    await fn(s, () => rueckfrage('Von Testkunde sind 2 neue Mails da, eine davon ist noch nicht geöffnet. Bitte erst alle ansehen.', { ja: 'Trotzdem senden' }));
  } finally {
    for (const [k, v] of Object.entries({ document: alt.document, addEventListener: alt.add, removeEventListener: alt.remove, window: alt.window })) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
  }
}

test('Rückfrage: Fokus auf „Abbrechen“; Enter darauf, Escape, Klick daneben und Seitenwechsel sind Abbrechen, danach Fokus wieder auf „Senden“', async () => {
  await mitSeite(async (s, frage) => {
    const faelle = {
      enter: () => s.klick(s.doc.activeElement), // Enter auf dem Knopf mit Fokus loest dessen Klick aus
      escape: () => s.taste('Escape'),
      daneben: () => s.klick({ closest: () => null }),
      seitenwechsel: () => s.seitenwechsel(),
    };
    for (const [name, tu] of Object.entries(faelle)) {
      const p = frage();
      assert.equal(s.doc.activeElement, s.knopfVon('nein'), `${name}: Fokus auf „Abbrechen“`);
      assert.match(s.root.innerHTML, /role="alertdialog"/);
      assert.equal(s.hoertSeite(), true, 'Seitenwechsel wird beobachtet');
      s.taste('a'); s.klick({ closest: sel => (sel === '.dialog' ? {} : null) }); // Taste und Klick im Text: nichts entschieden
      tu();
      assert.equal(await p, false, `${name} ist nie Zustimmung`);
      assert.equal(s.root.innerHTML, '', `${name}: Dialog geschlossen`);
      assert.equal(s.doc.activeElement, s.senden, `${name}: Fokus wieder auf „Senden“`);
      assert.equal(s.hoertSeite(), false, 'nach der Antwort kein Beobachter mehr');
    }
  });
});

test('Rückfrage: nur der Knopf „Trotzdem …“ stimmt zu; Tab wechselt zwischen den beiden Knöpfen', async () => {
  await mitSeite(async (s, frage) => {
    const p = frage();
    assert.match(s.root.innerHTML, />Trotzdem senden</);
    s.taste('Tab');
    assert.equal(s.doc.activeElement, s.knopfVon('ja'));
    s.taste('Tab', { shiftKey: true });
    assert.equal(s.doc.activeElement, s.knopfVon('nein'));
    // Gehaltenes Enter (Wiederholung) entscheidet nichts.
    let verhindert = 0;
    s.taste('Enter', { repeat: true, preventDefault() { verhindert += 1; } });
    assert.equal(verhindert, 1, 'Tastenwiederholung loest keinen Knopf aus');
    assert.match(s.root.innerHTML, /alertdialog/, 'die Frage steht noch');
    s.klick(s.knopfVon('ja'));
    assert.equal(await p, true);
    // Ein zweiter Klick nach der Antwort entscheidet nichts mehr (keine Hoerer, keine zweite Frage).
    assert.equal(s.root.innerHTML, '');
  });
});
