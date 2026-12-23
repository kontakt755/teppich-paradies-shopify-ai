import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Formraum lädt pro Auswahl einmal und folgt dem sichtbaren Bereich', () => {
  let Typ, ziel;
  const bilder = [], attribute = {};
  const knopf = {
    getAttribute: k => attribute[k],
    setAttribute: (k, v) => { attribute[k] = v; },
    prepend: () => {},
  };
  runInNewContext(readFileSync(new URL('../../assets/tp-yasmin-form.js', import.meta.url), 'utf8'), {
    customElements: { get: () => undefined, define: (_, t) => { Typ = t; } },
    HTMLElement: class {},
    Image: class { constructor() { bilder.push(this); } remove() {} },
  });
  const raum = new Typ();
  const anfrage = { hidden: true };
  raum.closest = () => ({ querySelector: k => k === '[data-anfrage]' ? anfrage : { after: () => { ziel = k; } } });
  raum.querySelector = () => knopf;
  raum.dataset = { titel: 'Test', rund: 'kreis.webp', organisch: 'frei.webp' };
  const wechseln = form => { raum.dataset.auswahl = form; raum.attributeChangedCallback(); };
  raum.connectedCallback();
  wechseln('oval');
  assert.equal(bilder.length, 0);
  wechseln('rund');
  bilder[0].onerror();
  wechseln('rund');
  assert.equal(bilder.length, 1);
  wechseln('organisch');
  anfrage.hidden = false;
  bilder[1].onload();
  assert.equal(ziel, '[data-formraum-anfrage]');
  knopf.onclick();
  assert.match(attribute['aria-label'], /Formbeispiel Test.*organisch verkleinern/);
  wechseln('rund');
  anfrage.hidden = true;
  bilder[2].onload();
  assert.equal(ziel, '[data-formraum-kauf]');
  assert.equal(attribute['aria-expanded'], 'false');
  wechseln('');
  bilder[2].onload();
  assert.equal(raum.hidden, true);
});
