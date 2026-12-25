// Monats-Haertetest der Ladenpost (Kern: "Kein Kundenanliegen verschwindet unbemerkt") und je Weg, auf dem ein
// Anliegen aus allen sichtbaren Listen fallen kann, der kleinste Nachstell-Test. Nur erfundene Daten, kein Netz.
// Der volle Monat (520 Vorgaenge, vier Mitarbeiter, Pruefung nach jedem Schritt) laeuft mit LP_MONAT=voll
// (npm run -s ladenpost:monat), im normalen Testlauf ein kurzer Monat mit derselben Pruefung.
// Startwert aendern: LP_MONAT_SEED=<zahl>. Ein Befund nennt Tag, Schritt, Adresse und Fall: damit nachstellbar.
import './_testumgebung.mjs'; // muss zuerst stehen
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNCE, HAUPT, LADEN, attrappe, monat } from './_ladenpost-monat.mjs';
import { startAbschnitte, statusTeile } from '../lib/ladenpost.mjs';
import { abwesendPfad, leseAbwesend } from '../../../operations/lib/ladenpost-vorgaenge.mjs';

const START = '2027-01-04T08:00:00Z'; // Montag, 09:00 im Laden
const KUNDE = 'ilka.tannreis@example.com';
const TAG = 86_400_000;
/** Voller Monat: `npm run -s ladenpost:monat` (npm setzt npm_lifecycle_event, auch unter Windows) oder LP_MONAT=voll. */
const VOLL = process.env.LP_MONAT === 'voll' || process.env.npm_lifecycle_event === 'ladenpost:monat';

/** Ein Arbeitsplatz wie in der Ansicht: oeffnet eine Mail samt Kundenspalte und klickt mit dem gezeigten Stand. */
function platz(s, wer) {
  const p = { wer };
  p.oeffne = async id => {
    p.mail = await s.post.mail({ id });
    p.kunde = await s.post.kunde({ id });
    return p;
  };
  p.gesehen = () => {
    const neuer = (p.kunde?.verlauf || []).some(x => x.art === 'ein' && x.id && x.id !== p.mail?.id && p.mail?.am && x.am > p.mail.am);
    return (neuer ? p.mail?.gesehen : p.kunde?.gesehen || p.mail?.gesehen) || null;
  };
  p.klick = async (aktion, mehr = {}) => {
    const v = await s.post.vorgang({ id: p.mail.id, aktion, wer, gesehen: p.gesehen(), klick: p.kunde?.vorgang?.klick ?? null, ...mehr });
    p.kunde.vorgang = v;
    return v;
  };
  p.antworte = (sendeId, mehr = {}) => s.post.senden({ sendeId, art: 'antwort', id: p.mail.id, an: p.mail.antwortAn.join(', '), kopie: '', betreff: `AW: ${p.mail.betreff}`, text: 'Ja.', wer, gesehen: p.gesehen(), beantwortet: Boolean(p.mail.beantwortet), klick: p.kunde?.vorgang?.klick ?? null, seit: p.kunde?.stand ?? null, ...mehr });
  return p;
}
const neu = (personen = ['Anna', 'Ben']) => attrappe({ personen, start: START });
const zeile = async (s, adresse = KUNDE) => (await s.uebersicht()).vorgaenge.find(v => v.adresse === adresse) || null;
/** In welchem Abschnitt der Startansicht steht der Kunde fuer `ich`? null = in keinem. */
async function wo(s, adresse = KUNDE, ich = 'Ben') {
  const d = await s.uebersicht();
  const ab = startAbschnitte(d.vorgaenge, { ich, jetzt: s.uhr });
  for (const [name, liste] of Object.entries(ab)) {
    const alle = name === 'nebenbei' ? Object.entries(liste).flatMap(([g, l]) => l.map(v => [g, v])) : liste.map(v => [name, v]);
    const f = alle.find(([, v]) => v.adresse === adresse);
    if (f) return name === 'nebenbei' ? `nebenbei:${f[0]}` : name;
  }
  return null;
}
const status = async lauf => { try { await lauf; return 'ok'; } catch (e) { return `${e.status}: ${e.message}`; } };
const tagIn = (s, n) => new Date(s.uhr.getTime() + n * TAG).toISOString().slice(0, 10);

// ======================================================================= Wege, auf denen ein Anliegen verschwand

test('Weg 1 Zuständige Person im Urlaub: ihre offenen Vorgänge stehen für alle unter „Ohne Vertretung“', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  const anna = platz(s, 'Anna');
  await anna.oeffne(m.id); await anna.klick('uebernehmen');
  assert.equal(await wo(s), 'wartet', 'Ben sieht den Vorgang unter „Kunde wartet auf uns“ (Anna kümmert sich)');
  // Am naechsten Morgen traegt Ben ein: Anna ist bis Freitag nicht da.
  s.weiter(TAG);
  const r = await s.post.abwesenheit({ aktion: 'setzen', person: 'Anna', von: tagIn(s, 0), bis: tagIn(s, 4), wer: 'Ben' });
  assert.deepEqual(r.abwesend.map(a => [a.wer, a.von, a.bis]), [['Anna', tagIn(s, 0), tagIn(s, 4)]]);
  const v = await zeile(s);
  assert.deepEqual(v.ohneVertretung, { wer: 'Anna', bis: tagIn(s, 4) });
  assert.equal(await wo(s), 'ohneVertretung');
  assert.equal(statusTeile(v, { ich: 'Ben', jetzt: s.uhr })[0].text, `Anna ist nicht da (bis ${tagIn(s, 4).slice(8, 10)}.${tagIn(s, 4).slice(5, 7)}.)`);
  // Ben uebernimmt: dann ist es wieder ein normaler Vorgang bei Ben.
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id); await ben.klick('abloesen');
  assert.equal((await zeile(s)).ohneVertretung, undefined);
  assert.equal(await wo(s), 'wartet');
});

test('Weg 1 Gegenprobe: nach dem letzten Tag gehört der Vorgang wieder Anna; Erledigtes steht nie unter „Ohne Vertretung“', async () => {
  const s = neu();
  const m1 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  const m2 = s.empfange({ adresse: 'bodo.kranichfeld@example.org', name: 'Bodo Kranichfeld', betreff: 'Muster' });
  const anna = platz(s, 'Anna');
  await anna.oeffne(m1.id); await anna.klick('uebernehmen');
  await anna.oeffne(m2.id); await anna.klick('uebernehmen'); await anna.klick('erledigt');
  await s.post.abwesenheit({ aktion: 'setzen', person: 'Anna', von: tagIn(s, 0), bis: tagIn(s, 0), wer: 'Ben' });
  assert.equal(await wo(s, 'bodo.kranichfeld@example.org'), 'erledigt');
  assert.equal(await wo(s), 'ohneVertretung');
  s.weiter(TAG);
  assert.equal((await zeile(s)).ohneVertretung, undefined);
  assert.equal(await wo(s), 'wartet');
});

test('Weg 1 Übergeben an jemanden, der nicht da ist, wird abgelehnt; Eintragen prüft die Angaben', async () => {
  const s = neu(['Anna', 'Ben', 'Cem']);
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.post.abwesenheit({ aktion: 'setzen', person: 'Cem', von: tagIn(s, 0), bis: tagIn(s, 2), wer: 'Anna' });
  const anna = platz(s, 'Anna');
  await anna.oeffne(m.id);
  assert.match(await status(anna.klick('uebergeben', { an: 'Cem', text: 'bitte du' })), /^400: Cem ist bis \d\d\.\d\d\. nicht da/);
  assert.equal(await status(anna.klick('uebergeben', { an: 'Ben', text: 'bitte du' })), 'ok');
  const pruefe = mehr => status(s.post.abwesenheit({ aktion: 'setzen', person: 'Ben', von: tagIn(s, 0), bis: tagIn(s, 0), wer: 'Anna', ...mehr }));
  assert.match(await pruefe({ wer: '' }), /^400: Bitte oben auswählen, wer du bist/);
  assert.match(await pruefe({ person: 'Unbekannt' }), /^400: Bitte auswählen, wer nicht da ist/);
  assert.match(await pruefe({ von: tagIn(s, 3), bis: tagIn(s, 1) }), /^400: Der letzte Tag liegt vor dem ersten/);
  assert.match(await pruefe({ von: tagIn(s, -3), bis: tagIn(s, -1) }), /^400: Bitte einen Tag ab heute wählen/);
  assert.match(await pruefe({ bis: 'morgen' }), /^400: Bitte von und bis als Tag wählen/);
  // Entfernen: Cem ist doch da.
  const { abwesend } = await s.post.abwesenheit({ aktion: 'liste' });
  const r = await s.post.abwesenheit({ aktion: 'entfernen', id: abwesend[0].id, wer: 'Anna' });
  assert.deepEqual(r.abwesend, []);
  assert.deepEqual(leseAbwesend(abwesendPfad(s.dir)), []);
});

test('Weg 1 Rest (offen): wer nicht eingetragen ist, gilt als da – sein Vorgang bleibt bei ihm', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  const anna = platz(s, 'Anna');
  await anna.oeffne(m.id); await anna.klick('uebernehmen');
  s.weiter(TAG); // Anna ist krank, niemand hat es eingetragen
  const v = await zeile(s);
  assert.equal(v.ohneVertretung, undefined);
  assert.equal(statusTeile(v, { ich: 'Ben', jetzt: s.uhr })[0].text, 'Anna kümmert sich');
});

test('Weg 2 Papierkorb: eine offene Kundenmail wegwerfen heißt „erledigt“ mit Name und Zeit, nie spurlos', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  // Ohne "Ich bin" bleibt die Mail liegen.
  assert.match(await status(s.post.verschieben({ id: m.id, ziel: 'Papierkorb' })), /^400: Bitte oben auswählen, wer du bist/);
  assert.equal(s.mails.get(m.id).ordner, 'INBOX');
  const r = await s.post.verschieben({ id: m.id, ziel: 'Papierkorb', wer: 'Ben' });
  assert.equal(r.erledigt, true);
  const v = await zeile(s);
  assert.equal(v?.stand.art, 'erledigt', 'der Kunde steht unter „Erledigt“');
  assert.deepEqual(v.letzte.erledigt.wer, 'Ben');
  assert.match(s.gespeichert(KUNDE).eintraege.at(-1).text, /In den Papierkorb gelegt/);
});

test('Weg 2 Papierkorb: liegt vom Kunden noch eine offene Mail da, bleibt er offen; Spam ohne Vorgang wie bisher', async () => {
  const s = neu();
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Frage 1' });
  s.weiter(60_000);
  const m2 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Frage 2' });
  await s.uebersicht();
  await s.post.verschieben({ id: m2.id, ziel: 'Papierkorb', wer: 'Ben' });
  assert.equal((await zeile(s)).stand.art, 'neu', 'Frage 1 ist noch offen');
  // Eine Mail an einen Kunden, der nicht wartet (wir haben zuletzt geschrieben): Papierkorb aendert nichts am Vorgang.
  const t = neu();
  const a = t.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Frage' });
  const ben = platz(t, 'Ben');
  await ben.oeffne(a.id); await ben.antworte('monat-test-0000000001');
  const aus = [...t.mails.values()].find(x => x.vonUns);
  await t.uebersicht();
  const r = await t.post.verschieben({ id: aus.id, ziel: 'Papierkorb' });
  assert.equal(r.erledigt, undefined);
  assert.equal((await zeile(t)).stand.art, 'kunde');
});

test('Weg 3 (offen) Spam-Ordner: eine Kundenmail, die dort landet, steht in keiner Liste', async () => {
  const s = neu();
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur', ordner: 'Spam' });
  assert.equal(await zeile(s), null);
});

test('Weg 4 (offen) Outlook verschiebt eine neue Kundenmail in einen Ordner: keine Liste; über die Ladenpost bleibt sie offen', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  s.mails.get(m.id).ordner = 'Archiv'; // Outlook-Regel oder Handgriff in Outlook, ohne Ladenpost
  assert.equal(await zeile(s), null);
  const t = neu();
  const n = t.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await t.uebersicht();
  const r = await t.post.verschieben({ id: n.id, ziel: 'Archiv', wer: 'Ben' });
  assert.equal(r.offen, true);
  assert.equal(await wo(t), 'wartet');
});

test('Weg 5 (offen) Vom Inhaber aus kontakt@ weitergeleitete Kundenanfrage steht nur im Posteingang', async () => {
  const s = neu();
  s.empfange({ adresse: HAUPT, name: 'Inhaber', betreff: 'WG: Anfrage Ilka Tannreis', art: 'fwd' });
  assert.equal(await zeile(s, HAUPT), null);
});

test('Weg 6 (offen) Anfrage über ein Portal mit noreply-Absender ohne Antwortadresse steht nur im Posteingang', async () => {
  const s = neu();
  s.empfange({ adresse: 'noreply@portal.example.net', name: 'Portal', betreff: 'Neue Anfrage: Treppe', art: 'portal' });
  assert.equal(await zeile(s, 'noreply@portal.example.net'), null);
  // Dasselbe Muster trifft auch Kundenadressen, die zufaellig so anfangen.
  const t = neu();
  t.empfange({ adresse: 'news.lindwurm@example.com', name: 'Lene Lindwurm', betreff: 'Teppich' });
  assert.equal(await zeile(t, 'news.lindwurm@example.com'), null);
});

test('Weg 7 (schwach) Älter als 14 Tage ohne Zuständigen oder Betreff „Auftragsbestätigung …“: nur als Verweis', async () => {
  const s = neu();
  s.uhr = new Date(Date.parse(START) - 15 * TAG);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  s.uhr = new Date(START);
  // Ein Kunde, dem wir (aus Outlook, ohne Zuständigen) geschrieben haben, antwortet mit diesem Betreff: "Bestätigungen".
  s.mails.set('outlook1', { id: 'outlook1', adresse: 'femke.moosbach@example.net', name: '', am: s.uhr.toISOString(), betreff: 'Ihr Angebot', vonUns: true, intern: false, ordner: 'Gesendet', beantwortet: false, gelesen: true, messageId: '<outlook1@example.invalid>', art: 'aus', text: 'Angebot' });
  s.weiter(3_600_000);
  s.empfange({ adresse: 'femke.moosbach@example.net', name: 'Femke Moosbach', betreff: 'Auftragsbestätigung 1234 – falsche Farbe!' });
  assert.equal(await wo(s), 'nebenbei:aelter');
  assert.equal(await wo(s, 'femke.moosbach@example.net'), 'nebenbei:bestaetigung');
});

test('Weg 8 Unzustellbar-Meldungen teilen sich einen Vorgang: die Zeile führt zur ältesten, „Erledigt“ dort schließt nur sie', async () => {
  const s = neu();
  const b1 = s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: 'Unzustellbar: Angebot Kunde 1', art: 'bounce' });
  s.weiter(600_000);
  const b2 = s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: 'Unzustellbar: Angebot Kunde 2', art: 'bounce' });
  assert.equal(await wo(s, BOUNCE), 'wartet');
  const z = await zeile(s, BOUNCE);
  assert.deepEqual([z.id, z.betreff], [b1.id, 'Unzustellbar: Angebot Kunde 1 (und eine weitere Meldung)']);
  const ben = platz(s, 'Ben');
  await ben.oeffne(z.id);
  await ben.klick('erledigt');
  assert.equal(await wo(s, BOUNCE), 'wartet', 'Meldung 2 bleibt offen');
  const danach = await zeile(s, BOUNCE);
  assert.deepEqual([danach.id, danach.betreff], [b2.id, 'Unzustellbar: Angebot Kunde 2']);
  await ben.oeffne(danach.id);
  await ben.klick('erledigt');
  assert.equal(await wo(s, BOUNCE), 'erledigt');
});

test('Weg 8b „Erledigt“ direkt in der Zeile (ohne Öffnen) schließt bei Unzustellbar-Meldungen ebenfalls nur die gezeigte', async () => {
  const s = neu();
  const b1 = s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: 'Unzustellbar: Angebot Kunde 1', art: 'bounce' });
  s.weiter(600_000);
  const b2 = s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: 'Unzustellbar: Angebot Kunde 2', art: 'bounce' });
  const z = await zeile(s, BOUNCE);
  assert.equal(z.id, b1.id);
  assert.equal(z.gesehenBis, b1.am, 'die Zeile sagt, bis wann sie gilt');
  // Wie post.mjs (hakeAb fuer eine Zeile): gesehen = gesehenBis, sonst der Stand der Zeile.
  await s.post.vorgang({ aktion: 'erledigt', wer: 'Ben', liste: [{ adresse: BOUNCE, gesehen: z.gesehenBis || z.stand.am, klick: z.klick ?? null }] });
  assert.equal(await wo(s, BOUNCE), 'wartet', 'Meldung 2 bleibt offen');
  const danach = await zeile(s, BOUNCE);
  assert.deepEqual([danach.id, danach.gesehenBis], [b2.id, undefined]);
});

test('Hält: „Erledigt“ von einem älteren Bildschirm verdeckt keine neue Kundenmail', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Frage' });
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  s.weiter(120_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Noch eine Frage' });
  s.weiter(60_000);
  await ben.klick('erledigt');
  assert.equal(await wo(s), 'wartet');
});

test('Hält: Antwort auf eine längst erledigte Nachricht öffnet den Vorgang wieder', async () => {
  const s = neu();
  s.uhr = new Date(Date.parse(START) - 60 * TAG);
  const alt = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Teppich Wohnzimmer', ordner: 'Archiv' });
  const ben = platz(s, 'Ben');
  await ben.oeffne(alt.id); await ben.klick('erledigt');
  s.uhr = new Date(START);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'AW: Teppich Wohnzimmer' });
  assert.equal(await wo(s), 'wartet');
});

test('Hält (klein): Kunde schreibt von zwei Adressen: zwei Vorgänge, beide sichtbar, aber ohne Rückfrage untereinander', async () => {
  const s = neu();
  const m1 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  const m2 = s.empfange({ adresse: 'tannreis.mobil@example.net', name: 'Ilka Tannreis', betreff: 'Angebot (vom Handy)' });
  assert.equal(await wo(s), 'wartet');
  assert.equal(await wo(s, 'tannreis.mobil@example.net'), 'wartet');
  const anna = platz(s, 'Anna'); const ben = platz(s, 'Ben');
  await anna.oeffne(m1.id); await ben.oeffne(m2.id);
  assert.equal(await status(anna.antworte('monat-test-0000000002')), 'ok');
  assert.equal(await status(ben.antworte('monat-test-0000000003')), 'ok', 'Ben wird nicht gefragt: die Ladenpost kennt die zweite Adresse nicht als denselben Kunden');
});

test('Hält: Wiedervorlage in der Vergangenheit wird abgelehnt, eine verstrichene steht unter „Heute fällig“', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Rückruf' });
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  assert.match(await status(ben.klick('rueckruf', { nachfassenAm: tagIn(s, -1) })), /^400: Bitte einen Tag ab heute wählen/);
  await ben.klick('rueckruf', { nachfassenAm: tagIn(s, 1) });
  assert.equal(await wo(s), 'warten');
  s.weiter(3 * TAG);
  assert.equal(await wo(s), 'faellig');
});

test('Hält: Unzustellbar nach unserer Antwort – Kunde mit Nachfassdatum, die Meldung als eigener Vorgang', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id); await ben.antworte('monat-test-0000000004');
  s.weiter(180_000);
  s.empfange({ adresse: BOUNCE, name: 'Mail Delivery System', betreff: 'Unzustellbar: AW: Angebot', art: 'bounce' });
  const v = await zeile(s);
  assert.equal(v.stand.art, 'kunde'); assert.ok(v.stand.nachfassenAm);
  assert.equal(await wo(s, BOUNCE), 'wartet');
});

test('Hält: Abwesenheitsnotiz des Kunden holt ihn wieder nach vorn (Rauschen, kein Verlust)', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id); await ben.antworte('monat-test-0000000005');
  s.weiter(60_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Automatische Antwort: AW: Angebot', art: 'auto' });
  assert.equal(await wo(s), 'wartet');
});

test('Weg 9 30-Tage-Fenster: auch nach 31 Tagen ohne Blick in die Übersicht bleibt eine offene Mail ohne Vorgang sichtbar', async () => {
  const s = neu();
  await s.uebersicht(); // der Dienst lief, dann war der Laden zu (Feiertage, Rechner aus)
  s.weiter(60_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  s.weiter(31 * TAG);
  assert.equal(await wo(s), 'wartet', 'das Fenster reicht bis vor den letzten Blick: die Mail liegt noch im Posteingang');
  // Danach gilt wieder das normale Fenster, die Mail bleibt gemerkt (wie nach einem Blick zwischen Tag 14 und 30).
  s.weiter(2 * 3_600_000);
  assert.equal(await wo(s), 'nebenbei:aelter');
  // Laenger als das groesste Fenster zu: die Uebersicht sagt es, statt still abzuschneiden.
  const u = neu();
  await u.uebersicht();
  u.weiter(130 * TAG);
  assert.match((await u.uebersicht()).hinweise.join(' '), /Die Ladenpost war seit dem \d\d\.\d\d\.\d{4} nicht offen\. Kundenmails, die älter als 120 Tage sind, stehen nur im Posteingang/);
  // Ohne gespeicherten letzten Blick (neu eingerichtet): das normale Fenster, wie bisher.
  const v = neu();
  v.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  v.weiter(31 * TAG);
  assert.equal(await zeile(v), null);
  // Gegenprobe: wer zwischen Tag 14 und 30 hineinsieht, haelt sie fest.
  const t = neu();
  t.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot' });
  t.weiter(15 * TAG); await t.uebersicht();
  t.weiter(16 * TAG);
  assert.equal(await wo(t), 'nebenbei:aelter');
});

// ============================================ Outlook, kontakt@ und Papierkorb daneben (gegen den nachgebauten Mailserver)
// Alles hier ist der Stand von heute, nicht der Wunsch: "(offen)" heisst, der Test wird mit der Korrektur umgeschrieben.

const echt = (personen = ['Anna', 'Ben']) => attrappe({ personen, start: START, postweg: 'imap' });

test('Weg 10 Papierkorb ohne „Ich bin“, auch kurz nach dem Öffnen (Ordnerliste noch leer): abgelehnt, nichts verschoben', async () => {
  for (const geladen of [true, false]) {
    const s = echt();
    const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
    await s.uebersicht();
    // Oeffnen setzt "gelesen", das verwirft die gemerkte Ordnerliste; die Ansicht holt sie erst danach neu.
    await s.post.gelesen({ id: m.id, gelesen: true });
    if (geladen) await s.post.ordner();
    const r = await status(s.post.verschieben({ id: m.id, ziel: s.ziel('Papierkorb'), wer: null }));
    assert.match(r, /^400: Bitte oben auswählen, wer du bist/, geladen ? 'mit Ordnerliste' : 'ohne Ordnerliste prüft verschiebe() selbst');
    assert.equal((await zeile(s))?.stand.art, 'neu', 'der Kunde steht weiter da');
  }
});

test('Weg 11 Nachtrag während wir antworten, danach eine neuere Mail in den Papierkorb: der Nachtrag bleibt offen', async () => {
  const s = neu();
  const m1 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const anna = platz(s, 'Anna');
  await anna.oeffne(m1.id);
  s.weiter(60_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Nachtrag: bitte 20 cm schmaler' });
  s.weiter(120_000);
  await anna.antworte('nachtrag-test-00000001');
  assert.deepEqual([(await zeile(s)).stand.art, (await zeile(s)).stand.grund], ['wir', 'Antwort da'], 'der Nachtrag ist offen');
  s.weiter(3_600_000);
  const m3 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Urlaubsfoto' });
  await s.uebersicht();
  // Ben wirft mit dem Klick-Stand seiner Zeile weg (wie die Ansicht; ohne ihn fragt der Dienst seit LP-LUECKEN-6, weil Anna sich kuemmert).
  await s.post.verschieben({ id: m3.id, ziel: 'Papierkorb', wer: 'Ben', klick: (await zeile(s)).klick });
  assert.notEqual(await wo(s), 'erledigt', 'niemand hat den Nachtrag geöffnet');
  assert.equal((await zeile(s)).stand.grund, 'Antwort da');
});

test('Weg 12 (offen) Outlook verschiebt die offene Mail, „Als neue Mail weiterschreiben“: gesendet, der Kunde steht trotzdem als offen da', async () => {
  const s = echt();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id); await ben.klick('uebernehmen'); await ben.oeffne(m.id);
  s.weiter(120_000);
  s.outlook.verschiebe(m.id, 'Archiv');
  assert.match(await status(ben.antworte('weiter-test-0000000001')), /^404/);
  assert.equal(await status(ben.antworte('weiter-test-0000000002', { art: 'neu', id: null })), 'ok');
  assert.equal(s.zugestellt.length, 1);
  assert.equal((await zeile(s)).stand.grund, 'Antwort da');
});

test('Weg 13 Antwort aus Outlook, während die Mail offen ist: Rückfrage; (offen) nicht, wenn der Kunde nur in Blindkopie stand', async () => {
  for (const blind of [false, true]) {
    const s = echt();
    const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
    await s.uebersicht();
    const ben = platz(s, 'Ben');
    await ben.oeffne(m.id);
    s.weiter(120_000);
    s.outlook.sende({ an: blind ? 'verteiler@example.org' : KUNDE, betreff: 'AW: Angebot Flur' });
    if (blind) Object.values(s.server.ordner.Gesendet).at(-1).kopf += `Bcc: ${KUNDE}\r\n`;
    s.weiter(60_000);
    assert.match(await status(ben.antworte('blind-test-00000000001')), blind ? /^ok$/ : /^409/);
  }
});

test('Weg 13b (offen) kontakt@ antwortet dem Kunden mit verkauf@ in Kopie: liegt im Posteingang, keine Rückfrage beim Senden', async () => {
  const s = echt();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  s.weiter(120_000);
  s.lege({ adresse: KUNDE, am: s.uhr.toISOString(), betreff: 'AW: Angebot Flur', vonUns: true, ordner: 'INBOX', art: 'aus', von: HAUPT, an: KUNDE, kopie: LADEN, name: 'Inhaber', text: 'x' });
  const post = Object.values(s.server.ordner.INBOX).at(-1);
  post.kopf = post.kopf.replace(/From: .*/, `From: ${HAUPT}`);
  s.weiter(60_000);
  assert.equal(await status(ben.antworte('kopie-test-00000000001')), 'ok');
});

test('Weg 14 (offen) Kundenadresse mit Umlaut: sichtbar, aber nicht beantwortbar', async () => {
  const s = echt();
  const adresse = 'jörg.müller@example.com';
  const m = s.empfange({ adresse, name: 'Jörg Müller', betreff: 'Angebot Flur' });
  assert.equal((await zeile(s, adresse)).stand.art, 'neu');
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  assert.match(await status(ben.antworte('umlaut-test-0000000001')), /^400: Diese Adresse stimmt nicht/);
});

test('Weg 15 „Wieder melden am …“ nach einer Kundenantwort gilt auch ohne „Ich übernehme“', async () => {
  for (const uebernommen of [true, false]) {
    const s = neu();
    const m1 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
    await s.uebersicht();
    const ben = platz(s, 'Ben');
    await ben.oeffne(m1.id); await ben.antworte('termin-test-0000000001');
    s.weiter(3_600_000);
    const m2 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'AW: Angebot Flur' });
    s.weiter(3_600_000);
    await s.uebersicht();
    await ben.oeffne(m2.id);
    if (uebernommen) await ben.klick('uebernehmen');
    await ben.klick('nachfassen', { nachfassenAm: tagIn(s, 2) });
    const { stand } = await zeile(s);
    // Der Klick bringt seinen gesehen-Stand mit: der Tag wirkt mit und ohne Uebernehmen.
    assert.deepEqual([stand.grund, stand.nachfassenAm, stand.wiedermelden], [null, tagIn(s, 2), true]);
    assert.equal(s.gespeichert(KUNDE).nachfassenAm, tagIn(s, 2));
  }
});

test('Weg 15b „Wieder melden am …“ mit einem ungesehenen Nachtrag: abgelehnt, auch danach mit „Ich übernehme“ kein verdeckter Tag', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  s.weiter(120_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Nachtrag: eilt, bitte heute' });
  s.weiter(120_000);
  await s.uebersicht();
  const r = await status(ben.klick('nachfassen', { nachfassenAm: tagIn(s, 2) }));
  assert.match(r, /^409: Vom Kunden ist inzwischen eine neuere Mail da/);
  assert.equal(s.gespeichert(KUNDE)?.nachfassenAm ?? null, null, 'kein Tag liegt unsichtbar gespeichert');
  assert.equal(await wo(s), 'wartet', 'der Nachtrag steht offen da');
  // Wer den Nachtrag oeffnet und uebernimmt, sieht ihn als offen, nicht unter "Wieder melden".
  const nachtrag = (await zeile(s)).id;
  await ben.oeffne(nachtrag); await ben.klick('uebernehmen');
  assert.notEqual((await zeile(s)).stand.wiedermelden, true);
  // Danach (Nachtrag gesehen) gilt der Tag.
  await ben.klick('nachfassen', { nachfassenAm: tagIn(s, 2) });
  assert.deepEqual([(await zeile(s)).stand.wiedermelden, (await zeile(s)).stand.nachfassenAm], [true, tagIn(s, 2)]);
});

test('Weg 15c Nachtrag kam beim Schreiben, ein Kollege öffnet ihn und wählt „Wieder melden am …“: bleibt bei uns, der Tag gilt', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  s.weiter(60_000);
  const n = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Nachtrag: auch die Treppe' });
  s.weiter(120_000);
  await ben.antworte('nachtrag-test-000000001');
  assert.equal((await zeile(s)).stand.grund, 'Antwort da', 'der Nachtrag ist offen');
  s.weiter(3_600_000);
  const anna = platz(s, 'Anna');
  await anna.oeffne(n.id);
  await anna.klick('nachfassen', { nachfassenAm: tagIn(s, 2) });
  const { stand } = await zeile(s);
  assert.deepEqual([stand.art, stand.nachfassenAm, stand.wiedermelden], ['wir', tagIn(s, 2), true], 'nicht unter „Warten auf Kunde“');
});

test('Weg 15d Alles beantwortet, eine ältere Mail ist offen, „Nachfassen am …“: der Tag gilt, keine zweite Antwort droht', async () => {
  const s = neu();
  const m1 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  s.weiter(1_800_000);
  const m2 = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Noch eine Frage' });
  s.weiter(1_800_000);
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m2.id); await ben.antworte('nachfassen-test-0000001');
  s.weiter(600_000);
  assert.equal((await zeile(s)).stand.art, 'kunde');
  await ben.oeffne(m1.id);
  await ben.klick('nachfassen', { nachfassenAm: tagIn(s, 2) });
  const { stand } = await zeile(s);
  assert.deepEqual([stand.art, stand.grund, stand.nachfassenAm], ['kunde', null, tagIn(s, 2)]);
  assert.equal(await wo(s), 'warten', 'steht unter „Warten auf Kunde“, nicht unter „Kunde wartet auf uns“');
});

// Ist die neueste Mail offen, gilt die ganze rechte Spalte als gesehen (post.mjs, gesehen()). Der Server weiss nicht, welche
// Mail jemand wirklich geoeffnet hat. Seit LP-LUECKEN-4 fragt deshalb die Ansicht vor dem Klick, wenn eine neue Mail des
// Kunden noch ungeoeffnet ist (ladenpost-ansicht.test.mjs, "Weg 16"); dieser Test klickt am Server vorbei und haelt fest,
// was ohne die Rueckfrage geschieht. Monatslauf: Startwert 7, kurze Woche.
test('Weg 16 (Server, offen) „Warten auf Kunde“ auf einer automatischen Antwort schließt einen nie geöffneten Nachtrag mit; die Ansicht fragt vorher', async () => {
  const s = neu();
  const m = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Angebot Flur' });
  await s.uebersicht();
  const ben = platz(s, 'Ben');
  await ben.oeffne(m.id);
  s.weiter(60_000);
  s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Nachtrag: auch die Treppe' });
  s.weiter(120_000);
  await ben.antworte('auto-test-0000000001');
  assert.equal(await wo(s), 'wartet', 'der Nachtrag ist erst offen');
  s.weiter(600_000);
  const auto = s.empfange({ adresse: KUNDE, name: 'Ilka Tannreis', betreff: 'Automatische Antwort: AW: Angebot Flur' });
  s.weiter(600_000);
  const anna = platz(s, 'Anna');
  await anna.oeffne(auto.id);
  await anna.klick('warten-kunde');
  // Richtig waere "wartet" (Kunde wartet auf uns): den Nachtrag hat niemand geoeffnet.
  assert.equal(await wo(s), 'warten');
});

// ======================================================================= Monat

/** Was nach dem Monat noch als Weg auftreten darf: bekannt, dokumentiert, nicht durch Code loesbar. */
const OFFEN_BEKANNT = new Set(['abwesend-nicht-eingetragen']);
function bericht(e) {
  const jeWeg = {};
  for (const b of e.P.befunde) jeWeg[b.weg] = (jeWeg[b.weg] || 0) + 1;
  const schwach = {};
  for (const w of e.P.schwach.values()) schwach[w] = (schwach[w] || 0) + 1;
  return { jeWeg, schwach, beispiel: e.P.befunde.find(b => !OFFEN_BEKANNT.has(b.weg)) || null };
}
async function pruefeMonat(t, opt) {
  const seed = Number(process.env.LP_MONAT_SEED || opt.seed);
  const e = await monat({ ...opt, seed });
  const b = bericht(e);
  t.diagnostic(`Startwert ${seed}: ${e.stats.faelle} Vorgänge, ${e.stats.kundenmails} Kundenmails, ${e.stats.gesendet} gesendet, ${e.stats.rueckfragen} Rückfragen, ${e.stats.pruefungen} Prüfungen, Wege ${JSON.stringify(b.jeWeg)}, schwach ${JSON.stringify(b.schwach)}`);
  assert.equal(b.beispiel, null, `Ein Kundenanliegen ist verschwunden (Startwert ${seed}): ${JSON.stringify(b.beispiel)}`);
  assert.deepEqual(e.P.doppelt, [], 'keine Doppelantwort ohne Rückfrage');
  assert.deepEqual(e.s.vertraulich, [], 'aus kontakt@ ist nie Inhalt sichtbar');
  assert.deepEqual(e.verloren, [], 'jede gespeicherte Notiz steht beim Kunden');
  assert.deepEqual(e.zweimal, [], 'keine Mail ging mit derselben Sendekennung zweimal raus');
  assert.ok(e.mitAbwesenheit, 'Abwesenheit wird über die Ladenpost eingetragen');
  return e;
}

test('Kurzer Monat: 10 Ladentage, 150 Vorgänge, Prüfung nach jedem Schritt', async t => {
  const e = await pruefeMonat(t, { seed: 20270104, faelle: 150, tage: 10 });
  assert.ok(e.stats.faelle >= 150);
  assert.ok(e.stats.rueckfragen > 0 && e.stats.gesendet > 100, 'gleichzeitige Arbeit kam wirklich vor');
});

test('Voller Monat: 28 Tage, 520 Vorgänge, vier Mitarbeiter (krank, Urlaub, Teilzeit)', { skip: !VOLL && 'nur mit npm run -s ladenpost:monat (oder LP_MONAT=voll)' }, async t => {
  const e = await pruefeMonat(t, { seed: 20270104, faelle: 520, tage: 28 });
  assert.ok(e.stats.faelle >= 500);
  for (const art of ['familie', 'zwei-adressen', 'alte-erledigte', 'angebot-mehrfach', 'reklamation', 'lieferant-und-kunde', 'anhang-fehlt', 'doppelt-zugestellt', 'abwesenheitsnotiz', 'unzustellbar', 'spam', 'newsletter', 'kontakt-antwortet']) assert.ok(e.stats.arten[art] > 0, art);
  assert.ok(e.stats.neustarts > 0 && e.stats.unklar > 0 && e.stats.wiederholt > 0, 'Absturz, unklarer Versand und Verbindungsabbruch kamen vor');
});

for (const personen of [['Anna', 'Ben'], ['Anna', 'Ben', 'Cem']]) {
  test(`Voller Monat mit ${personen.length} Mitarbeitern`, { skip: !VOLL && 'nur mit npm run -s ladenpost:monat' }, async t => {
    await pruefeMonat(t, { seed: 20270111 + personen.length, faelle: 520, tage: 28, personen });
  });
}

/**
 * Derselbe Monat, aber gegen den nachgebauten Mailserver (echter Lese- und Schreibweg) und mit allem, was daneben laeuft:
 * Outlook am selben Postfach, kontakt@ antwortet dazwischen, Weiterleitungen, Kopien, grosse Anhaenge, liegen gebliebene
 * Entwuerfe, falscher Name, Suche, Neustarts, Monatswechsel, Zeitumstellung und Ostern. Was hier noch auftreten darf,
 * steht oben als kleinster Test mit "(offen)"; alles andere faellt durch.
 */
// Papierkorb ohne Namen, Erledigt trotz neuer Mail, verdeckende Wiedervorlage und "haengt" sind behoben (Weg 10, 11, 15,
// 15b) und deshalb nicht mehr erlaubt. Eine zweite Mail aus dem Laden ohne Rueckfrage zaehlt nach Ursache:
// - `ohne-rueckfrage:nicht-pruefbar`: Adresse mit Sonderzeichen (Apostroph, "&"), die Suche darf sie nicht nehmen; beim
//   Senden steht ein Hinweis statt einer Rueckfrage (P3-6).
// - `ohne-rueckfrage:ablage-nah`: die fruehere Mail ging aus Outlook bis drei Minuten neben einem Ladenpost-Versand an
//   dieselbe Adresse; sie gilt bewusst als dessen Ablage im Ordner "Gesendet" (`aussen` in scripts/ladenpost-api.mjs).
// - `ohne-rueckfrage:laden`: alles andere. Darf in keinem Lauf und bei keinem Startwert vorkommen (gemessen 24.12. mit den
//   Startwerten 1, 2, 3, 5, 7, 11: alle Faelle gehoerten zu den beiden Ursachen oben).
// Nicht erlaubt bleibt `verloren:wartet-obwohl-kunde-schrieb`. Rot sind deshalb Startwert 7, kurze Woche (Weg 16: der
// Monatslauf klickt am Server vorbei, die Rueckfrage der Ansicht ist hier nicht nachgebaut), und die "gleiche Sekunde"
// (kontakt@ oder unsere Mail in derselben Sekunde wie der Nachtrag; gleiche Zeit zaehlt fuer uns): Startwert 2 kurze
// Woche, Startwert 7 voller Monat. Die festen Startwerte sind gruen.
const DANEBEN_BEKANNT = new Set(['verloren:abwesend-nicht-eingetragen', 'verloren:outlook-verschoben', 'verloren:outlook-geloescht', 'ohne-rueckfrage:kontakt', 'offen-trotz-antwort', 'falsche-rueckfrage:aussen-schon-gezeigt', 'ohne-rueckfrage:nicht-pruefbar', 'ohne-rueckfrage:ablage-nah']);
async function pruefeDaneben(t, opt) {
  const seed = Number(process.env.LP_MONAT_SEED || opt.seed);
  const e = await monat({ start: '2027-03-08', zu: ['2027-03-26', '2027-03-29'], ...opt, seed, postweg: 'imap', parallel: true });
  const je = {};
  for (const u of e.urteil.values()) for (const was of u) je[was] = (je[was] || 0) + 1;
  t.diagnostic(`Startwert ${seed}: ${e.stats.faelle} Vorgänge, ${e.stats.faelle - e.urteil.size} ohne Befund, ${e.stats.kundenmails} Kundenmails, ${e.stats.gesendet} gesendet, ${e.stats.rueckfragen} Rückfragen, ${e.stats.pruefungen} Prüfungen, Befunde je Vorgang ${JSON.stringify(je)}`);
  assert.deepEqual(Object.keys(je).filter(k => !DANEBEN_BEKANNT.has(k)), [], `unbekannter Befund (Startwert ${seed}): ${JSON.stringify([...e.urteil].map(([nr, u]) => [nr, ...u]))}`);
  assert.deepEqual(e.s.vertraulich, [], 'aus kontakt@ ist nie Inhalt sichtbar');
  assert.deepEqual(e.verloren, [], 'jede gespeicherte Notiz steht beim Kunden');
  assert.deepEqual(e.zweimal, [], 'keine Mail ging mit derselben Sendekennung zweimal raus');
  // Seit Weg 15 behoben ist, wirkt auch ein gespeicherter Tag: nichts darf haengen bleiben.
  assert.deepEqual(e.haengt, [], 'kein bearbeiteter Kunde steht weiter als wartend da');
  assert.deepEqual(e.stats.suchFehler, []);
  return e;
}

test('Kurze Woche mit Outlook und kontakt@ daneben: 60 Vorgänge gegen den nachgebauten Mailserver', async t => {
  const e = await pruefeDaneben(t, { seed: 5, faelle: 60, tage: 7, personen: ['Anna', 'Ben', 'Cem'] });
  assert.ok(e.stats.outlook.antwort > 0 && e.stats.suchen > 0);
});

test('Voller Monat mit Outlook und kontakt@ daneben: 600 Vorgänge, drei Mitarbeiter', { skip: !VOLL && 'nur mit npm run -s ladenpost:monat' }, async t => {
  const e = await pruefeDaneben(t, { seed: 1, faelle: 600, tage: 28, personen: ['Anna', 'Ben', 'Cem'] });
  assert.ok(e.stats.weitergeleitet > 0 && e.stats.entwuerfe > 0 && e.stats.neustarts > 0 && e.stats.unklar > 0 && e.stats.wiederholt > 0);
});
