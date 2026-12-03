// Auftragsstand: ueberlebt Kompaktierung, Neustart und Sitzungswechsel (Audit 2026-12-03, Nr. 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argumente, kennung, lauf, setze, text, frisch, VERFALL_TAGE } from '../../scripts/auftragsstand.mjs';

function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'auftragsstand-')));
  const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'start');
  return dir;
}
function kopie(haupt, name) {
  const ziel = path.join(haupt, '.claude', 'worktrees', name);
  execFileSync('git', ['worktree', 'add', '-q', '-b', `claude/${name}`, ziel], { cwd: haupt, stdio: 'ignore' });
  return fs.realpathSync(ziel);
}
function rufe(argv, cwd, sitzung, jetzt = new Date('2026-12-04T10:00:00Z')) {
  const zeilen = [];
  const env = sitzung ? { CLAUDE_CODE_HOST_SESSION_ID: sitzung } : {};
  const code = lauf(argv, { env, cwd, out: (s) => zeilen.push(s), jetzt });
  return { code, text: zeilen.join('\n') };
}

test('argumente: Listen haengen an, Felder ersetzen, Unbekanntes bricht ab', () => {
  const a = argumente(['setzen', '--ziel', 'Z', '--erledigt', 'a', '--erledigt', 'b', '--freigabe', 'f']);
  assert.equal(a.befehl, 'setzen');
  assert.deepEqual(a.listen.erledigt, ['a', 'b']);
  assert.equal(a.felder.ziel, 'Z');
  assert.throws(() => argumente(['setzen', '--quatsch', 'x']), /Unbekannte Option/);
  assert.throws(() => argumente(['setzen', '--ziel']), /braucht einen Wert/);
  assert.equal(argumente([]).befehl, 'zeigen');
});

test('kennung: Sitzungskennung der App zuerst, sonst Arbeitskopie und Branch', () => {
  assert.equal(kennung({ env: { CLAUDE_CODE_HOST_SESSION_ID: 'local_abc-123' }, kopie: '/k', branch: 'b' }), 'local_abc-123');
  const ohne = kennung({ env: {}, kopie: '/k', branch: 'b' });
  assert.match(ohne, /^kopie-[0-9a-f]{12}$/);
  assert.notEqual(ohne, kennung({ env: {}, kopie: '/k', branch: 'c' }));
  // Eine Kennung mit Pfadzeichen darf nie zum Dateinamen werden.
  assert.match(kennung({ env: { CLAUDE_CODE_HOST_SESSION_ID: '../../etc' }, kopie: '/k', branch: 'b' }), /^kopie-/);
});

test('setze: neuer Stand braucht ein Ziel; doppelte Eintraege werden nicht doppelt', () => {
  assert.throws(() => setze(null, { felder: {}, listen: {} }, { id: 'x', kopie: '/k', branch: 'b' }), /--ziel/);
  const eins = setze(null, { felder: { ziel: 'Z' }, listen: { erledigt: ['a'] } }, { id: 'x', kopie: '/k', branch: 'b' });
  const zwei = setze(eins, { felder: { naechstes: 'N' }, listen: { erledigt: ['a', 'b'] } }, { id: 'x', kopie: '/k', branch: 'b' });
  assert.deepEqual(zwei.erledigt, ['a', 'b']);
  assert.equal(zwei.ziel, 'Z');
  assert.equal(zwei.naechstes, 'N');
});

test('dieselbe Sitzung sieht ihren Stand wieder - auch nach einer Kompaktierung', () => {
  const haupt = repo();
  const k = kopie(haupt, 'eins');
  rufe(['setzen', '--ziel', 'Kopfzeile umbauen', '--naechstes', 'Preview pruefen', '--erledigt', 'Block gebaut', '--freigabe', 'live stellen nach Test', '--pr', '123'], k, 'local_sitzung-a');
  const r = rufe(['zeigen', '--kurz'], k, 'local_sitzung-a');
  assert.match(r.text, /Laufender Auftrag dieser Sitzung/);
  assert.match(r.text, /Ziel: Kopfzeile umbauen/);
  assert.match(r.text, /Als Naechstes: Preview pruefen/);
  assert.match(r.text, /schon freigegeben \(nicht noch einmal fragen\)/);
  assert.match(r.text, /live stellen nach Test/);
  assert.match(r.text, /PR: #123/);
});

test('neue Sitzung in derselben Arbeitskopie findet den Stand, eine andere Arbeitskopie nicht', () => {
  const haupt = repo();
  const k1 = kopie(haupt, 'eins');
  const k2 = kopie(haupt, 'zwei');
  rufe(['setzen', '--ziel', 'Z1', '--naechstes', 'N1'], k1, 'local_sitzung-a');
  assert.match(rufe(['zeigen', '--kurz'], k1, 'local_sitzung-b').text, /aus einer frueheren Sitzung/);
  assert.equal(rufe(['zeigen', '--kurz'], k2, 'local_sitzung-c').text, '');
});

test('im Hauptcheckout kommt ein fremder Stand nie ungefragt, nur eine Zeile', () => {
  const haupt = repo();
  const k1 = kopie(haupt, 'eins');
  rufe(['setzen', '--ziel', 'Geheimziel', '--naechstes', 'N1'], k1, 'local_sitzung-a');
  const r = rufe(['zeigen', '--kurz'], haupt, 'local_sitzung-x');
  assert.doesNotMatch(r.text, /Geheimziel/);
  assert.match(r.text, /1 laufende Auftragsstaende/);
  // Der eigene Stand einer Hauptcheckout-Sitzung kommt dagegen voll.
  rufe(['setzen', '--ziel', 'Eigenes', '--naechstes', 'N'], haupt, 'local_sitzung-x');
  assert.match(rufe(['zeigen', '--kurz'], haupt, 'local_sitzung-x').text, /Ziel: Eigenes/);
});

test('fertig und Verfall: danach bleibt der Sitzungsstart still', () => {
  const haupt = repo();
  const k = kopie(haupt, 'eins');
  rufe(['setzen', '--ziel', 'Z', '--naechstes', 'N'], k, 'local_sitzung-a');
  rufe(['fertig'], k, 'local_sitzung-a');
  assert.equal(rufe(['zeigen', '--kurz'], k, 'local_sitzung-a').text, '');
  rufe(['setzen', '--ziel', 'Alt', '--naechstes', 'N'], k, 'local_sitzung-a', new Date('2026-11-01T10:00:00Z'));
  assert.equal(rufe(['zeigen', '--kurz'], k, 'local_sitzung-a').text, '');
  assert.equal(frisch({ aktualisiert: '2026-12-04T09:00:00Z' }, Date.parse('2026-12-04T10:00:00Z')), true);
  assert.ok(VERFALL_TAGE >= 7);
});

test('uebernehmen holt einen Stand in die eigene Sitzung und gibt den alten ab', () => {
  const haupt = repo();
  const k1 = kopie(haupt, 'eins');
  rufe(['setzen', '--ziel', 'Z1', '--naechstes', 'N1', '--erledigt', 'a'], k1, 'local_sitzung-a');
  const r = rufe(['uebernehmen', 'local_sitzung-a'], haupt, 'local_sitzung-b');
  assert.match(r.text, /Ziel: Z1/);
  const liste = rufe(['liste'], haupt, 'local_sitzung-b').text;
  assert.match(liste, /local_sitzung-b/);
  assert.doesNotMatch(liste, /local_sitzung-a /);
  assert.throws(() => rufe(['uebernehmen', '../x'], haupt, 'local_sitzung-b'), /id aus/);
});

test('Fortsetzung unter neuer Sitzungskennung: nach fertig taucht der Vorgaenger nicht wieder auf', () => {
  const haupt = repo();
  const k = kopie(haupt, 'eins');
  rufe(['setzen', '--ziel', 'Z', '--naechstes', 'N', '--freigabe', 'alte Freigabe'], k, 'local_sitzung-a');
  rufe(['setzen', '--erledigt', 'weiter'], k, 'local_sitzung-b');
  assert.match(rufe(['zeigen', '--kurz'], k, 'local_sitzung-b').text, /Laufender Auftrag dieser Sitzung/);
  rufe(['fertig'], k, 'local_sitzung-b');
  assert.equal(rufe(['zeigen', '--kurz'], k, 'local_sitzung-b').text, '');
  assert.equal(rufe(['zeigen', '--kurz'], k, 'local_sitzung-c').text, '');
  assert.match(rufe(['liste'], k, 'local_sitzung-c').text, /Keine laufenden/);
});

test('uebernehmen in eine andere Arbeitskopie: dort wiederfindbar, in der Quelle nicht mehr', () => {
  const haupt = repo();
  const k1 = kopie(haupt, 'eins');
  const k2 = kopie(haupt, 'zwei');
  rufe(['setzen', '--ziel', 'Z1', '--naechstes', 'N1'], k1, 'local_sitzung-a');
  rufe(['uebernehmen', 'local_sitzung-a'], k2, 'local_sitzung-b');
  assert.match(rufe(['zeigen', '--kurz'], k2, 'local_sitzung-c').text, /Ziel: Z1/);
  assert.equal(rufe(['zeigen', '--kurz'], k1, 'local_sitzung-d').text, '');
});

test('uebernehmen der eigenen Kennung in einer anderen Arbeitskopie: der Stand zieht mit um', () => {
  const haupt = repo();
  const k1 = kopie(haupt, 'eins');
  const k2 = kopie(haupt, 'zwei');
  rufe(['setzen', '--ziel', 'Z1', '--naechstes', 'N1'], k1, 'local_sitzung-a');
  rufe(['uebernehmen', 'local_sitzung-a'], k2, 'local_sitzung-a');
  assert.match(rufe(['zeigen', '--kurz'], k2, 'local_sitzung-b').text, /Ziel: Z1/);
  assert.equal(rufe(['zeigen', '--kurz'], k1, 'local_sitzung-c').text, '');
});

test('ausserhalb eines Repositorys: --kurz bleibt still, sonst klare Meldung', () => {
  const leer = fs.mkdtempSync(path.join(os.tmpdir(), 'kein-repo-'));
  assert.equal(rufe(['zeigen', '--kurz'], leer, 'local_sitzung-a').code, 0);
  assert.throws(() => rufe(['liste'], leer, 'local_sitzung-a'), /Kein Git-Repository/);
});

test('text: Kurzfassung zeigt nur die letzten fuenf erledigten Punkte', () => {
  const stand = { ziel: 'Z', naechstes: 'N', aktualisiert: '2026-12-04T10:00:00.000Z', erledigt: ['1', '2', '3', '4', '5', '6', '7'], freigabe: [] };
  const kurz = text(stand, { kurz: true });
  assert.match(kurz, /Erledigt \(7\): \.\.\. die letzten 5/);
  assert.doesNotMatch(kurz, / {2}- 2\n/);
  assert.match(text(stand), / {2}- 1\n/);
});
