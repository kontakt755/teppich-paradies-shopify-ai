// Servertests ueber HTTP: Schreibaktionen verlangen eine handelnde Person; ohne Anmeldung kommt sie aus `gh api user`.
// Auf dem Mac ist gh angemeldet (der Test riefe dann GitHub), in der CI nicht (403). Eine gh-Attrappe vorn im PATH
// liefert in beiden Faellen denselben Namen und spricht nie mit GitHub. Nach _testumgebung.mjs importieren.
import fs from 'node:fs';
import path from 'node:path';
import { wegwerfOrdner } from '../../../scripts/test-temp.mjs';

const ordner = wegwerfOrdner('tp-gh-attrappe-');
const datei = path.join(ordner, 'gh');
fs.writeFileSync(datei, '#!/bin/sh\necho test-nutzer\n', { mode: 0o755 });
process.env.PATH = `${ordner}${path.delimiter}${process.env.PATH ?? ''}`;
