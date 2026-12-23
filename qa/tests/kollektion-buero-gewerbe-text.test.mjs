// Kundenreise 23.12. (B7): Die Einleitung von "Buero & Gewerbe" nannte "Nutzungsklasse
// 31 bis 33" und daneben das Merkmal "Nutzungsklasse 32 oder hoeher". Laut
// custom.nutzungsklassen tragen fuenf Boeden der Kollektion Klasse 31 (Admin-Abfrage
// 23.12.), richtig ist also "31 bis 33".
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const roh = readFileSync(new URL('../../templates/collection.teppichboden-buero-gewerbe.json', import.meta.url), 'utf8');
const vorlage = JSON.parse(roh.replace(/^\/\*[\s\S]*?\*\//, ''));

test('Buero & Gewerbe: Kopf nennt ueberall dieselbe Nutzungsklasse', () => {
  const kopf = Object.values(vorlage.sections).find((s) => s.type === 'hero_split');
  const texte = [kopf.settings.body, ...Object.values(kopf.blocks).map((b) => b.settings.text)].join(' ');
  assert.match(texte, /31 bis 33/);
  assert.doesNotMatch(texte, /32 oder h/);
});
