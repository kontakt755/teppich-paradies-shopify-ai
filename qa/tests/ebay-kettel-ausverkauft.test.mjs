import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Kettelplanung aus scripts/ebay/einstellen.py mit erfundenen Testdaten, ohne Netz und ohne Privatordner.
const SKRIPT = fileURLToPath(new URL('../../scripts/ebay/einstellen.py', import.meta.url));

function plane(zeile) {
  return JSON.parse(execFileSync('python3', ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('einstellen', sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
zeile = json.loads(sys.argv[2])
rolle = {'produktgruppe': 'Teppichboden', 'status': 'ACTIVE', 'titel': 'Testrolle Blau',
         'musterRegeln': {'tags': ['sonderposten', 'restvorlage:test']},
         'adminUrl': 'https://admin.example/products/10', 'varianten': [{'id': 'gid://shopify/ProductVariant/1'}]}
kettel = {'produktgruppe': 'Teppich nach Maß', 'status': 'ACTIVE', 'titel': 'Testteppich gekettelt', 'handle': 'test-gekettelt',
          'musterRegeln': {'tags': ['gekettelt', 'restvorlage:test']}, 'bild': 'https://bild.example/a.jpg',
          'adminUrl': 'https://admin.example/products/20',
          'varianten': [{'id': 'gid://shopify/ProductVariant/2', 'preisJeEinheit': {'betrag': 30, 'einheit': 'm2'}}]}
liste = {'ziel': 1, 'provision': 0.1, 'steuer': 0.19, 'fest': 0.35, 'kettel_klein': 3, 'kettel_gross': 4, 'welle1': [zeile]}
konfig = {'versand_gls_kosten': 10, 'versand_spedition_kosten': 20, 'versand_xxl_kosten': 30, 'marke_ersatz': 'Test',
          'stueck_mindestmarge': 0, 'versand_kettel': {f'{b}x{l}': 10 for b, l in m.KETTEL_GROESSEN}}
plan = m.plane_kettel(liste, [rolle, kettel], konfig)
class Ebay:
    def __init__(self):
        self.null = []
    def varianten(self, schluessel):
        return [schluessel + '-A', schluessel + '-B']
    def menge_null(self, skus):
        self.null += skus
ebay = Ebay()
# Gleiche Bedingung wie die Nullsetz-Schleife in hauptlauf
for e in plan:
    if m.KEIN_BESTAND in e['maengel'] and e.get('schluessel'):
        m.ausverkauft(e, ebay)
print(json.dumps({'kein_bestand': m.KEIN_BESTAND, 'plan': plan, 'auf_null': ebay.null}, ensure_ascii=False))
`, SKRIPT, JSON.stringify(zeile)], { encoding: 'utf8' }));
}

const ZEILE = { rolle: 'Testrolle Blau', breite: 400, preis: 20, einkauf: 5 };

test('Aufgebrauchte Rolle: keine Kettelgroesse passt mehr, die Kettelgruppe geht auf null', () => {
  const { kein_bestand, plan, auf_null } = plane({ ...ZEILE, restlaenge: 120, bestand: 4.8 });
  assert.equal(plan.length, 1);
  assert.ok(plan[0].maengel.includes(kein_bestand), JSON.stringify(plan[0].maengel));
  assert.equal(plan[0].schluessel, 'TPG-20');
  assert.deepEqual(auf_null, ['TPG-20-A', 'TPG-20-B']);
});

test('Fehlender Bestand in der Startliste ist kein Ausverkauf', () => {
  const { kein_bestand, plan, auf_null } = plane({ ...ZEILE, restlaenge: 120, bestand: null });
  assert.ok(!plan[0].maengel.includes(kein_bestand));
  assert.deepEqual(auf_null, []);
});

test('Rolle mit Bestand bleibt ein normales Kettelangebot', () => {
  const { kein_bestand, plan, auf_null } = plane({ ...ZEILE, restlaenge: 400, bestand: 16 });
  assert.ok(!plan[0].maengel.includes(kein_bestand), JSON.stringify(plan[0].maengel));
  assert.ok(Object.keys(plan[0].artikel).length > 0);
  assert.deepEqual(auf_null, []);
});
