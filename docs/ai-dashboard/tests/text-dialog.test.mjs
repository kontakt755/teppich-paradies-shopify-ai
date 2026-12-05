/**
 * Text-Dialog: Wird der Text im Feld geaendert, muss auch "Im Mailprogramm oeffnen"
 * den geaenderten Text nehmen - sonst geht die Korrektur des Mitarbeiters verloren.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function seite() {
  const feld = { value: '', hoerer: {}, addEventListener(typ, fn) { this.hoerer[typ] = fn; } };
  const link = { href: '' };
  const knopf = { focus() {} };
  const root = { set innerHTML(html) {
    this.html = html;
    feld.value = (html.match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/) || [])[1] || '';
    feld.readonly = /<textarea[^>]* readonly/.test(html);
    link.da = html.includes('data-mailto');
    link.href = ((html.match(/href="(mailto:[^"]*)"/) || [])[1] || '').replace(/&amp;/g, '&');
  } };
  const document = { querySelector: sel => sel === '#dialogRoot' ? root : sel === '#abTxt' ? feld
    : sel === '#dialogRoot [data-mailto]' ? (link.da ? link : null) : sel === '#dialogRoot [data-kopieren]' ? knopf : null };
  return { document, feld, link, root };
}

test('Text-Dialog: geaenderter Text landet auch im Mailprogramm-Link', async () => {
  const s = seite();
  globalThis.document = s.document;
  try {
    const { textDialog, mailtoFuer } = await import('../bausteine/text-dialog.mjs');
    textDialog({ titel: 'Liefertermin', an: 'kunde@example.invalid', betreff: 'Ihre Bestellung #1', text: 'Erster Text', bearbeitbar: true });
    assert.equal(s.feld.readonly, false);
    assert.equal(s.link.href, mailtoFuer('kunde@example.invalid', 'Ihre Bestellung #1', 'Erster Text'));
    s.feld.value = 'Geänderter Text & mehr';
    s.feld.hoerer.input();
    assert.equal(s.link.href, 'mailto:kunde%40example.invalid?subject=Ihre%20Bestellung%20%231&body=Ge%C3%A4nderter%20Text%20%26%20mehr');

    // Nur lesbar: Feld gesperrt, kein Nachziehen noetig.
    const t = seite();
    globalThis.document = t.document;
    textDialog({ titel: 'Liefertermin', an: 'kunde@example.invalid', betreff: 'B', text: 'Fest' });
    assert.equal(t.feld.readonly, true);
    assert.equal(t.feld.hoerer.input, undefined);

    // Ohne Adresse gibt es keinen Link - und keinen Fehler.
    const u = seite();
    globalThis.document = u.document;
    textDialog({ titel: 'Liefertermin', an: '', betreff: 'B', text: 'Fest', bearbeitbar: true });
    assert.equal(u.link.da, false);
    assert.equal(mailtoFuer('', 'B', 'x'), '');
  } finally { delete globalThis.document; }
});
