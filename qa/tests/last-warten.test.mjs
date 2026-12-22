// Tests fuer scripts/last-warten.mjs - die Lastbremse vor Tests und Browser-Laeufen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHWELLE_JE_KERN, MAX_WARTE_MIN, messeLast, schwelleAus, maxWarteMsAus, wartenBisRuhig } from '../../scripts/last-warten.mjs';

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lies = (datei) => fs.readFileSync(path.join(wurzel, datei), 'utf8');

/** Uhr und Lastquelle zum Durchspielen: jede Messung nimmt den naechsten Wert, der letzte bleibt stehen. */
function buehne(lasten, kerne = 10) {
  let zeit = 0;
  let i = 0;
  const zeilen = [];
  return {
    zeilen,
    optionen: {
      env: {},
      messe: () => {
        const last = lasten[Math.min(i++, lasten.length - 1)];
        return { last, kerne, jeKern: last / kerne };
      },
      schlaf: async (ms) => { zeit += ms; },
      jetzt: () => zeit,
      melde: (z) => zeilen.push(z),
    },
    messungen: () => i,
  };
}

test('messeLast teilt die Last der letzten Minute durch die Kerne', () => {
  assert.deepEqual(messeLast({ loadavg: () => [295, 290, 337], kerne: 10 }), { last: 295, kerne: 10, jeKern: 29.5 });
});

test('messeLast: ohne Lastwert (Windows meldet 0) gilt der Rechner als ruhig', () => {
  assert.equal(messeLast({ loadavg: () => [0, 0, 0], kerne: 8 }).jeKern, 0);
  assert.equal(messeLast({ loadavg: () => [12, 0, 0], kerne: 0 }).jeKern, 12, 'nie durch null teilen');
});

test('ruhiger Rechner: laeuft sofort, ohne Meldung und ohne Pause', async () => {
  const b = buehne([20]);
  const r = await wartenBisRuhig(b.optionen);
  assert.equal(r.grund, 'ruhig');
  assert.equal(r.gewartetMs, 0);
  assert.deepEqual(b.zeilen, []);
  assert.equal(b.messungen(), 1);
});

test('ueberlasteter Rechner: meldet einmal WARTET und laeuft, sobald die Last unter der Grenze liegt', async () => {
  const b = buehne([295, 180, 61, 59]);
  const r = await wartenBisRuhig({ ...b.optionen, pauseMs: 20_000 });
  assert.equal(r.grund, 'ruhig');
  assert.equal(r.gewartetMs, 60_000);
  assert.equal(b.zeilen.length, 2);
  assert.match(b.zeilen[0], /^WARTET: Rechnerlast 295 auf 10 Kernen \(Grenze 60\)/);
  assert.match(b.zeilen[1], /Rechnerlast 59/);
});

test('die Grenze selbst zaehlt noch als ueberlastet', async () => {
  const b = buehne([60, 59.9]);
  const r = await wartenBisRuhig(b.optionen);
  assert.equal(b.messungen(), 2);
  assert.equal(r.grund, 'ruhig');
});

test('bleibt die Last hoch, laeuft es nach der Hoechstwartezeit trotzdem und sagt das', async () => {
  const b = buehne([300]);
  const r = await wartenBisRuhig({ ...b.optionen, pauseMs: 60_000, maxWarteMs: 5 * 60_000 });
  assert.equal(r.grund, 'hoechstwartezeit');
  assert.equal(r.gewartetMs, 5 * 60_000);
  assert.match(b.zeilen.at(-1), /trotzdem/);
  assert.equal(b.zeilen.filter((z) => z.startsWith('WARTET')).length, 1);
});

test('in CI und mit TP_LAST_AUS=1 wird nie gewartet und nicht einmal gemessen', async () => {
  for (const [env, grund] of [[{ CI: 'true' }, 'ci'], [{ TP_LAST_AUS: '1' }, 'aus']]) {
    const b = buehne([999]);
    const r = await wartenBisRuhig({ ...b.optionen, env });
    assert.equal(r.grund, grund);
    assert.equal(b.messungen(), 0);
    assert.deepEqual(b.zeilen, []);
  }
});

test('Grenze und Hoechstwartezeit lassen sich je Aufruf setzen, Unsinn faellt auf den Standard zurueck', () => {
  assert.equal(schwelleAus({}), SCHWELLE_JE_KERN);
  assert.equal(schwelleAus({ TP_LAST_SCHWELLE: '3,5' }), 3.5);
  assert.equal(schwelleAus({ TP_LAST_SCHWELLE: '2' }), 2);
  for (const unsinn of ['', 'abc', '0', '-4']) assert.equal(schwelleAus({ TP_LAST_SCHWELLE: unsinn }), SCHWELLE_JE_KERN, unsinn);
  assert.equal(maxWarteMsAus({}), MAX_WARTE_MIN * 60_000);
  assert.equal(maxWarteMsAus({ TP_LAST_MAX_MIN: '2' }), 120_000);
  assert.equal(maxWarteMsAus({ TP_LAST_MAX_MIN: '0' }), 0, 'null heisst: nur melden, nicht warten');
  assert.equal(maxWarteMsAus({ TP_LAST_MAX_MIN: 'x' }), MAX_WARTE_MIN * 60_000);
});

test('npm run last:warten -- --zeigen nennt Last und Grenze und wartet nicht', () => {
  assert.equal(JSON.parse(lies('package.json')).scripts['last:warten'], 'node scripts/last-warten.mjs');
  const r = spawnSync(process.execPath, ['scripts/last-warten.mjs', '--zeigen'], {
    cwd: wurzel, encoding: 'utf8', timeout: 20_000, env: { ...process.env, CI: '', TP_LAST_SCHWELLE: '100000' },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Rechnerlast \d+(,\d)? auf \d+ Kernen, Grenze \d+: ruhig/);
});

test('der Prueflauf und die Lighthouse-Messung haengen an der Lastbremse, die Deploy-Kette nicht', () => {
  assert.match(lies('scripts/pruefen.mjs'), /wartenBisRuhig\(/);
  assert.match(lies('scripts/lighthouse-messung.mjs'), /wartenBisRuhig\(/);
  for (const datei of ['qa/run-qa.mjs', 'qa/run-sales-readiness.mjs', 'workflow/core.mjs', 'workflow/cli.mjs']) {
    assert.doesNotMatch(lies(datei), /last-warten/, `${datei}: ein Deploy wartet nie auf die Rechnerlast`);
  }
});

test('die Regel steht dort, wo jede KI sie liest', () => {
  assert.match(lies('AGENTS.md'), /last:warten/);
  assert.match(lies('.claude/skills/werkzeuge/SKILL.md'), /last:warten/);
});
