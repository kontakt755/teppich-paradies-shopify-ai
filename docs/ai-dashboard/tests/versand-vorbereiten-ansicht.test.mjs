// Reiter "Versand" (ansichten/einkauf/versand-vorbereiten.mjs): reine HTML-Bausteine ohne DOM. Nur erfundene Daten.
import './_testumgebung.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAIL_AUFHEBEN } from '../../../operations/lib/gel-portal.mjs';
import { versandKarteHtml, versandVorbereitenHtml, versandVorbereiten, verwerfeVersandVorbereiten } from '../ansichten/einkauf/versand-vorbereiten.mjs';

const block = (extra = {}) => ({
  felder: [{ label: 'Empfänger', wert: 'Erika Beispielkunde' }, { label: 'Telefon (für Avis und Zusteller)', wert: '' }, { label: 'Referenz', wert: '#1271' }],
  text: 'Empfänger: Erika Beispielkunde\nTelefon (für Avis und Zusteller): FEHLT\nReferenz: #1271', fehlt: ['Telefon (für Avis und Zusteller)'], hinweise: ['Maße oder Gewicht fehlen oder sind abgeleitet: Rolle messen und wiegen, bevor das Etikett gekauft wird.'], ...extra,
});
const kandidat = (extra = {}) => ({
  nr: 'V3', orderId: 'gid://shopify/Order/1', bestellung: '#1271', bereit: true, bald: false, vollstaendig: true, seit: '2026-12-03T09:00:00Z', kurz: '1 Rolle 4 m', wartetAufWare: [], lineItemIds: ['gid://shopify/LineItem/11'],
  packstuecke: [{ art: 'Rolle', laengeCm: 402, breiteCm: null, hoeheCm: null, gewichtKg: null, fehlt: ['Breite', 'Höhe', 'Gewicht'] }],
  weg: { weg: 'GEL', grund: 'Länge 402 cm ist über dem GLS-Höchstmaß von 200 cm – GEL.', geschaetzt: true, kosten: null }, entwurf: false, vorbereitet: false, portal: 'https://portal.beispiel.test/gel',
  unterlagen: { kopierBlock: block(), spedition: { betreff: 'Speditionsauftrag #1271', text: 'Guten Tag,\nAbholung: Teppich Paradies', fehlt: ['Maße/Gewicht'] }, auftragsmailDa: true }, ...extra,
});

test('Karte: Nummer, Bestellung, Wegvorschlag mit Begruendung, "bitte messen", Auftragstext, Portal und Buchen mit Sendungsnummer', () => {
  const h = versandKarteHtml(kandidat(), { entwuerfeLink: 'https://mail.google.com/mail/#drafts' });
  assert.match(h, /V3<\/span> #1271/);
  assert.match(h, /Vorschlag: GEL/);
  assert.match(h, /aus abgeleiteten Maßen/);
  assert.match(h, /bitte messen: Breite, Höhe, Gewicht/);
  assert.match(h, /Auftragstext für GEL/);
  assert.match(h, /data-vv-entwurf="gid:\/\/shopify\/Order\/1"/);
  assert.match(h, /href="https:\/\/portal\.beispiel\.test\/gel"[^>]*rel="noopener noreferrer"/);
  assert.match(h, /name="nummer"[^>]*required/);
  assert.match(h, /Als versendet buchen/);
  assert.match(h, /Versandmail von Shopify/);
  assert.match(h, /V3 GEL Nummer/);
  // Fehlendes Feld ist rot markiert und nicht kopierbar.
  assert.match(h, /<td class="vv-fehlt">fehlt<\/td>/);
  assert.match(h, /data-vv-feld=""[^>]*disabled/);
});

test('Karte: Entwurf liegt schon bereit -> "Entwurf öffnen" statt "anlegen"; ohne Auftragsmail nur Text; nur Teil da -> Hinweis', () => {
  const da = versandKarteHtml(kandidat({ entwurf: true }), { entwuerfeLink: 'https://mail.google.com/mail/#drafts' });
  assert.match(da, /Entwurf öffnen/);
  assert.doesNotMatch(da, /data-vv-entwurf="/);
  const ohne = versandKarteHtml(kandidat({ unterlagen: { ...kandidat().unterlagen, auftragsmailDa: false } }));
  assert.match(ohne, /Adresse der Spedition noch nicht hinterlegt/);
  assert.doesNotMatch(ohne, /data-vv-entwurf="/);
  const teil = versandKarteHtml(kandidat({ vollstaendig: false, wartetAufWare: ['Zweiter Boden'] }));
  assert.match(teil, /Nur ein Teil ist da/);
  assert.match(teil, /Zweiter Boden/);
});

test('Karte: Auftrag gesperrt -> Hinweis statt Auftragstext und Entwurf, Portal und Buchen bleiben', () => {
  const h = versandKarteHtml(kandidat({ gel: { sperre: true, text: 'Unklar, bitte <im Portal> nachsehen.', entwurf: false }, unterlagen: { ...kandidat().unterlagen, spedition: null } }), { entwuerfeLink: 'https://mail.example.invalid/' });
  assert.match(h, /<p class="notice warn small">Unklar, bitte &lt;im Portal&gt; nachsehen\.<\/p>/);
  assert.doesNotMatch(h, /Auftragstext|data-vv-entwurf/);
  assert.match(h, /GEL-Portal öffnen/);
  assert.match(h, /Als versendet buchen/);
  assert.doesNotMatch(versandKarteHtml(kandidat()), /Unklar/);
  const mitEntwurf = versandKarteHtml(kandidat({ gel: { sperre: true, text: 'Erst klären.', entwurf: true }, unterlagen: { ...kandidat().unterlagen, spedition: null } }), { entwuerfeLink: 'https://mail.example.invalid/' });
  assert.match(mitEntwurf, /Erst klären\. <a href="https:\/\/mail\.example\.invalid\/"[^>]*>Entwürfe öffnen<\/a>/);
});

test('Karte: Mail-Sperre hat den Aufheben-Knopf (nicht lesend), Vermerk danach; Portalfelder und Auftragstext sind verschieden markiert', () => {
  const gesperrt = kandidat({ gel: { sperre: true, text: 'Erst klären.', mail: { art: 'kopiert', am: '2026-12-04T10:00:00Z' } }, unterlagen: { ...kandidat().unterlagen, spedition: null } });
  assert.match(versandKarteHtml(gesperrt), new RegExp(`data-vv-mail-aufheben="gid://shopify/Order/1" data-vv-am="2026-12-04T10:00:00Z" data-vv-art="kopiert">${MAIL_AUFHEBEN}</button>`));
  assert.doesNotMatch(versandKarteHtml(gesperrt, { lesend: true }), /data-vv-mail-aufheben/);
  const danach = versandKarteHtml(kandidat({ gel: { sperre: true, text: 'Läuft.', vermerk: 'Von <Chef> bestätigt.' } }));
  assert.match(danach, /Von &lt;Chef&gt; bestätigt\./);
  assert.doesNotMatch(danach, /data-vv-mail-aufheben/);
  assert.match(versandKarteHtml(kandidat()), /data-vv-art="felder">Alles kopieren/);
  assert.match(versandKarteHtml(kandidat()), /data-vv-weg="GEL">Text kopieren/);
});

test('Karte GLS: Kopierblock mit Feldern, offen; Packstation-Hinweis; ohne Vorschlag "Noch kein Vorschlag"', () => {
  const gls = versandKarteHtml(kandidat({ weg: { weg: 'GLS', grund: 'Länge 190 cm passt.', geschaetzt: false, kosten: null }, unterlagen: { kopierBlock: block(), spedition: null, auftragsmailDa: false } }));
  assert.match(gls, /<details class="vv-block" open><summary>Felder für das GLS-Portal/);
  assert.match(gls, /Alles kopieren/);
  assert.doesNotMatch(gls, /Auftragstext/);
  const keiner = versandKarteHtml(kandidat({ weg: { weg: null, grund: 'Maße fehlen – Rolle bitte messen, dann kommt der Vorschlag.', geschaetzt: true, kosten: null }, portal: null }));
  assert.match(keiner, /Noch kein Vorschlag/);
});

test('Lesende Rolle: keine Knoepfe zum Buchen, Kopieren oder Entwurf; nicht fertige Ware nur als Zeile', () => {
  const h = versandKarteHtml(kandidat(), { lesend: true });
  assert.doesNotMatch(h, /<form|data-vv-buchen|data-vv-entwurf=|data-vv-kopieren/);
  const bald = versandKarteHtml(kandidat({ bereit: false, bald: true, packstuecke: [], unterlagen: null, wartetAufWare: ['Rolle aus dem Lager'] }));
  assert.match(bald, /Noch nicht fertig: Rolle aus dem Lager/);
  assert.doesNotMatch(bald, /<form/);
});

test('Alle Werte werden maskiert (kein HTML aus Kundendaten)', () => {
  const boese = '<img src=x onerror=alert(1)>';
  const h = versandKarteHtml(kandidat({ bestellung: boese, unterlagen: { kopierBlock: block({ felder: [{ label: 'Empfänger', wert: boese }], text: boese }), spedition: { betreff: boese, text: boese, fehlt: [boese] }, auftragsmailDa: true }, weg: { weg: 'GEL', grund: boese, geschaetzt: false, kosten: null } }));
  assert.doesNotMatch(h, /<img/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('Reiter: Ladezustand, nicht verfuegbar, leer, bereit und bald fertig getrennt; Zahl im Untertitel', () => {
  assert.match(versandVorbereitenHtml(null), /wird geladen/);
  assert.match(versandVorbereitenHtml({ verfuegbar: false, hinweis: 'Bestelldaten fehlen.', kandidaten: [] }), /Bestelldaten fehlen/);
  assert.match(versandVorbereitenHtml({ verfuegbar: true, tarifVorhanden: true, kandidaten: [] }), /nichts versandbereit/);
  const h = versandVorbereitenHtml({ verfuegbar: true, tarifVorhanden: false, entwuerfeLink: 'https://mail.google.com/mail/#drafts', kandidaten: [kandidat(), kandidat({ nr: 'V4', orderId: 'gid://shopify/Order/2', bestellung: '#1272', bereit: false, bald: true, packstuecke: [], unterlagen: null })] });
  assert.match(h, /1 Bestellung ist versandbereit/);
  assert.match(h, /Versandtarife fehlen/);
  assert.match(h, /<details class="vv-bald"><summary>1 Bestellung wird bald fertig/);
  assert.match(h, /Gekauft oder gesendet wird hier nie etwas/);
});

test('Zwischenspeicher: wird beim Aktualisieren und nach Statusaenderungen verworfen, nicht nur beim Abmelden', () => {
  versandVorbereiten.daten = { verfuegbar: true, kandidaten: [] };
  versandVorbereiten.laedt = true;
  verwerfeVersandVorbereiten();
  assert.equal(versandVorbereiten.daten, null);
  assert.equal(versandVorbereiten.laedt, false);
  // "Jetzt aktualisieren" leert ihn ueber verwirfDatenspeicher, Statuswechsel anderer Reiter ueber ladeStandNeu (Ereignis).
  const aktualisierung = fs.readFileSync(new URL('../bausteine/aktualisierung.mjs', import.meta.url), 'utf8');
  assert.match(aktualisierung, /export function verwirfDatenspeicher\(\) \{[\s\S]*?verwerfeVersandVorbereiten\(\);/);
  const fluss = fs.readFileSync(new URL('../ansichten/einkauf/auftragsfluss.mjs', import.meta.url), 'utf8');
  assert.match(fluss, /dispatchEvent\(new Event\('tp-auftragsstand-geaendert'\)\)/);
  const ansicht = fs.readFileSync(new URL('../ansichten/einkauf/versand-vorbereiten.mjs', import.meta.url), 'utf8');
  assert.match(ansicht, /addEventListener\('tp-auftragsstand-geaendert', verwerfeVersandVorbereiten\)/);
});

test('Karte easyConnect: kein Kopierblock, "Label erstellt" ist nicht verschickt, Knopf erst mit Paketnummer aus Shopify', () => {
  const gls = extra => kandidat({ weg: { weg: 'GLS', grund: 'Länge 152 cm passt in ein GLS-Paket.', geschaetzt: true, kosten: null }, portal: 'https://easyconnect.gls-pakete.de/report/dayclosing', unterlagen: { kopierBlock: null, spedition: null, auftragsmailDa: false }, ...extra });
  const offen = versandKarteHtml(gls({ easyConnect: { stand: 'offen', nummern: [] } }));
  assert.match(offen, /Kommt über easyConnect: Label noch nicht erstellt/);
  assert.match(offen, /easyConnect öffnen/);
  assert.match(versandKarteHtml(gls({ easyConnect: { stand: 'offen', nummern: [] }, gel: { sperre: true, text: 'Schon im Portal.', entwurf: false } })), /<p class="notice warn small">Schon im Portal\.<\/p>/);
  assert.doesNotMatch(offen, /Felder für das GLS-Portal/);
  assert.doesNotMatch(offen, /type="hidden" name="nummer"/);
  assert.match(offen, /Nummer kommt nicht an\? Von Hand eintragen/);
  const label = versandKarteHtml(gls({ easyConnect: { stand: 'label', nummern: ['50012345678'] } }));
  assert.match(label, /Label erstellt – noch nicht verschickt/);
  assert.match(label, /GLS-Paketnummer …5678/);
  assert.match(label, /type="hidden" name="nummer" value="50012345678"/);
  assert.match(label, /Paket ist übergeben – als verschickt eintragen/);
  assert.match(label, /nichts doppelt gebucht/);
  assert.doesNotMatch(label, /Von Hand eintragen/);
  assert.match(versandKarteHtml(gls({ easyConnect: { stand: 'unterwegs', nummern: ['50012345678'] } })), /GLS hat das Paket/);
  // Nur lesend: Stand ja, Knoepfe nein.
  const lesend = versandKarteHtml(gls({ easyConnect: { stand: 'label', nummern: ['50012345678'] } }), { lesend: true });
  assert.match(lesend, /Label erstellt/);
  assert.doesNotMatch(lesend, /<form/);
});
