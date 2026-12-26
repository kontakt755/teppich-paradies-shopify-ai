/**
 * Shop-Dateien mit dem Stand der Feiertage 2026/27 fuer die Ladenpost-Tests. Deren Saetze spielen am 23.12.2026;
 * im Theme sind Sondertage und Lieferpause nach dem Jahreswechsel leer. Alles andere kommt aus dem echten Repository.
 */
import { after } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../lib/ladenpost-ki-fakten.mjs';
import { tempOrdner } from './_tempordner.mjs';

const SONDERTAGE = '2026-12-23|Tag vor Heiligabend|08:30|17:00,2026-12-24|Heiligabend|00:00|00:00,2026-12-25|1. Weihnachtsfeiertag|00:00|00:00,2026-12-26|2. Weihnachtsfeiertag|00:00|00:00,2026-12-31|Silvester|00:00|00:00,2027-01-01|Neujahr|00:00|00:00';
const PAUSE = { tp_lieferpause_von: '2026-12-24', tp_lieferpause_bis: '2027-01-03' };

export function shopstand2026() {
  const dir = tempOrdner({ after }, 'lp-shopstand');
  for (const teil of ['templates', 'content/lexikon', 'sections/header.liquid', 'config/settings_data.json']) fs.cpSync(path.join(REPO, teil), path.join(dir, teil), { recursive: true });
  fs.mkdirSync(path.join(dir, 'snippets'));
  fs.writeFileSync(path.join(dir, 'snippets/tp-sondertage.liquid'), `assign tpst_liste = '${SONDERTAGE}' | split: ','`);
  const schema = JSON.parse(fs.readFileSync(path.join(REPO, 'config/settings_schema.json'), 'utf8'));
  for (const s of schema.flatMap(g => g.settings || [])) if (PAUSE[s.id]) s.default = PAUSE[s.id];
  fs.writeFileSync(path.join(dir, 'config/settings_schema.json'), JSON.stringify(schema));
  return dir;
}
