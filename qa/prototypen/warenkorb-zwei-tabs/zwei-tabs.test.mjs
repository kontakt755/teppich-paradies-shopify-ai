// Issue 3566: Ein Tab aendert den Warenkorb, ein zweiter zeigt noch den alten Stand.
// "heute" belegt das Verhalten der aktuellen Quelle, "Vorschlag" das mit vorschlag.patch.
// Liegt bewusst ausserhalb von qa/tests/: Der Patch passt nur auf den jetzigen Quellstand.
// Start: node --test qa/prototypen/warenkorb-zwei-tabs/zwei-tabs.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Shop, heute, tabOeffnen, vorschlag, warten } from './attrappe.mjs';

const HEUTE = heute();
const VORSCHLAG = vorschlag();
const KLEIN = vorschlag('vorschlag-klein.patch');
const SENDEN = 600; // 300 ms Wartezeit der Mengenfelder plus Luft, auch bei ausgelastetem Rechner
const RUHE = 80;

const zweiTabs = (quelle, { a, b, korb, vorher } = {}) => {
  const shop = new Shop();
  if (korb) shop.korb = korb;
  vorher?.(shop);
  return { shop, A: tabOeffnen(shop, quelle, a), B: tabOeffnen(shop, quelle, b) };
};
/** Haelt Anfragen eines Tabs an; Rueckgabe gibt sie frei. */
const halten = (tab, phase, teil) => {
  let frei;
  const p = new Promise((r) => { frei = r; });
  tab.netz = async (ph, url) => { if (ph === phase && url.includes(teil)) await p; };
  return () => { tab.netz = async () => {}; frei(); };
};
// Alle Faelle zugleich: Jeder hat seinen eigenen Shop und wartet fast nur.
const alle = [];
const fall = (name, ablauf) => alle.push([name, ablauf]);

// --- Befunde an der aktuellen Quelle (ohne den schon belegten Grundfall) ---------------------

fall('heute: nebeneinander, A setzt 2 auf 8, B tippt "Zur Kasse": die 8 wird still auf 2 zurueckgesetzt', async () => {
  const { shop, A, B } = zweiTabs(HEUTE);
  A.menge('a:1', 6);
  await warten(SENDEN);
  assert.equal(shop.stand(), 'a=8 b=1');
  assert.equal(B.zeigt(), 'a=2 b=1');
  B.zurKasse();
  assert.deepEqual(shop.kasse, ['Kasse: a=2 b=1']);
});

fall('heute: nebeneinander, "+" in B rechnet auf der alten Menge und macht aus 8 eine 3', async () => {
  const { shop, A, B } = zweiTabs(HEUTE);
  A.menge('a:1', 6);
  await warten(SENDEN);
  B.menge('a:1', 1);
  await warten(SENDEN);
  assert.equal(shop.stand(), 'a=3 b=1');
});

fall('heute: versteckter Tab wird sichtbar: kein Abruf, er zeigt die entfernte Zeile weiter, die Kasse stimmt', async () => {
  const { shop, A, B } = zweiTabs(HEUTE, { b: { sichtbar: false } });
  A.entfernen('a:1');
  await warten(RUHE);
  B.sichtbar(true);
  await warten(RUHE);
  assert.equal(B.abrufe, 0);
  assert.equal(B.zeigt(), 'a=2 b=1');
  B.zurKasse();
  assert.deepEqual(shop.kasse, ['Kasse: b=1']);
});

fall('heute: A entfernt eine Zeile und aendert eine andere: 422', async () => {
  const { shop, A, B } = zweiTabs(HEUTE);
  A.entfernen('a:1');
  await warten(RUHE);
  A.menge('b:2', 1);
  await warten(SENDEN + RUHE);
  B.zurKasse();
  assert.deepEqual(shop.kasse, ['422: b=2']);
});

fall('heute: A leert den Warenkorb, B bietet "Zur Kasse" weiter an: 422', async () => {
  const { shop, A, B } = zweiTabs(HEUTE, { korb: [{ key: 'a:1', menge: 2 }] });
  A.entfernen('a:1');
  await warten(RUHE);
  assert.equal(B.zurKasse(), true);
  assert.deepEqual(shop.kasse, ['422: ']);
});

fall('heute: Zurueck-Speicher, nur eine Zeile fehlt: der erste Tipp verfaellt', async () => {
  const { shop, A, B } = zweiTabs(HEUTE);
  B.verlassen();
  A.entfernen('a:1');
  await warten(RUHE);
  B.zurueck();
  B.zurKasse();
  await warten(RUHE);
  assert.equal(B.zeigt(), 'b=1');
  assert.deepEqual(shop.kasse, []);
});

// --- Vorschlag -------------------------------------------------------------------------------

const faelle = {
  'versteckt: B merkt es sich, holt erst beim Zurueckkommen, dann reicht ein Tipp': async (q) => {
    const { shop, A, B } = zweiTabs(q, { b: { sichtbar: false } });
    A.entfernen('a:1');
    await warten(RUHE);
    assert.equal(B.abrufe, 0, 'versteckt kein Abruf');
    B.sichtbar(true);
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
    assert.equal(B.abrufe, 1);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: b=1']);
  },
  'versteckt, storage kam nie an (schlafender Tab): beim Zurueckkommen trotzdem frisch': async (q) => {
    const { A, B } = zweiTabs(q, { b: { sichtbar: false } });
    B.eingefroren = true;
    A.entfernen('a:1');
    await warten(RUHE);
    B.eingefroren = false;
    B.sichtbar(true);
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
  },
  'versteckt: sofort nach dem Wechsel getippt, Abruf langsam: ein Tipp, eine Kasse': async (q) => {
    const { shop, A, B } = zweiTabs(q, { b: { sichtbar: false } });
    A.entfernen('a:1');
    await warten(RUHE);
    const frei = halten(B, 'zurueck', 'section_id');
    B.sichtbar(true);
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
    assert.equal(B.laedt(), true, 'Rueckmeldung am Knopf');
    B.zurKasse(); // ungeduldig noch einmal
    frei();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, ['Kasse: b=1']);
  },
  'nebeneinander: entfernte Zeile verschwindet in B von selbst': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.entfernen('a:1');
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
    assert.equal(B.istGesperrt(), false);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: b=1']);
  },
  'nebeneinander: neue Menge 8 erscheint in B und bleibt 8': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.menge('a:1', 6);
    await warten(SENDEN);
    assert.equal(B.zeigt(), 'a=8 b=1');
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=8 b=1']);
  },
  'nebeneinander: "+" in B rechnet danach auf der neuen Menge': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.menge('a:1', 6);
    await warten(SENDEN);
    B.menge('a:1', 1);
    await warten(SENDEN);
    assert.equal(shop.stand(), 'a=9 b=1');
    assert.equal(A.zeigt(), 'a=9 b=1', 'auch zurueck in A');
  },
  'nebeneinander: "+" in B wartet noch, da kommt die fremde Aenderung: die alte Rechnung verfaellt': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.menge('a:1', 6);
    await warten(150);
    B.menge('a:1', 1);
    await warten(SENDEN + 150);
    assert.deepEqual(B.gesendet, []);
    assert.equal(shop.stand(), 'a=8 b=1');
    assert.equal(B.zeigt(), 'a=8 b=1');
  },
  'andere Menge, waehrend der Tipp wartet: erst zeigen, dann reicht der naechste Tipp': async (q) => {
    const { shop, A, B } = zweiTabs(q, { b: { sichtbar: false } });
    A.menge('a:1', 6);
    await warten(SENDEN);
    B.sichtbar(true);
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
    assert.equal(B.zeigt(), 'a=8 b=1');
    assert.equal(B.laedt(), false);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=8 b=1']);
  },
  'leer: B zeigt den leeren Warenkorb, ein wartender Tipp startet keine Kasse': async (q) => {
    const { shop, A, B } = zweiTabs(q, { korb: [{ key: 'a:1', menge: 2 }], b: { sichtbar: false } });
    A.entfernen('a:1');
    await warten(RUHE);
    B.sichtbar(true);
    B.zurKasse();
    await warten(RUHE);
    assert.equal(B.zeigt(), '');
    assert.equal(B.zurKasse(), false, 'kein Knopf mehr');
    assert.deepEqual(shop.kasse, []);
  },
  'leer: auf einer Produktseite eingelegt, der leere Warenkorb in B zeigt es': async (q) => {
    const { shop, A, B } = zweiTabs(q, { korb: [] });
    A.einlegen('n:9', 7);
    await warten(RUHE);
    assert.equal(B.zeigt(), 'n=7');
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: n=7']);
  },
  'Zurueck-Speicher: nur eine Zeile fehlt, der erste Tipp genuegt': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    B.verlassen();
    A.entfernen('a:1');
    await warten(RUHE);
    B.zurueck();
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, ['Kasse: b=1']);
  },
  'Zurueck-Speicher: andere Menge wird wie bisher erst gezeigt': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    B.verlassen();
    A.menge('a:1', 6);
    await warten(SENDEN);
    B.zurueck();
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
    assert.equal(B.zeigt(), 'a=8 b=1');
  },
  'ohne Verbindung: B bleibt gesperrt, schickt nichts Altes und holt, sobald das Netz da ist': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    B.offline = true;
    A.menge('a:1', 6);
    await warten(SENDEN);
    assert.equal(B.istGesperrt(), true);
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
    assert.deepEqual(B.wege, ['/cart'], 'wie bisher: der Tipp laedt den Warenkorb');
    B.wiederOnline();
    await warten(RUHE);
    assert.equal(B.istGesperrt(), false);
    assert.equal(B.zeigt(), 'a=8 b=1');
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=8 b=1']);
  },
  'Shop antwortet B mit 500: gesperrt, der Tipp laedt den Warenkorb, kein Dauerabruf': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    B.abrufStatus = 500;
    A.entfernen('a:1');
    await warten(RUHE);
    const abrufe = B.abrufe;
    B.zurKasse();
    await warten(RUHE);
    assert.equal(B.abrufe, abrufe);
    assert.deepEqual(B.wege, ['/cart']);
    assert.deepEqual(shop.kasse, []);
  },
  'verzoegert: Shop hat entfernt, die Antwort an A haengt: B ist trotzdem schon frisch': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    const frei = halten(A, 'zurueck', '/cart/change');
    A.entfernen('a:1');
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: b=1']);
    frei();
    await warten(RUHE);
  },
  'verzoegert: die Anfrage von A haengt vor dem Shop: B holt nach der Antwort noch einmal': async (q) => {
    const { A, B } = zweiTabs(q);
    const frei = halten(A, 'hin', '/cart/change');
    A.entfernen('a:1');
    await warten(RUHE);
    assert.equal(B.zeigt(), 'a=2 b=1');
    frei();
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
  },
  'verzoegert: alter Abruf in B kommt nach der naechsten Aenderung an: er zaehlt nicht': async (q) => {
    const { A, B } = zweiTabs(q);
    const frei = halten(B, 'zurueck', 'section_id');
    A.entfernen('a:1');
    await warten(RUHE);
    B.netz = async () => {};
    A.menge('b:2', 4);
    await warten(SENDEN);
    frei();
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=5');
    assert.equal(B.istGesperrt(), false);
  },
  'Speicher gesperrt (B erfaehrt nichts): Kasse ohne 422, neue Menge bleibt': async (q) => {
    const { shop, A, B } = zweiTabs(q, { vorher: (s) => { s.speicherGesperrt = true; } });
    A.menge('a:1', 6);
    A.entfernen('b:2');
    await warten(SENDEN);
    assert.equal(B.zeigt(), 'a=2 b=1');
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=8']);
  },
  'Zeile ohne ihren Teppich (Sperre vom Shop): der wartende Tipp geht nicht weiter': async (q) => {
    const { shop, A, B } = zweiTabs(q, { b: { sichtbar: false } });
    A.entfernen('a:1');
    await warten(RUHE);
    shop.gesperrt = true;
    B.sichtbar(true);
    B.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
  },
  'waehrend B laedt, aendert A: B holt den Stand nach': async (q) => {
    const shop = new Shop();
    const alt = shop.html();
    const A = tabOeffnen(shop, q);
    A.entfernen('a:1');
    await warten(RUHE);
    const B = tabOeffnen(shop, q, { geladenVor: 5000, inhalt: alt });
    await warten(RUHE);
    assert.equal(B.zeigt(), 'b=1');
  },
  'Warenkorb-Fenster zu: kein Abruf, erst beim Oeffnen': async (q) => {
    const { A, B } = zweiTabs(q, { b: { fenster: true } });
    A.entfernen('a:1');
    await warten(RUHE);
    assert.equal(B.abrufe, 0);
    B.fensterOeffnen();
    await warten(RUHE);
    assert.equal(B.abrufe, 1);
    assert.equal(B.zeigt(), 'b=1');
  },
  'nur ein Tab: Menge gespeichert, Antwort verloren: nichts Ungesehenes zur Kasse': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.netz = async (phase) => { if (phase === 'zurueck') throw new TypeError('Failed to fetch'); };
    A.menge('a:1', 1);
    await warten(SENDEN);
    A.netz = async () => {};
    assert.deepEqual([shop.stand(), A.zeigt(), A.abrufe], ['a=3 b=1', 'a=2 b=1', 0]);
    A.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, []);
    assert.equal(A.zeigt(), 'a=3 b=1');
    A.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=3 b=1']);
  },
  'nur ein Tab: Menge nicht gespeichert: zweiter Versuch geht, zur Kasse genuegt ein Tipp': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.offline = true;
    A.menge('a:1', 1);
    await warten(SENDEN);
    A.offline = false;
    assert.equal(A.zeigt(), 'a=2 b=1');
    A.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, ['Kasse: a=2 b=1']);
    A.offline = true;
    A.menge('a:1', 1);
    await warten(SENDEN);
    A.offline = false;
    A.menge('a:1', 1);
    await warten(SENDEN);
    assert.equal(shop.stand(), 'a=3 b=1');
  },
  'nur ein Tab: Menge und sofort "Zur Kasse", nichts verloren, kein zusaetzlicher Abruf': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.menge('a:1', 1);
    A.zurKasse();
    await warten(RUHE);
    assert.deepEqual(A.gesendet.map(({ id, quantity }) => [id, quantity]), [['a:1', 3]]);
    assert.deepEqual(shop.kasse, ['Kasse: a=3 b=1']);
    A.sichtbar(false);
    A.sichtbar(true);
    await warten(RUHE);
    assert.equal(A.abrufe, 0);
  },
};
for (const [name, ablauf] of Object.entries(faelle)) fall(`Vorschlag: ${name}`, () => ablauf(VORSCHLAG));

// --- Luecke des Vorschlags und die kleine Fassung --------------------------------------------

fall('Luecke im Vorschlag: getippt, bevor der Mengenwaehler geladen war: die Menge geht still verloren', async () => {
  const shop = new Shop();
  const A = tabOeffnen(shop, VORSCHLAG);
  A.ungemeldet('a:1', 7);
  A.zurKasse();
  assert.deepEqual(shop.kasse, ['Kasse: a=2 b=1']); // gezeigt wurde 7, heute kaeme die 7 an
});

const kleineFaelle = {
  'A setzt 2 auf 8, B tippt "Zur Kasse": die 8 bleibt': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.menge('a:1', 6);
    await warten(SENDEN);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=8 b=1']);
    assert.equal(B.abrufe, 0);
  },
  'A entfernt eine Zeile und aendert eine andere: kein 422': async (q) => {
    const { shop, A, B } = zweiTabs(q);
    A.entfernen('a:1');
    await warten(RUHE);
    A.menge('b:2', 1);
    await warten(SENDEN + RUHE);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: b=2']);
  },
  'A leert den Warenkorb: kein 422': async (q) => {
    const { shop, A, B } = zweiTabs(q, { korb: [{ key: 'a:1', menge: 2 }] });
    A.entfernen('a:1');
    await warten(RUHE);
    B.zurKasse();
    assert.deepEqual(shop.kasse, ['leer: ']);
  },
  'ein Tab: Menge geaendert und sofort "Zur Kasse"': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.menge('a:1', 1);
    A.zurKasse();
    await warten(RUHE);
    assert.deepEqual(shop.kasse, ['Kasse: a=3 b=1']);
  },
  'ein Tab: Antwort verloren: Es gilt weiter die gezeigte Menge': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.netz = async (phase) => { if (phase === 'zurueck') throw new TypeError('Failed to fetch'); };
    A.menge('a:1', 1);
    await warten(SENDEN);
    A.netz = async () => {};
    assert.deepEqual([shop.stand(), A.zeigt()], ['a=3 b=1', 'a=2 b=1']);
    A.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=2 b=1']);
  },
  'getippt, bevor der Mengenwaehler geladen war: Die Menge geht mit': async (q) => {
    const shop = new Shop();
    const A = tabOeffnen(shop, q);
    A.ungemeldet('a:1', 7);
    A.zurKasse();
    assert.deepEqual(shop.kasse, ['Kasse: a=7 b=1']);
  },
};
for (const [name, ablauf] of Object.entries(kleineFaelle)) fall(`Kleine Fassung: ${name}`, () => ablauf(KLEIN));
for (const [name, alt, neu, betroffen] of [
  ['Mengen weglassen', '!this.#mengeUngewiss) this.#ohneMengen(event.target)', 'false) this.#ohneMengen(event.target)', 'A setzt 2 auf 8'],
  ['ungewisse Menge', '&& !this.#mengeUngewiss)', ')', 'ein Tab: Antwort verloren'],
  ['abweichendes Feld', ' && feld.value === feld.defaultValue', '', 'getippt, bevor'],
]) {
  fall(`Gegenprobe kleine Fassung ohne "${name}": Fall "${betroffen}…" scheitert`, async () => {
    assert.equal(KLEIN.split(alt).length, 2, 'Baustein genau einmal in der kleinen Fassung');
    const [, ablauf] = Object.entries(kleineFaelle).find(([titel]) => titel.startsWith(betroffen));
    await assert.rejects(() => ablauf(KLEIN.replace(alt, () => neu)), assert.AssertionError);
  });
}

// Jeder Baustein muss gebraucht werden: Ohne ihn scheitert mindestens der genannte Fall.
const bausteine = [
  ['Kasse ohne Mengen', 'this.#ohneMengen(event.target);', '', 'Speicher gesperrt'],
  ['storage-Ereignis', "window.addEventListener('storage', this.#andererTab);", '', 'nebeneinander: neue Menge 8'],
  ['Marke beim Senden', 'markeSetzen(); // schon beim Senden: Die Antwort kann lange dauern', '', 'verzoegert: Shop hat entfernt'],
  ['Marke nach der Antwort', 'markeSetzen(); // auch nach einem Fehler: Die Aenderung kann gespeichert sein', '', 'verzoegert: die Anfrage von A'],
  ['Marke beim Einlegen', 'if (event.target !== this) markeSetzen();', '', 'leer: auf einer Produktseite'],
  ['Pruefung beim Zurueckkommen', 'this.#fremdPruefen() || !this.#veraltet) return;', '!this.#veraltet) return;', 'versteckt, storage kam nie an'],
  ['versteckt nur merken', "document.visibilityState === 'visible') {", 'true) {', 'versteckt: B merkt es sich'],
  ['nur Zeilen weg', '!jetzt.every((feld) => vorher.includes(feld))', "jetzt.join() !== vorher.join()", 'Zurueck-Speicher: nur eine Zeile'],
  ['andere Menge zeigen', '!jetzt.every((feld) => vorher.includes(feld))', 'false', 'andere Menge, waehrend'],
  ['alte Rechnung verwerfen', 'clearTimeout(timer); // auf der alten Menge gerechnet\n    this.#mengenTimer.clear();', ';', 'nebeneinander: "+" in B wartet'],
  ['Netz wieder da', "window.addEventListener('online', this.#wiederSichtbar);", '', 'ohne Verbindung'],
  ['Menge ungewiss', 'else this.#mengeUngewiss = true;', '', 'nur ein Tab: Menge gespeichert'],
  ['Aenderung beim Laden', '> performance.timeOrigin', '> Infinity', 'waehrend B laedt'],
];
for (const [name, alt, neu, betroffen] of bausteine) {
  fall(`Gegenprobe ohne "${name}": Fall "${betroffen}…" scheitert`, async () => {
    assert.equal(VORSCHLAG.split(alt).length, 2, 'Baustein genau einmal im Vorschlag');
    const [, ablauf] = Object.entries(faelle).find(([titel]) => titel.startsWith(betroffen));
    await assert.rejects(() => ablauf(VORSCHLAG.replace(alt, () => neu)), assert.AssertionError);
  });
}

test('Zwei Tabs an einem Warenkorb', { concurrency: true }, (t) => Promise.all(alle.map(([name, ablauf]) => t.test(name, ablauf))));
