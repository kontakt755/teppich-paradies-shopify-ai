/**
 * Kein Test spricht einen echten Server an: ausgehende Verbindungen gehen nur an den eigenen Rechner.
 *
 * Anlass (24.12.2026): Ein Probeskript drueckte den Entwurf-Knopf ohne ersetztes Postfach, und beim echten Mailserver
 * kam ein Anmeldeversuch mit einem erfundenen Konto an. Wer einen Ersatz vergisst, bekommt jetzt einen Abbruch.
 *
 * `scripts/test-temp.mjs --test` laedt diese Datei in jeden Testprozess und dessen Kindprozesse. Fuer einzeln gestartete
 * Tests (`node --test datei`) steht sie als erster Import in _testumgebung.mjs bzw. in der Testdatei.
 */
import net from 'node:net';

const LOKAL = /^(?:localhost|127(?:\.\d{1,3}){3}|::1|0:0:0:0:0:0:0:1|::ffff:127(?:\.\d{1,3}){3}|0\.0\.0\.0|::)$/i;

/** Ziel aus den Aufrufformen von Socket.connect: (optionen), (port, host), (pfad) oder das intern normalisierte Feld. */
function ziel(args) {
  const [a, b] = Array.isArray(args[0]) ? args[0] : args;
  if (a && typeof a === 'object') return a.path ? null : String(a.host ?? 'localhost');
  if (typeof a === 'string' && !/^\d+$/.test(a)) return null; // Socket-Datei
  return typeof b === 'string' ? b : 'localhost';
}

if (!globalThis.__tpTestKeinNetz) {
  globalThis.__tpTestKeinNetz = true;
  // net.connect, tls.connect, http(s).request und fetch gehen alle hier durch, auch vor der Namensaufloesung.
  const echt = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function nurLokal(...args) {
    const host = ziel(args);
    if (host !== null && !LOKAL.test(host.replace(/^\[|\]$/g, ''))) {
      throw Object.assign(new Error(`Test ohne Netz: Verbindung zu ${host} abgebrochen – Ersatz (Attrappe) übergeben`), { code: 'TP_TEST_OHNE_NETZ' });
    }
    return echt.apply(this, args);
  };
}
