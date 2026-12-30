// Abgleichsregel "gleiches Produkt beim Hersteller" (Inhaber 08.12.2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  messwert, material, ruecken, breiten, format, kennwerteVergleich, eindeutig, herstellerVergleich, sichereUrl, datenblattLabel,
} from '../lib/herstellervergleich.mjs';

const produkt = (eig = {}, rollen = []) => ({ handle: 'x', eigenschaften: eig, varianten: rollen.map(m => ({ rollenbreiteM: m })) });
const eintrag = (kennwerte, extra = {}) => ({
  hersteller: 'Hersteller X', herstellerprodukt: 'Qualitaet Y', datenblattUrl: 'https://hersteller.example/td.pdf', kennwerte, ...extra,
});

test('Messwerte: Einheiten und Schreibweisen, Bereiche bleiben Bereiche', () => {
  assert.equal(messwert('6,5 mm', 'mm'), '6.5');
  assert.equal(messwert('ca. 6.5mm', 'mm'), '6.5');
  assert.equal(messwert('0,65 cm', 'mm'), '6.5');
  assert.equal(messwert('6,5 mm ± 10 %', 'mm'), '6.5');
  assert.equal(messwert('1.250 g/m²', 'g'), '1250');
  assert.equal(messwert('1,25 kg/m²', 'g'), '1250');
  assert.equal(messwert('1250 g/m2', 'g'), '1250');
  assert.equal(messwert('6-7 mm', 'mm'), '6-7');
  assert.equal(messwert('dicht', 'mm'), null);
  assert.equal(messwert('32 oz/yd²', 'g'), null);
});

test('Material: Schreibweise egal, Stoff und Anteil nicht', () => {
  const pes = material('PES');
  for (const s of ['recycelt PES', 'RPES', '100 % Polyester', 'Polyester', 'rPET']) assert.deepEqual(material(s).map(x => x.stoff), ['polyester'], s);
  assert.equal(kennwerteVergleich({ material: 'recycelt PES', florhoehe: '6 mm' }, { material: 'RPES', florhoehe: '6,0 mm' }).passt, true);
  assert.equal(kennwerteVergleich({ material: '100 % Polypropylen Heatset Friese', florhoehe: '6 mm' }, { material: '100% PP', florhoehe: '6 mm' }).passt, true);
  assert.equal(kennwerteVergleich({ material: 'Polyester', florhoehe: '6 mm' }, { material: 'Polyamid', florhoehe: '6 mm' }).passt, false);
  // PA ohne Typ passt zu PA6, PA6 nicht zu PA6.6
  assert.equal(kennwerteVergleich({ material: 'Polyamid', florhoehe: '6 mm' }, { material: '100 % PA6', florhoehe: '6 mm' }).passt, true);
  assert.equal(kennwerteVergleich({ material: 'PA 6', florhoehe: '6 mm' }, { material: 'PA 6,6', florhoehe: '6 mm' }).passt, false);
  // Mischungen: gleiche Stoffe, gleiche Anteile
  assert.equal(kennwerteVergleich({ material: '70 % Ziegenhaar, 30 % Polyamid', florhoehe: '6 mm' }, { material: '70 % Kaschmir-Ziegenhaar / 30 % PA', florhoehe: '6 mm' }).passt, true);
  assert.equal(kennwerteVergleich({ material: '80 % Ziegenhaar, 20 % Wolle', florhoehe: '6 mm' }, { material: '70 % Ziegenhaar / 30 % Wolle', florhoehe: '6 mm' }).passt, false);
  assert.ok(pes);
  assert.equal(material('Holzfaser-Trägerplatte'), null);
});

test('Rücken in Familien, Bitumenfrei ist kein Bitumen', () => {
  assert.equal(ruecken('Textilrücken'), ruecken('Action Back'));
  assert.equal(ruecken('Kompaktschaum'), ruecken('Schaumrücken'));
  assert.equal(ruecken('Textilvlies'), ruecken('Filz'));
  assert.notEqual(ruecken('Jute'), ruecken('Textilrücken'));
  assert.notEqual(ruecken('CQuest™Bio, Bitumenfrei'), 'bitumen');
});

test('Breiten: jede unsere muss es beim Hersteller geben; Format in mm', () => {
  assert.deepEqual([...breiten(['400 cm', '5 m'])], [400, 500]);
  assert.equal(kennwerteVergleich({ breiten: ['400 cm'], florhoehe: '6 mm' }, { breiten: ['400 cm', '500 cm'], florhoehe: '6 mm' }).passt, true);
  assert.equal(kennwerteVergleich({ breiten: ['400 cm', '500 cm'], florhoehe: '6 mm' }, { breiten: ['400 cm'], florhoehe: '6 mm' }).passt, false);
  assert.equal(format('152,4 × 22,86 cm'), format('1524 x 228,6 mm'));
  assert.notEqual(format('152,4 × 22,8 cm'), format('152,4 × 22,86 cm'));
});

test('Inhaber-Beispiel: 11 mm gegen 12,5 mm ist nicht dasselbe Produkt', () => {
  const v = kennwerteVergleich({ florhoehe: '11 mm', material: 'Polyamid' }, { florhoehe: '12,5 mm', material: 'PA' });
  assert.equal(v.passt, false);
  assert.deepEqual(v.abweichungen.map(a => a.feld), ['florhoehe']);
});

test('ein einziger passender Kennwert reicht nicht, ein unlesbarer zaehlt als Abweichung', () => {
  assert.equal(kennwerteVergleich({ florhoehe: '6 mm' }, { florhoehe: '6 mm' }).passt, false);
  assert.equal(kennwerteVergleich({ florhoehe: '6 mm', material: 'PA' }, { florhoehe: 'mittel', material: 'PA' }).passt, false);
  // Werte nur auf einer Seite sind kein Widerspruch
  assert.equal(kennwerteVergleich({ florhoehe: '6 mm', material: 'PA', ruecken: 'Textil' }, { florhoehe: '6 mm', material: 'PA', gesamtgewicht: '2.100 g/m²' }).passt, true);
});

test('eindeutig: keine Sammelzeilen, keine Eigenmarke, kein "offen"', () => {
  assert.equal(eindeutig(eintrag({})), true);
  assert.equal(eindeutig(eintrag({}, { hersteller: 'gemischt: HX (Serie Eins) | HY (Serie Zwei) | Herz (Serie Drei)' })), false);
  assert.equal(eindeutig(eintrag({}, { herstellerprodukt: 'Alpha = Beta GT; Gamma = Delta' })), false);
  assert.equal(eindeutig(eintrag({}, { hersteller: 'Lieferant A (Eigenmarke)' })), false);
  assert.equal(eindeutig(eintrag({}, { herstellerprodukt: 'Lotus (wahrscheinlich)' })), false);
  assert.equal(eindeutig({ handle: 'x', ergebnis: 'offen', grund: 'kein Datenblatt' }), false);
  assert.equal(eindeutig(null), false);
});

test('herstellerVergleich: nur mit Beleg-Link und passenden Kennwerten', () => {
  const p = produkt({ florhoehe: '6 mm', fasermaterial: 'Polyamid', ruecken: 'Textilrücken' }, [4, 5]);
  const ok = herstellerVergleich(p, eintrag({ florhoehe: '6,0 mm', material: '100 % PA6', ruecken: 'Action Back', breiten: ['400 cm', '500 cm'] }));
  assert.ok(ok);
  assert.deepEqual(ok.geprueft.map(g => g.feld), ['florhoehe', 'material', 'ruecken', 'breiten']);
  assert.equal(herstellerVergleich(p, eintrag({ florhoehe: '6,5 mm', material: 'PA', breiten: ['400 cm', '500 cm'] })), null);
  assert.equal(herstellerVergleich(p, eintrag({ florhoehe: '6 mm', material: 'PA' }, { datenblattUrl: 'javascript:alert(1)', herstellerUrl: '' })), null);
  assert.equal(herstellerVergleich(p, undefined), null);
});

test('Links: nur http(s), Datenblatt nach Ziel beschriftet', () => {
  assert.equal(sichereUrl('ftp://x'), '');
  assert.equal(sichereUrl(' https://h.example/a b.pdf'), 'https://h.example/a%20b.pdf');
  assert.equal(datenblattLabel('https://h.example/TD.PDF?x=1'), 'Datenblatt des Herstellers (PDF)');
  assert.equal(datenblattLabel('https://h.example/produkt/td'), 'Datenblatt des Herstellers');
});

test('Herstellerschreibweisen: englisch, Dicke im Format, Zusatz an der Breite', () => {
  assert.equal(format('47 × 7 cm'), format('10 x 70 x 470 mm'));
  assert.deepEqual(material('solution dyed polyamide').map(x => x.stoff), ['polyamid']);
  assert.equal(kennwerteVergleich({ material: 'Polyamid, durchgefärbt', florhoehe: '9 mm' }, { material: 'solution dyed polyamide', florhoehe: '9 mm' }).passt, true);
  assert.deepEqual([...breiten(['127 cm (backed)', '122 cm (open)'])], [127, 122]);
  assert.equal(ruecken('offene Struktur'), ruecken('open structure (without backing)'));
  assert.equal(ruecken('Textilrücken (500 cm) / Vliesrücken (400 cm)'), null);
  assert.equal(ruecken('Textilvlies'), 'vlies');
});

test('Schreibweisen der Datenblaetter: gr/m², "c.", Zusaetze in Klammern, PVC-/Bitumenfrei', () => {
  assert.equal(messwert('800 gr/m²', 'g'), messwert('800 g/m²', 'g'));
  assert.equal(messwert('c. 5 mm', 'mm'), '5');
  assert.equal(format('c. 50 x 50 cm'), format('50 × 50 cm'));
  assert.equal(ruecken('Textilrücken (100% PES-Spinnvlies)'), ruecken('Textilrücken'));
  assert.equal(kennwerteVergleich({ ruecken: 'Beyond ECO', format: '50 × 50 cm' }, { ruecken: 'EG - Beyond ECO (PVC- & Bitumenfree)', format: '50 x 50 cm' }).passt, true);
  assert.deepEqual(material('Polyurethan (PUR), PVC-frei').map(x => x.stoff), ['polyurethan']);
  // Eigenname des Rueckens reicht nicht, wenn sonst nur EIN Kennwert passt
  assert.equal(kennwerteVergleich({ ruecken: 'Latexvollbad', florhoehe: '5 mm' }, { ruecken: 'LV', florhoehe: '5 mm' }).passt, false);
  assert.equal(kennwerteVergleich({ ruecken: 'liftBac® recy.', florhoehe: '5 mm' }, { ruecken: 'liftBAC CR 20', florhoehe: '5 mm' }).passt, false);
});

test('Kokosgarn ist Kokos, Bitumen-Schwerbeschichtung ist Bitumen, Format mit Zusatztext', () => {
  assert.deepEqual(material('100 % Kokosgarn').map(x => x.stoff), ['kokos']);
  assert.equal(ruecken('Schwerbeschichtung (Bitumen)'), ruecken('Bitumen'));
  assert.notEqual(ruecken('Schwerbeschichtung (bitumenfrei)'), 'bitumen');
  assert.equal(format(['ca. 50 x 50 cm ohne Rand (mit Bitumen-Beschichtung)']), format('50 × 50 cm'));
});

test('Mischung mit Bindestrich: "60% PA6 - 40% PP" = Polyamid, Polypropylen', () => {
  assert.deepEqual(material('60% PA6 - 40% PP').map(x => x.stoff), ['polyamid', 'polypropylen']);
  assert.equal(kennwerteVergleich({ material: 'Polyamid, Polypropylen', florhoehe: '5 mm' }, { material: '60% PA6 - 40% PP', florhoehe: '5 mm' }).passt, true);
});

test('Rueckenname des Herstellers: gleich, wenn alle anderen Kennwerte passen (Inhaber 08.12.2026)', () => {
  const unser = { florhoehe: '5,5 mm', gesamtstaerke: '8,5 mm', material: 'Polyamid', ruecken: 'Textilvlies' };
  const v = kennwerteVergleich(unser, { florhoehe: '5,5 mm', gesamtstaerke: '8,5 mm', material: '100% PA6', ruecken: 'Twin back' });
  assert.equal(v.passt, true);
  assert.equal(v.geprueft.find(g => g.feld === 'ruecken').herstellerbezeichnung, true);
  // ein weiterer abweichender Wert: weg
  assert.equal(kennwerteVergleich(unser, { florhoehe: '5,0 mm', gesamtstaerke: '8,5 mm', material: 'PA6', ruecken: 'Twin back' }).passt, false);
  // zwei bekannte, verschiedene Rueckenarten: weg
  assert.equal(kennwerteVergleich({ ...unser, ruecken: 'Vinylrücken' }, { florhoehe: '5,5 mm', gesamtstaerke: '8,5 mm', material: 'PA', ruecken: 'open structure (without backing)' }).passt, false);
  // unlesbarer Ruecken ("je Breite anders"): weg
  assert.equal(kennwerteVergleich({ ...unser, ruecken: 'Textilrücken (500 cm) / Vliesrücken (400 cm)' }, { florhoehe: '5,5 mm', gesamtstaerke: '8,5 mm', material: 'PA', ruecken: 'FBB' }).passt, false);
});
