/**
 * Netzsperre fuer das Vorfuehrsystem der Ladenpost (`npm run -s ladenpost:vorfuehrung`).
 *
 * Muss der ERSTE Import sein: ESM fuehrt Importe der Reihe nach aus, alles danach laeuft schon gesperrt.
 * Ab hier kann dieser Prozess keine Verbindung nach aussen mehr aufbauen (kein IMAP, kein SMTP, kein HTTP, keine
 * Namensaufloesung) und keinen anderen Prozess starten (kein Claude, kein gh). Annehmen darf er Verbindungen weiter:
 * der Browser verbindet sich mit ihm, nicht umgekehrt.
 *
 * Damit ist ein echter Mailversand technisch ausgeschlossen, auch wenn spaeter jemand aus Versehen das echte Postfach
 * einhaengt: die Attrappe (ladenpost-vorfuehrung-daten.mjs) ist die erste Sicherung, diese Sperre die zweite.
 * Dazu kommt TP_PRIVAT_DIR auf einen frischen, leeren Wegwerfordner: jede Bibliothek, die ohne Ordner den privaten
 * Ordner sucht, landet dort statt bei den echten Zugangsdaten.
 */
import net from 'node:net';
import dgram from 'node:dgram';
import workerThreads from 'node:worker_threads';
import dns from 'node:dns';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

export const SPERRTEXT = 'Vorführung: keine Verbindung nach außen';

class Gesperrt extends Error {
  constructor(was) { super(`${SPERRTEXT} (${was})`); this.code = 'TP_VORFUEHRUNG_GESPERRT'; }
}

if (!globalThis.__tpVorfuehrungSperre) {
  // Jede ausgehende TCP-Verbindung (net.connect, tls.connect, http.request, fetch ueber undici) geht hier durch.
  net.Socket.prototype.connect = function gesperrt() { throw new Gesperrt('Netz'); };
  const ohneDns = () => { throw new Gesperrt('Namensauflösung'); };
  // server.listen('127.0.0.1') fragt dns.lookup nach der eigenen Adresse: eine reine IP-Adresse loest nichts auf.
  const lookupEcht = dns.lookup;
  for (const name of ['resolve', 'resolve4', 'resolve6', 'resolveMx', 'resolveAny', 'resolveTxt']) dns[name] = ohneDns;
  dns.lookup = function nurIp(host, ...rest) { if (net.isIP(String(host))) return lookupEcht.call(this, host, ...rest); return ohneDns(); };
  for (const name of Object.keys(dns.promises)) if (typeof dns.promises[name] === 'function' && /^(lookup|resolve)/.test(name)) dns.promises[name] = async () => ohneDns();
  // fetch() baut in Node eigene Sockets ueber undici; sicherheitshalber auch hier abweisen.
  globalThis.fetch = async () => { throw new Gesperrt('fetch'); };
  const ohneProzess = () => { throw new Gesperrt('Prozessstart'); };
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) childProcess[name] = ohneProzess;
  // Auch der Weg ueber die Klasse selbst (new ChildProcess().spawn(...)), ueber Threads und ueber UDP.
  childProcess.ChildProcess.prototype.spawn = ohneProzess;
  workerThreads.Worker = class GesperrterWorker { constructor() { throw new Gesperrt('Thread'); } };
  dgram.createSocket = () => { throw new Gesperrt('UDP'); };
  dgram.Socket.prototype.send = function ohneUdp() { throw new Gesperrt('UDP'); };
  // Eigene Resolver-Objekte (dns.Resolver, dns.promises.Resolver) fragen sonst an lookup vorbei.
  for (const Klasse of [dns.Resolver, dns.promises.Resolver]) {
    for (const name of Object.getOwnPropertyNames(Klasse.prototype)) if (/^(resolve|reverse)/.test(name)) Klasse.prototype[name] = Klasse === dns.Resolver ? ohneDns : async () => ohneDns();
  }
  for (const name of ['reverse', 'resolveCname', 'resolveNs', 'resolveSrv', 'resolvePtr', 'resolveNaptr', 'resolveSoa', 'resolveCaa']) if (typeof dns[name] === 'function') dns[name] = ohneDns;
  syncBuiltinESMExports();
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ladenpost-vorfuehrung-'));
  process.env.TP_PRIVAT_DIR = ordner;
  // Weitere Pfade, die Bibliotheken beim Laden aus dem echten Ordner lesen wuerden (Massteppich-Konfiguration).
  process.env.TP_MASSTEPICH_KONFIG = path.join(ordner, 'masstepich-konfig.json');
  delete process.env.TP_LIEFERANTEN_NAMEN;
  // Der Ordner haelt nur erfundene Daten dieses Prozesses: beim Beenden weg (Strg-C und kill beenden ueber process.exit).
  process.once('exit', () => { try { fs.rmSync(ordner, { recursive: true, force: true }); } catch { /* beim Beenden nicht mehr zu melden */ } });
  globalThis.__tpVorfuehrungSperre = { seit: new Date().toISOString(), privat: ordner };
}

/** Wird in der Vorfuehrung beim Start geprueft: laeuft sie ohne Sperre, startet sie nicht. */
export function sperreAktiv() {
  try { net.connect({ host: '192.0.2.1', port: 25 }); return false; } catch (e) { if (e?.code !== 'TP_VORFUEHRUNG_GESPERRT') return false; }
  try { childProcess.spawn('true'); return false; } catch (e) { if (e?.code !== 'TP_VORFUEHRUNG_GESPERRT') return false; }
  return true;
}

export const sperrOrdner = () => globalThis.__tpVorfuehrungSperre?.privat || null;
