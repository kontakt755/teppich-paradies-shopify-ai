import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ORDNER } from '../../../domains/shopify/ratgeber-pdf/vorlage.mjs';

test('Bewertungskarte: beide PDFs liegen bereit und das Skript zielt auf /bewerten', () => {
  for (const d of ['bewertungskarte-a6.pdf', 'bewertungskarte-4-auf-a4.pdf']) assert.ok(existsSync(join(ORDNER, 'pdf', d)), d);
  const skript = readFileSync(new URL('../../../scripts/bewertungskarte-pdf.mjs', import.meta.url), 'utf8');
  assert.match(skript, /KARTE_ZIEL = 'https:\/\/www\.teppich-paradies\.net\/bewerten'/);
  assert.doesNotMatch(skript, /Maler/);
  const api = readFileSync(new URL('../../../scripts/dashboard-api.mjs', import.meta.url), 'utf8');
  assert.match(api, /bewertungskarte-4-auf-a4\.pdf/);
});
