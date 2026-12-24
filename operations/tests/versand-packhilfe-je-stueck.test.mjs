// Packwerte fuer "Versand vorbereiten" bei mehreren Stueck einer Position (scripts/dashboard-api.mjs, _versandPackFuer).
// Alle Daten erfunden; es wird nichts gesendet, nur ein leerer Ordner im Temp-Verzeichnis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApi } from '../../scripts/dashboard-api.mjs';
import { packstuecke, empfehleWeg, glsGrund } from '../lib/versand-vorbereitung.mjs';

const auftrag = { id: 'gid://shopify/Order/1', name: '#1271', details: { lieferadresse: { plz: '10115', strasse: 'Beispielweg 1' } } };
const position = (menge, extra = {}) => ({
  lineItemId: 'gid://shopify/LineItem/11', handle: 'test-teppich', titel: 'Test-Teppich', menge, istMuster: false,
  ausfuehrung: ['Fertigmaß: 200 × 300 cm (Rechteck)'], bestellmenge: { einheit: 'stueck', menge }, ...extra,
});

function packFuer(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'versand-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const api = createApi({ privatDirPath: dir, gh: async () => '' });
  api._lexikonProdukte = () => [{ handle: 'test-teppich', eigenschaften: { gesamtgewicht: '2500 g/m²', gesamtstaerke: '10 mm' } }];
  return api._versandPackFuer(dir);
}

test('Zwei Teppiche einer Position: jedes Packstueck traegt Gewicht (mit Pappkern und Folie) und Durchmesser eines Teppichs, Vorschlag GLS', (t) => {
  const pf = packFuer(t);
  const packs = packstuecke(auftrag, [position(2)], { packFuer: pf });
  assert.equal(packs.length, 2);
  for (const p of packs) {
    // 2,5 kg/m² × 6 m² = 15 kg Ware + 2 m Rolle × (0,5 kg Pappkern + 0,1 kg Folie) = 16,2 kg - geschaetzt, nie gewogen
    assert.equal(p.gewichtKg, 16.2);
    assert.doesNotMatch(p.quelle, /wiegen/);
    assert.deepEqual([p.laengeCm, p.breiteCm, p.hoeheCm], [202, 22, 22]);
    assert.equal(glsGrund(p), null);
  }
  assert.equal(empfehleWeg({ adresse: auftrag.details.lieferadresse, packs }).weg, 'GLS');
  // Ein Teppich bleibt wie bisher.
  const [eins] = packstuecke(auftrag, [position(1)], { packFuer: pf });
  assert.deepEqual([eins.gewichtKg, eins.breiteCm], [16.2, 22]);
});

test('Widerspruechliche Anzahl bleibt ein Fehlstand und wird nicht je Stueck geschaetzt', (t) => {
  const pf = packFuer(t);
  const r = pf({ ...position(2), bestellmenge: { einheit: 'stueck', menge: 2.5 } }, auftrag);
  assert.equal(r.gewichtKg, null);
  assert.equal(r.breiteCm, null);
});
