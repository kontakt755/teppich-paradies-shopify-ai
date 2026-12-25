// Schalter der Nachfrage-Mail fuer Direktmuster: Standard aus, Zeitpunkt immer jetzt, kaputt = aus.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseDirektmusterSchalter, setzeDirektmusterSchalter, schalterPfad } from '../lib/direktmuster-schalter.mjs';
import { argumente, direktmusterBefehl } from '../../scripts/muster-nachfassen-senden.mjs';

const ordner = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-direktmuster-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const um = s => new Date(s);

test('Standard aus: ohne Datei, und Nachsehen legt keine an', t => {
  const d = ordner(t);
  assert.deepEqual(leseDirektmusterSchalter(d), { eingeschaltetAm: null, hinweis: null });
  assert.match(direktmusterBefehl('stand', d), /AUS\.$/);
  assert.equal(fs.existsSync(schalterPfad(d)), false);
});

test('An haelt den ersten Zeitpunkt; aus und wieder an setzt einen neuen', t => {
  const d = ordner(t);
  const seit = (an, zeit) => setzeDirektmusterSchalter(d, an, { jetzt: um(zeit) }).eingeschaltetAm;
  assert.equal(seit(true, '2026-01-02T10:00:00Z'), '2026-01-02T10:00:00.000Z');
  assert.equal(seit(true, '2026-01-05T10:00:00Z'), '2026-01-02T10:00:00.000Z');
  assert.equal(seit(false, '2026-01-06T10:00:00Z'), null);
  assert.equal(seit(true, '2026-01-07T10:00:00Z'), '2026-01-07T10:00:00.000Z');
  assert.match(direktmusterBefehl('stand', d, um('2026-01-08T10:00:00Z')), /AN seit/);
});

test('Kaputte Datei, fehlender oder kuenftiger Zeitpunkt: aus, mit Hinweis', t => {
  const d = ordner(t);
  fs.mkdirSync(path.dirname(schalterPfad(d)), { recursive: true });
  const jetzt = um('2026-01-05T10:00:00Z');
  for (const inhalt of ['{ kaputt', '{"aktiv":true}', '{"aktiv":true,"eingeschaltetAm":"2026-02-01T10:00:00Z"}']) {
    fs.writeFileSync(schalterPfad(d), inhalt);
    const s = leseDirektmusterSchalter(d, { jetzt });
    assert.equal(s.eingeschaltetAm, null, inhalt);
    assert.match(s.hinweis, /gilt als aus/);
  }
  fs.writeFileSync(schalterPfad(d), '{"aktiv":"ja","eingeschaltetAm":"2026-01-01T10:00:00Z"}');
  assert.equal(leseDirektmusterSchalter(d, { jetzt }).eingeschaltetAm, null, 'nur ein echtes true schaltet ein');
});

test('Befehl: nur stand, an, aus; nie zusammen mit der Probe', () => {
  assert.equal(argumente(['--direktmuster', 'an']).direktmuster, 'an');
  assert.throws(() => argumente(['--direktmuster']), /an, aus oder stand/);
  assert.throws(() => argumente(['--direktmuster', 'ja']), /an, aus oder stand/);
  assert.throws(() => argumente(['--probe', '--direktmuster', 'an']), /nicht zusammen/);
});
