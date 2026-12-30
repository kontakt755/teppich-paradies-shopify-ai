#!/usr/bin/env node
/**
 * Vorfuehrsystem der Ladenpost: `npm run -s ladenpost:vorfuehrung` (Port 8095, `-- --port 8096` fuer einen anderen).
 *
 * Ein eigenes, kleines Control Center nur mit der Ladenpost, auf erfundenen Beispielkunden. Zum Ausprobieren und
 * fuer die Schulung: alles darf geklickt werden, nichts verlaesst den Rechner.
 * - Kein echtes Postfach: Postfach, kontakt@, Kundenakte und Claude sind Attrappen (ladenpost-vorfuehrung-daten.mjs).
 * - Kein Weg nach aussen: die Netzsperre (ladenpost-vorfuehrung-sperre.mjs, erster Import) verbietet jede ausgehende
 *   Verbindung und jeden Prozessstart; ohne wirksame Sperre startet die Vorfuehrung nicht.
 * - Nur die Ladenpost: alle anderen Schnittstellen des Control Centers antworten mit 404. Nur 127.0.0.1.
 * - Oben steht immer "Vorführung – keine echten Mails" mit dem Knopf "Auf Anfang zurücksetzen".
 * Die Daten liegen in einem Wegwerfordner und verschwinden beim Beenden (Strg-C oder `kill <pid>`).
 */
import { sperreAktiv, sperrOrdner, SPERRTEXT } from './ladenpost-vorfuehrung-sperre.mjs';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError } from './dashboard-api.mjs';
import { baueVorfuehrung } from './ladenpost-vorfuehrung-daten.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HIER, '../docs/ai-dashboard');
export const STANDARD_PORT = 8095;
/** Ports des echten Betriebs (Control Center, Social-Zentrale): die Vorfuehrung darf sie nie belegen oder ueberlagern. */
export const BETRIEBS_PORTS = Object.freeze([8001, 8020]);
const VERSION = 'vorfuehrung';
const MAX_BODY = 24 * 1024 * 1024;
const TYPEN = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const KOEPFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };

/** Banner, Sprung auf #/post und Zuruecksetzen. Nur Tokens aus app.css, keine festen Farben. */
const VORFUEHRUNG_CSS = `
.tp-vorfuehrung{position:sticky;top:0;z-index:60;display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:8px 14px;background:var(--warn-soft);color:var(--text);border-bottom:2px solid var(--warn);font-size:var(--tp-fs-sm)}
.tp-vorfuehrung strong{font-size:var(--tp-fs-lg)}
.tp-vorfuehrung span{flex:1 1 220px;min-width:0}
body.tp-vorfuehrung-an #mainnav a:not([href="#/post"]),body.tp-vorfuehrung-an #tabbar,body.tp-vorfuehrung-an .kopf-start,body.tp-vorfuehrung-an a.btn[href="#/laden"],body.tp-vorfuehrung-an a[href^="#/kunden"]{display:none}
@media (max-width:600px){.tp-vorfuehrung{padding:6px 10px}.tp-vorfuehrung span{display:none}}
body.tp-vorfuehrung-an .post-spalte{scroll-margin-top:64px}
body.tp-vorfuehrung-an{--post-oben:54px}
`;
const VORFUEHRUNG_JS = `
(() => {
  const zuPost = () => { if (!location.hash.startsWith('#/post')) location.replace('#/post'); };
  zuPost();
  addEventListener('hashchange', zuPost);
  document.body.classList.add('tp-vorfuehrung-an');
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-vorfuehrung-zuruecksetzen]');
    if (!b) return;
    if (!confirm('Alles auf Anfang? Was Sie in der Vorführung geklickt und geschrieben haben, ist danach weg.')) return;
    b.disabled = true; b.textContent = 'Wird zurückgesetzt …';
    try { const r = await fetch('/api/vorfuehrung/zuruecksetzen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (!r.ok) throw new Error(); } catch { alert('Zurücksetzen hat nicht geklappt. Bitte die Vorführung neu starten.'); }
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('tp-post') || k.startsWith('tp-brief')) localStorage.removeItem(k); } catch {}
    location.reload();
  });
})();
`;
const BANNER = '<div class="tp-vorfuehrung" role="status"><strong>Vorführung – keine echten Mails</strong><span>Alle Kunden und Mails sind erfunden. Nichts verlässt diesen Rechner, gesendet wird nur zum Schein.</span><button type="button" class="btn btn-sm" data-vorfuehrung-zuruecksetzen>Auf Anfang zurücksetzen</button></div>';

/** index.html mit Banner, eigenem Stil und Skript; Dienstversion fest, damit nie "Neue Version verfügbar" erscheint. */
export function vorfuehrungsSeite(html) {
  return html
    .replace('__TP_DIENSTVERSION__', VERSION)
    .replace(/<title>[^<]*<\/title>/, '<title>Vorführung · Ladenpost</title>')
    .replace('</head>', '  <link rel="stylesheet" href="/vorfuehrung.css">\n</head>')
    .replace(/<body([^>]*)>/, `<body$1>\n${BANNER}`)
    .replace('</body>', '  <script src="/vorfuehrung.js" defer></script>\n</body>');
}

function sende(res, status, body, typ = 'application/json; charset=utf-8', mehr = {}) {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'Content-Type': typ, 'Cache-Control': 'no-store', ...KOEPFE, ...mehr });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function leseJson(req) {
  return new Promise((ja, nein) => {
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) { nein(new ApiError(415, 'Nur application/json')); return; }
    const teile = []; let groesse = 0;
    req.on('data', c => { groesse += c.length; if (groesse <= MAX_BODY) teile.push(c); });
    req.on('end', () => {
      if (groesse > MAX_BODY) { nein(new ApiError(413, 'Zu groß')); return; }
      try { ja(JSON.parse(Buffer.concat(teile).toString('utf8') || '{}')); } catch { nein(new ApiError(400, 'Ungültiges JSON')); }
    });
    req.on('error', nein);
  });
}

/** Nur Anfragen von dieser Seite selbst (ein fremder Reiter darf nichts ausloesen). */
function vonHier(req) {
  const herkunft = req.headers.origin;
  if (!herkunft) return true;
  try { return new URL(herkunft).host === req.headers.host; } catch { return false; }
}

/** Die Ladenpost-Pfade wie in serve-dashboard.mjs; nur diese und wenige harmlose Pfade gibt es hier. */
const LESEN = {
  'laden/post-ordner': (p) => p.ordner(),
  'laden/post-liste': (p, u) => p.liste({ ordner: u.searchParams.get('ordner') || '', q: u.searchParams.get('q') || '', nach: u.searchParams.get('nach') || '', ungelesen: u.searchParams.get('ungelesen') === '1' }),
  'laden/post-mail': (p, u) => p.mail({ id: u.searchParams.get('id') || '' }),
  'laden/post-kunde': (p, u) => p.kunde({ id: u.searchParams.get('id') || '' }),
  'laden/post-vorgaenge': (p) => p.vorgaenge(),
};
const SCHREIBEN = {
  'laden/post-vorgang': (p, b) => p.vorgang(b),
  'laden/post-schreibt': (p, b) => p.schreibt(b),
  'laden/post-senden': (p, b) => p.senden(b),
  'laden/post-verschieben': (p, b) => p.verschieben(b),
  'laden/post-gelesen': (p, b) => p.gelesen(b),
  'laden/post-entwurf': (p, b) => p.entwurf(b),
  'laden/post-baustein': (p, b) => p.baustein(b),
  'laden/post-abwesend': (p, b) => p.abwesenheit(b),
};
/** Abfragen, die jede Seite des Control Centers im Hintergrund stellt: hier immer leer (nur lesen, nie schreiben). */
const LEER = {
  'fehler/liste': { meldungen: [] },
  'einkauf/bestell-warten': { verfuegbar: true, faelle: [] },
  'aktualisierung/status': { laeuft: false, teile: {} },
};
export const ERLAUBTE_API = Object.freeze([...Object.keys(LESEN), ...Object.keys(SCHREIBEN), ...Object.keys(LEER), 'laden/post-anhang', 'capabilities', 'session', 'version', 'vorfuehrung', 'vorfuehrung/zuruecksetzen']);

/**
 * Startet die Vorfuehrung. `port` 0 = freier Port (Tests). Gibt { server, url, stoppe, stand } zurueck.
 */
export async function starteVorfuehrung({ port = STANDARD_PORT, kollegeMs = 20_000 } = {}) {
  if (!sperreAktiv()) throw new Error('Start verweigert: die Netzsperre der Vorführung greift nicht.');
  if (BETRIEBS_PORTS.includes(Number(port))) throw new Error(`Start verweigert: Port ${port} gehört dem echten Betrieb. Bitte einen anderen Port wählen (Standard ${STANDARD_PORT}).`);
  const wurzel = sperrOrdner();
  let lauf = 0;
  let aktuell = null;
  let bereit = null;
  async function aufbauen() {
    aktuell?.s.leben?.();
    if (aktuell) fs.rmSync(aktuell.dir, { recursive: true, force: true });
    lauf += 1;
    const dir = path.join(wurzel, `lauf-${lauf}`);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const s = await baueVorfuehrung({ dir, kollegeMs });
    aktuell = { dir, s, seit: new Date().toISOString() };
    return aktuell;
  }
  bereit = aufbauen();
  await bereit;

  async function api(req, res, pfad, url) {
    const name = pfad.slice('/api/'.length);
    if (name === 'session') return sende(res, 200, { required: false, authenticated: true, benutzer: null });
    if (name === 'capabilities') return sende(res, 200, { mode: 'local', user: null, actions: false, sync: false, agentRuns: false, activity: false, dashboards: {}, vorfuehrung: true });
    if (name === 'version') return sende(res, 200, { version: VERSION });
    if (req.method === 'GET' && LEER[name]) return sende(res, 200, LEER[name]);
    if (req.method === 'POST' && !vonHier(req)) return sende(res, 403, { error: 'Nur von dieser Seite aus.' });
    const { s } = await bereit;
    try {
      if (name === 'vorfuehrung') return sende(res, 200, { vorfuehrung: true, seit: aktuell.seit, netzsperre: sperreAktiv(), gesendet: s.zugestellt.length });
      if (name === 'vorfuehrung/zuruecksetzen' && req.method === 'POST') { bereit = aufbauen(); await bereit; return sende(res, 200, { ok: true, seit: aktuell.seit }); }
      if (name === 'laden/post-anhang') {
        const d = await s.post.anhang({ id: url.searchParams.get('id') || '', teil: url.searchParams.get('teil') || '' });
        // inline: PDF und Bilder oeffnen im Browser (Vorschau), alles andere wird heruntergeladen.
        const zeigen = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(d.typ);
        return sende(res, 200, d.inhalt, zeigen ? d.typ : 'application/octet-stream', { 'Content-Disposition': `${zeigen ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.name)}`, 'Content-Security-Policy': 'sandbox' });
      }
      if (req.method === 'GET' && LESEN[name]) return sende(res, 200, await LESEN[name](s.post, url));
      if (req.method === 'POST' && SCHREIBEN[name]) return sende(res, 200, await SCHREIBEN[name](s.post, await leseJson(req)));
      return sende(res, 404, { error: 'In der Vorführung gibt es nur die Ladenpost.' });
    } catch (e) {
      if (e instanceof ApiError) return sende(res, e.status, { error: e.message, ...e.extra });
      return sende(res, 500, { error: 'Das hat in der Vorführung nicht geklappt. Bitte „Auf Anfang zurücksetzen“.', technisch: String(e?.message || e).split('\n')[0].slice(0, 300) });
    }
  }

  async function statisch(res, pfad) {
    if (pfad === '/vorfuehrung.css') return sende(res, 200, VORFUEHRUNG_CSS, TYPEN['.css']);
    if (pfad === '/vorfuehrung.js') return sende(res, 200, VORFUEHRUNG_JS, TYPEN['.js']);
    if (pfad === '/issues.json') return sende(res, 200, { schema: 2, generated_at: new Date().toISOString(), count: 0, issues: [] });
    const rel = path.normalize(pfad === '/' ? '/index.html' : pfad).replace(/^(\.\.[/\\])+/, '');
    const datei = path.join(ROOT, rel);
    if (!datei.startsWith(ROOT + path.sep)) return sende(res, 403, '403', 'text/plain; charset=utf-8');
    try {
      const roh = fs.readFileSync(datei);
      return sende(res, 200, datei === path.join(ROOT, 'index.html') ? vorfuehrungsSeite(roh.toString('utf8')) : roh, TYPEN[path.extname(datei)] || 'application/octet-stream');
    } catch { return sende(res, 404, '404 - nicht gefunden', 'text/plain; charset=utf-8'); }
  }

  const server = createServer((req, res) => {
    let url;
    try { url = new URL(req.url || '/', 'http://127.0.0.1'); } catch { sende(res, 400, 'Ungültig', 'text/plain; charset=utf-8'); return; }
    let pfad;
    try { pfad = decodeURIComponent(url.pathname); } catch { pfad = '/'; }
    const arbeit = pfad.startsWith('/api/') ? api(req, res, pfad, url) : statisch(res, pfad);
    Promise.resolve(arbeit).catch(e => sende(res, 500, { error: 'Unerwarteter Fehler', technisch: String(e?.message || e).slice(0, 200) }));
  });
  await new Promise((ja, nein) => {
    server.once('error', e => { aktuell?.s.leben?.(); nein(e?.code === 'EADDRINUSE' ? new Error(`Start verweigert: Port ${port} ist schon belegt. Läuft die Vorführung schon? Sonst einen anderen Port wählen: npm run -s ladenpost:vorfuehrung -- --port 8096`) : e); });
    server.listen(port, '127.0.0.1', ja);
  });
  const url = `http://localhost:${server.address().port}`;
  const stoppe = () => new Promise(ja => { aktuell?.s.leben?.(); server.close(() => ja()); server.closeAllConnections?.(); });
  return { server, url, stoppe, stand: () => aktuell };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port');
  const port = Number(i > 0 ? process.argv[i + 1] : process.env.TP_VORFUEHRUNG_PORT || STANDARD_PORT);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => process.exit(0));
  starteVorfuehrung({ port, kollegeMs: Number(process.env.TP_VORFUEHRUNG_KOLLEGE_MS || 20_000) }).then(({ url, stand }) => {
    const n = stand().s.mails.size;
    console.log(`Ladenpost-Vorführung: ${url}/#/post`);
    console.log(`Netzsperre aktiv (${SPERRTEXT}). ${n} erfundene Mails. Beenden: Strg-C oder kill ${process.pid}`);
  }).catch(e => { console.error(`[vorfuehrung] ${e.message}`); process.exit(1); });
}
