// FAQPage-JSON-LD der Ratgeber-Artikel: snippets/tp-seiten-faq-structured-data
// gibt fuer template 'article' die sichtbare Gruppe <h2>Häufige Fragen</h2> mit
// Fragen als <h3> ueber snippets/tp-faq-beschreibung-structured-data aus.
// Dieser Test rendert das echte Snippet mit den echten Artikeln aus
// content/ratgeber, damit ein neuer Artikel mit abweichender Schreibweise
// auffaellt, statt still ohne Markup zu bleiben. Kein zweites FAQPage-Snippet
// am Artikel bauen: zwei Knoten je URL wertet Google als widerspruechlich.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Liquid } from 'liquidjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lies = (datei) => readFileSync(path.join(root, datei), 'utf8');
const ohneDoc = (datei) => lies(datei).replace(/{%-?\s*doc\s*-?%}[\s\S]*?{%-?\s*enddoc\s*-?%}/g, '');
const engine = new Liquid({ templates: {
  'tp-faq-beschreibung-structured-data': ohneDoc('snippets/tp-faq-beschreibung-structured-data.liquid'),
} });

const faq = async (html) => {
  const aus = await engine.parseAndRender(
    "{% render 'tp-faq-beschreibung-structured-data', html: html, seiten_url: 'https://x.test/a', ebene: 'h2' %}",
    { html },
  );
  const skripte = [...aus.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.ok(skripte.length <= 1, 'hoechstens ein FAQPage-Skript je Artikel');
  return skripte.length ? JSON.parse(skripte[0][1]) : null;
};

const artikel = readdirSync(path.join(root, 'content/ratgeber'), { recursive: true })
  .filter((d) => d.endsWith('.html'))
  .map((d) => ({ datei: d, html: lies(path.join('content/ratgeber', d)) }));

test('Artikelvorlage bindet den Parser mit Ebene h2 ein', () => {
  assert.match(
    lies('snippets/tp-seiten-faq-structured-data.liquid'),
    /when 'article'\s*render 'tp-faq-beschreibung-structured-data', html: article\.content, seiten_url: canonical_url, ebene: 'h2'/,
  );
  assert.match(lies('layout/theme.liquid'), /render 'tp-seiten-faq-structured-data'/);
});

test('drei echte Artikel: Fragenzahl, Wortlaut, gueltiges JSON', async () => {
  const erwartet = {
    'teppichboden/teppichboden-druckstellen-moebel.html': [5, 'Wie lange dauert es, bis sich der Flor aufstellt?'],
    'teppichboden/teppich-kuerzen-und-zuschneiden.html': [3, 'Kann ich einen Teppich selbst kürzen?'],
    'teppichboden/teppichboden-mietwohnung.html': [2, 'Darf ich Teppichboden in der Mietwohnung verkleben?'],
  };
  for (const [datei, [anzahl, erste]] of Object.entries(erwartet)) {
    const j = await faq(lies(path.join('content/ratgeber', datei)));
    assert.equal(j['@type'], 'FAQPage', datei);
    assert.equal(j['@id'], 'https://x.test/a#faq');
    for (const q of j.mainEntity) {
      assert.equal(q['@type'], 'Question');
      assert.ok(q.name.endsWith('?'), `${datei}: ${q.name}`);
      assert.ok(q.acceptedAnswer.text.length > 10, `${datei}: leere Antwort zu ${q.name}`);
      assert.doesNotMatch(q.acceptedAnswer.text, /[<>]/, `${datei}: HTML in der Antwort`);
    }
    assert.equal(j.mainEntity.length, anzahl, datei);
    assert.equal(j.mainEntity[0].name, erste);
  }
});

test('jeder Artikel mit FAQ-Abschnitt wird vollstaendig erkannt, ohne FAQ kein Skript', async () => {
  let mitFaq = 0;
  for (const { datei, html } of artikel) {
    const teile = html.split(/<h2[^>]*>\s*Häufig(?:e| gestellte) Fragen\s*<\/h2>/);
    const j = await faq(html);
    if (teile.length < 2) {
      assert.equal(j, null, `${datei}: FAQPage ohne sichtbaren FAQ-Abschnitt`);
      continue;
    }
    mitFaq += 1;
    const fragen = (teile[1].split('<h2')[0].match(/<h3[\s>]/g) || []).length;
    assert.ok(j, `${datei}: FAQ-Abschnitt nicht erkannt (abweichende Ueberschrift?)`);
    assert.equal(j.mainEntity.length, fragen, `${datei}: Fragenzahl`);
  }
  assert.ok(mitFaq >= 20, `nur ${mitFaq} Artikel mit FAQ gefunden`);
});
