// Custom Pixel "TP Funnel und Musterbestellung" (domains/marketing/tp-funnel-pixel.js):
// Ads-Conversion "Kauf Ware" nur, wenn mindestens ein Artikel kein Muster ist
// (Inhaber 26.11.2026). Muster mit 4,99 EUR Versand (ab 01.12.) zaehlen nicht.
// Kein eigenes GA4-purchase (kommt von der Google-&-YouTube-App).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const quelle = readFileSync(new URL('../../domains/marketing/tp-funnel-pixel.js', import.meta.url), 'utf8');

function lauf(checkout, label = 'TESTLABEL', musterLabel = 'MUSTERLABEL') {
  const code = quelle
    .replace(/const ADS_KAUF_WARE_LABEL = '[^']*'/, `const ADS_KAUF_WARE_LABEL = '${label}'`)
    .replace(/const ADS_MUSTER_LABEL = '[^']*'/, `const ADS_MUSTER_LABEL = '${musterLabel}'`);
  const handler = {};
  const el = { parentNode: { insertBefore() {} } };
  const ctx = {
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [el] },
    init: { customerPrivacy: { marketingAllowed: true, analyticsProcessingAllowed: true }, context: { document: { location: { href: 'https://x/' } } } },
    analytics: { subscribe: (name, fn) => { handler[name] = fn; } },
  };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  handler.checkout_completed({ data: { checkout }, context: { document: { location: { href: 'https://x/thank-you' } } } });
  return Array.from(ctx.dataLayer, (a) => Array.from(a));
}

const zeile = (typ, sku) => ({ title: 't', quantity: 1, variant: { sku, product: { type: typ } } });
const bestellung = (items, betrag) => ({ lineItems: items, totalPrice: { amount: betrag }, currencyCode: 'EUR', order: { id: '7001' } });
const conversions = (dl, label) => dl.filter((a) => a[0] === 'event' && a[1] === 'conversion' && a[2].send_to === `AW-10991759596/${label}`);
const kaeufe = (dl) => conversions(dl, 'TESTLABEL');
const musterConv = (dl) => conversions(dl, 'MUSTERLABEL');

test('Warenkauf: eine Conversion mit Bruttobetrag und transaction_id', () => {
  const k = kaeufe(lauf(bestellung([zeile('Teppichboden', 'TEPDERB4_039')], 1980.8)));
  assert.equal(k.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(k[0][2])), { send_to: 'AW-10991759596/TESTLABEL', value: 1980.8, currency: 'EUR', transaction_id: '7001' });
});

test('Ware ohne SKU (Teppich nach Mass) zaehlt', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Teppich nach Maß', null), zeile('Service', null)], 772))).length, 1);
});

test('Musterbestellung mit 4,99 EUR Versand: keine Conversion', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Musterservice', 'M-JAB-3769-264'), zeile('Musterservice', 'M-TEPLARA04_173')], 4.99))).length, 0);
});

test('Gratismuster und Sammelmuster: keine Conversion', () => {
  assert.equal(kaeufe(lauf(bestellung([zeile('Musterservice', 'TP-MUSTER-000')], 0))).length, 0);
});

test('Mischkorb Muster + Ware: Conversion mit Gesamtbetrag', () => {
  const k = kaeufe(lauf(bestellung([zeile('Musterservice', 'M-X'), zeile('Bauchemie', 'ZUBSARHAVS_43')], 28.88)));
  assert.equal(k.length, 1);
  assert.equal(k[0][2].value, 28.88);
});

test('ohne Label nichts an Ads, nie ein eigenes GA4-purchase', () => {
  const dl = lauf(bestellung([zeile('Teppichboden', 'A')], 100), '', '');
  assert.equal(kaeufe(dl).length, 0);
  assert.ok(!dl.some((a) => a[0] === 'config' && a[1] === 'AW-10991759596'));
  assert.ok(!lauf(bestellung([zeile('Teppichboden', 'A')], 100)).some((a) => a[1] === 'purchase'));
});

// w-602 (10.12.2026): eigene sekundaere Aktion Musterbestellung.
test('reine Musterbestellung: eine Conversion Musterbestellung mit 1 EUR, auch mit Versandkosten', () => {
  for (const betrag of [0, 4.99]) {
    const m = musterConv(lauf(bestellung([zeile('Musterservice', 'M-X'), zeile('Musterservice', 'M-Y')], betrag)));
    assert.equal(m.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(m[0][2])), { send_to: 'AW-10991759596/MUSTERLABEL', value: 1, currency: 'EUR', transaction_id: '7001' });
  }
});

test('Warenkauf, Mischkorb und 0-EUR-Ware: keine Conversion Musterbestellung', () => {
  for (const [items, betrag] of [
    [[zeile('Teppichboden', 'A')], 100],
    [[zeile('Musterservice', 'M-X'), zeile('Bauchemie', 'B')], 28.88],
    [[zeile('Teppichboden', 'A')], 0],
  ]) assert.equal(musterConv(lauf(bestellung(items, betrag))).length, 0);
});

test('hinterlegtes Muster-Label entspricht der Ads-Aktion', () => {
  assert.match(quelle, /const ADS_MUSTER_LABEL = 'dESMCJnqysgdEOzho_ko'/);
});

// w-609 (09.12.2026): Formular geoeffnet und Preisklassen-Klick gehen an GA4.
test('Pixel abonniert tp_lead_form_open und tp_preisklasse_klick', () => {
  for (const name of ['tp_lead_form_open', 'tp_preisklasse_klick']) {
    assert.match(quelle, new RegExp(`'${name}'`));
  }
  const theme = readFileSync(new URL('../../snippets/tp-lead-events.liquid', import.meta.url), 'utf8')
    + readFileSync(new URL('../../snippets/tp-funnel-events.liquid', import.meta.url), 'utf8');
  assert.match(theme, /publish\('tp_lead_form_open'/);
  assert.match(theme, /publish\('tp_preisklasse_klick'/);
});

// #2996: gueltiges Mass und sichtbarer Endpreis. Das Skript aus dem Snippet gegen ein Mini-DOM.
function messSeite(rechner) {
  const skript = readFileSync(new URL('../../snippets/tp-funnel-events.liquid', import.meta.url), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
  const hoerer = {}, gesendet = [], timer = [];
  const zustand = { vorbelegt: false, preis: '129,00 €', laenge: '400', verdeckt: false };
  const preis = {
    get textContent() { return zustand.preis; },
    closest: () => null,
    contains: (e) => e === preis,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 20 }),
  };
  const root = {
    querySelector: () => preis,
    hasAttribute: () => zustand.vorbelegt,
    getAttribute: (n) => (n === 'data-tp-laenge' ? zustand.laenge : '200'),
  };
  const wurzel = rechner === 'einfassung' ? '[data-tp-ek]' : '.tp-kaufweg:not([data-tp-ek])';
  const feld = rechner === 'einfassung' ? '[data-breite]' : '[data-length-input]';
  const eingabe = { closest: (s) => (s === wurzel ? root : s.includes(feld) ? eingabe : null) };
  const an = (typ, fn) => { (hoerer[typ] ||= []).push(fn); };
  const document = { addEventListener: an, querySelector: () => null, elementFromPoint: () => (zustand.verdeckt ? {} : preis), visibilityState: 'visible' };
  const window = {
    location: { pathname: '/products/x', search: '' }, document, addEventListener: an,
    setTimeout: (fn) => timer.push(fn), clearTimeout: () => { timer.length = 0; },
    Shopify: { analytics: { publish: (name, data) => gesendet.push([name, data]) } },
  };
  vm.runInNewContext(skript, { window, document, URLSearchParams });
  const feuern = (typ, ereignis) => (hoerer[typ] || []).forEach((fn) => fn(ereignis));
  const ruhe = () => timer.splice(0).forEach((fn) => fn());
  return {
    zustand, gesendet, ruhe,
    tippen: (isTrusted = true) => { feuern('input', { target: eingabe, isTrusted }); ruhe(); },
    schnellKaufen: () => {
      feuern('input', { target: eingabe, isTrusted: true });
      feuern('click', { target: { closest: (s) => s === '[data-add-to-cart]' ? {} : null }, isTrusted: true });
    },
    scrollen: () => { feuern('scroll', {}); ruhe(); },
    namen: () => gesendet.map((g) => g[0]).filter((n) => /mass_gueltig|endpreis/.test(n)),
  };
}

for (const rechner of ['einfassung', 'rollware']) {
  test(`${rechner}: Mass und sichtbarer Preis je einmal, ohne Werte`, () => {
    const s = messSeite(rechner);
    s.scrollen();
    s.tippen(false); // Skript-Ereignis ist keine Nutzereingabe
    assert.deepEqual(s.namen(), []);
    s.zustand.verdeckt = true;
    s.tippen();
    assert.deepEqual(s.namen(), ['tp_mass_gueltig']);
    s.zustand.verdeckt = false;
    s.scrollen();
    s.tippen();
    assert.deepEqual(s.namen(), ['tp_mass_gueltig', 'tp_endpreis_sichtbar']);
    for (const [name, data] of s.gesendet.filter((g) => /mass_gueltig|endpreis/.test(g[0]))) {
      assert.deepEqual(Object.keys(data).sort(), ['page', 'product_handle', 'rechner'], name);
    }
  });
}

test('ohne Preis, ohne Laenge oder mit Vorbelegung wird nichts gemessen', () => {
  for (const [rechner, aenderung] of [['einfassung', { preis: '–' }], ['einfassung', { vorbelegt: true }], ['rollware', { preis: '–' }], ['rollware', { laenge: '' }]]) {
    const s = messSeite(rechner);
    Object.assign(s.zustand, aenderung);
    s.tippen();
    assert.deepEqual(s.namen(), [], JSON.stringify(aenderung));
  }
});

// T10#2: jedes tp_-Ereignis aus dem Funnel-Snippet wird abonniert und erreicht GA4.
// tp-lead-events.liquid und die Suche (Freitext, Freigabe offen) gehoeren nicht dazu.
test('Pixel abonniert jedes publish(tp_...) aus tp-funnel-events.liquid', () => {
  const snippet = readFileSync(new URL('../../snippets/tp-funnel-events.liquid', import.meta.url), 'utf8');
  const namen = [...new Set([...snippet.matchAll(/publish\('(tp_[a-z_]+)'/g)].map((m) => m[1]))];
  assert.ok(namen.includes('tp_rabattcode_eingegeben') && namen.includes('tp_bodenwissen_rechner'));
  const handler = {};
  const el = { parentNode: { insertBefore() {} } };
  const ctx = {
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [el] },
    init: { customerPrivacy: {}, context: { document: { location: { href: 'https://x/' } } } },
    analytics: { subscribe: (name, fn) => { handler[name] = fn; } },
  };
  ctx.window = ctx;
  vm.runInNewContext(quelle, ctx);
  const fehlend = namen.filter((n) => typeof handler[n] !== 'function');
  assert.deepEqual(fehlend, []);
  handler.tp_rabattcode_eingegeben({ customData: { erfolg: false }, context: { document: { location: { href: 'https://x/cart' } } } });
  const ev = Array.from(ctx.dataLayer, (a) => Array.from(a)).find((a) => a[0] === 'event' && a[1] === 'tp_rabattcode_eingegeben');
  assert.equal(ev[2].erfolg, false);
  // Freitext der Suche geht ohne Freigabe nicht an GA4.
  assert.equal(handler.tp_bodenwissen_suche, undefined);
  assert.equal(handler.tp_bodenwissen_suche_leer, undefined);
});

test('Pixel reicht Mass- und Preis-Ereignis an GA4 weiter', () => {
  for (const name of ['tp_mass_gueltig', 'tp_endpreis_sichtbar']) assert.match(quelle, new RegExp(`'${name}'`));
});

test('Kauf vor Ablauf der Wartezeit erfasst den sichtbaren Preis vor dem Drawer nur einmal', () => {
  const s = messSeite('rollware');
  s.schnellKaufen();
  assert.deepEqual(s.namen(), ['tp_mass_gueltig', 'tp_endpreis_sichtbar']);
  s.ruhe();
  assert.equal(s.namen().length, 2);
});

// Issue 3009: interne Sitzung kommt ueber tp_intern_sitzung und landet auf den Bestellereignissen.
test('interne Sitzung: tp_bestellung_typ und sample_order tragen intern, sonst nicht', () => {
  const lauf2 = (intern) => {
    const handler = {};
    const el = { parentNode: { insertBefore() {} } };
    const ctx = {
      document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [el] },
      init: { customerPrivacy: {}, context: { document: { location: { href: 'https://x/' } } } },
      analytics: { subscribe: (n, fn) => { handler[n] = fn; } },
    };
    ctx.window = ctx;
    vm.runInNewContext(quelle, ctx);
    if (intern) handler.tp_intern_sitzung({ customData: { wert: '1' } });
    handler.checkout_completed({ data: { checkout: bestellung([zeile('Musterservice', 'M-X')], 0) }, context: { document: { location: { href: 'https://x/t' } } } });
    return Array.from(ctx.dataLayer, (a) => Array.from(a)).filter((a) => a[0] === 'event' && (a[1] === 'tp_bestellung_typ' || a[1] === 'sample_order'));
  };
  assert.ok(lauf2(true).length === 2 && lauf2(true).every((a) => a[2].intern === '1'));
  assert.ok(lauf2(false).every((a) => a[2].intern === undefined));
});

// Issue 2996/3009: ein Klick auf einen Massteppich legt mehrere Zeilen an, gezaehlt wird nur die Hauptposition.
test('tp_haupt_in_warenkorb: nur Hauptposition, ohne Service und Muster, mit intern', () => {
  const handler = {};
  const el = { parentNode: { insertBefore() {} } };
  const ctx = {
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [el] },
    init: { customerPrivacy: {}, context: { document: { location: { href: 'https://x/' } } } },
    analytics: { subscribe: (n, fn) => { handler[n] = fn; } },
  };
  ctx.window = ctx;
  vm.runInNewContext(quelle, ctx);
  const legen = (type, title, sku, quantity = 1) => handler.product_added_to_cart({
    data: { cartLine: { quantity, merchandise: { sku, product: { id: '1', title, type } } } },
    context: { document: { location: { href: 'https://x/p' } } },
  });
  legen('Teppich nach Maß', 'Testteppich', 'T-1', 540);
  for (const t of ['Kettelservice', 'Formzuschlag', 'Fertigungspauschale Wunschmaß', 'Einfassung der Schnittkanten (Läufer)']) legen('Service', t, null, 460);
  legen('Musterservice', 'Muster', 'M-X');
  handler.product_added_to_cart({ data: { cartLine: null }, context: { document: { location: { href: 'https://x/p' } } } });
  handler.tp_intern_sitzung({ customData: { wert: '1' } });
  legen('Teppichboden', 'Testboden', 'B-1');
  const ev = Array.from(ctx.dataLayer, (a) => Array.from(a)).filter((a) => a[1] === 'tp_haupt_in_warenkorb').map((a) => a[2]);
  assert.deepEqual(ev.map((e) => [e.item_id, e.intern, 'quantity' in e]), [['T-1', undefined, false], ['B-1', '1', false]]);
});

// Befund 23.12.: tp_sample_form_submit (Musteranfrage per Formular, snippets/tp-lead-events.liquid) fehlte in
// themeEvents und kam deshalb nie in GA4 an. Jedes Ereignis, das das Theme veroeffentlicht, steht jetzt in der
// Liste oder ausdruecklich unten als nicht weitergeleitet.
test('jedes vom Theme veroeffentlichte tp_-Ereignis wird weitergereicht oder ist bewusst ausgenommen', async () => {
  const { readdirSync } = await import('node:fs');
  const liste = JSON.parse('[' + /const themeEvents = \[([\s\S]*?)\];/.exec(quelle)[1].replace(/'/g, '"') + ']');
  const ausgenommen = {
    tp_bodenwissen_suche: 'Freitext der Suche, erst nach Freigabe',
    tp_bodenwissen_suche_leer: 'Freitext der Suche, erst nach Freigabe',
    tp_lead_contact_click: 'nicht weitergeleitet, offen laut Bericht 23.12.',
    tp_beratung_checkout_gesperrt: 'nicht weitergeleitet, offen laut Bericht 23.12.',
  };
  const veroeffentlicht = new Set();
  for (const ordner of ['snippets', 'blocks', 'sections', 'assets']) {
    const pfad = new URL(`../../${ordner}/`, import.meta.url);
    for (const datei of readdirSync(pfad)) {
      if (!/\.(liquid|js)$/.test(datei)) continue;
      for (const m of readFileSync(new URL(datei, pfad), 'utf8').matchAll(/publish\(\s*['"](tp_[a-z0-9_]+)['"]/g)) veroeffentlicht.add(m[1]);
    }
  }
  assert.ok(veroeffentlicht.has('tp_sample_form_submit'));
  const fehlt = [...veroeffentlicht].filter((n) => !liste.includes(n) && !(n in ausgenommen));
  assert.deepEqual(fehlt, [], `Pixel reicht nicht weiter: ${fehlt.join(', ')}`);
  assert.ok(liste.includes('tp_sample_form_submit'));
});

test('tp_sample_form_submit geht mit Formular-ID an GA4', () => {
  const handler = {};
  const ctx = {
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] },
    init: { customerPrivacy: {}, context: { document: { location: { href: 'https://x/' } } } },
    analytics: { subscribe: (name, fn) => { handler[name] = fn; } },
    browser: { localStorage: { getItem: () => null } },
  };
  ctx.window = ctx;
  vm.runInNewContext(quelle, ctx);
  handler.tp_sample_form_submit({ customData: { form: 'ContactForm-muster' }, context: { document: { location: { href: 'https://x/products/p' } } } });
  const ev = Array.from(ctx.dataLayer, (a) => Array.from(a)).filter((a) => a[0] === 'event' && a[1] === 'tp_sample_form_submit');
  assert.equal(ev.length, 1);
  assert.equal(ev[0][2].form, 'ContactForm-muster');
});
