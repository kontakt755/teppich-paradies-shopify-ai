/**
 * Mac-Dienst fuer die Routinelaeufe (Inhaber 2026-10-26): was frueher als geplante
 * Aufgabe der Claude-App lief und dort bei jedem Start rund 105k Tokens Kontext kostete,
 * laeuft jetzt per launchd. Ein Skript prueft zuerst ohne KI, Claude startet nur bei
 * echter Arbeit - per `claude -p` mit Abo-Anmeldung, Opus und fester Werkzeugliste.
 *
 * Hier steht nur Logik ohne Seiteneffekte nach aussen (Zeitfenster, Vorpruefung,
 * Werkzeuglisten, Prompt-Kopf, Statusdateien, Sperre, Datenstand); die Laeufe selbst stehen
 * in operations/scripts/claude-lauf.mjs und operations/scripts/datenstand-pruefen.mjs, die
 * Wache (PreToolUse-Hook) in operations/lib/routine-wache.mjs.
 *
 * Privat (nie im Repository): die Auftragstexte unter $TP_PRIVAT_DIR/routinen/auftraege/
 * (einmalig aus den App-Aufgaben kopiert; enthalten u. a. die Werkbank-Adresse) und alles
 * andere unter $TP_PRIVAT_DIR/routinen/ (Status, Protokolle, Arbeitsordner mit Mail-Inhalten).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerlauf } from './leerlauf.mjs';

export const STANDARD_PRIVAT_DIR = path.join(os.homedir(), 'teppich-paradies-analyse');

export function privatDir(env = process.env) {
  return env.TP_PRIVAT_DIR || STANDARD_PRIVAT_DIR;
}

/** Dienst-Checkout des Control Centers (Zweig dashboard-betrieb). */
export function dienstDir(env = process.env) {
  return env.TP_DIENST_DIR || path.join(os.homedir(), 'tp-dashboard');
}

export function routinenDir(privat = privatDir()) {
  return path.join(privat, 'routinen');
}

/**
 * Auftragstexte: private Kopien der App-Aufgaben (`dienste-einrichten.sh --routinen` kopiert
 * ~/.claude/scheduled-tasks/<aufgabe>/SKILL.md einmalig hierher). Der Dienst liest nur diese
 * Kopie - eine spaeter geaenderte oder pausierte App-Aufgabe aendert den Dienst nicht.
 */
export function auftragPfad(privat, aufgabe) {
  return path.join(routinenDir(privat), 'auftraege', `${aufgabe}.md`);
}

export const LAUNCH_AGENTS_DIR = path.join(os.homedir(), 'Library', 'LaunchAgents');

// --- Zeit ----------------------------------------------------------------

const WOCHENTAG = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const BERLIN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Wochentag (Mo = 1), Stunde, Minute und Datum in Europe/Berlin - unabhaengig von der Zeitzone des Prozesses. */
export function berlinZeit(jetzt = new Date()) {
  const teile = Object.fromEntries(BERLIN.formatToParts(jetzt).map(t => [t.type, t.value]));
  return {
    wochentag: WOCHENTAG[teile.weekday],
    stunde: Number(teile.hour),
    minute: Number(teile.minute),
    datum: `${teile.year}-${teile.month}-${teile.day}`,
  };
}

/** Mo-Sa 7-19 Uhr (die Stunde 19 zaehlt mit, wie bei den bisherigen App-Aufgaben `0 7-19 * * 1-6`). */
export const ARBEITSZEIT = Object.freeze({ tage: [1, 2, 3, 4, 5, 6], von: 7, bis: 19 });

export function imFenster(jetzt = new Date(), fenster = ARBEITSZEIT) {
  const z = berlinZeit(jetzt);
  return fenster.tage.includes(z.wochentag) && z.stunde >= fenster.von && z.stunde <= fenster.bis;
}

/**
 * Minuten zwischen `von` und `bis`, die im Zeitfenster liegen (ohne Fenster: alle). In
 * 5-Minuten-Schritten; hoert auf, sobald `grenze` ueberschritten ist (die Stumm-Pruefung
 * braucht nur "mehr als"), und rechnet hoechstens 30 Tage.
 */
export function fensterMinuten(von, bis, fenster = ARBEITSZEIT, grenze = Infinity) {
  const a = new Date(von).getTime();
  const b = new Date(bis).getTime();
  if (!(b > a)) return 0;
  if (!fenster) return (b - a) / 60_000;
  const SCHRITT = 5 * 60_000;
  let summe = 0;
  for (let t = a, n = 0; t < b && n < 8640; t += SCHRITT, n += 1) {
    if (imFenster(new Date(t), fenster)) summe += Math.min(SCHRITT, b - t) / 60_000;
    if (summe > grenze) break;
  }
  return summe;
}

// --- Laeufe und Werkzeuglisten ---------------------------------------------

/**
 * Gmail heisst in `claude -p` mcp__claude_ai_Gmail__* (in der App anders, deshalb steht der
 * Name hier und im Prompt-Kopf, nicht in den Auftragstexten). Freigegeben sind nur die drei
 * lesenden Werkzeuge; alle schreibenden sind zusaetzlich ausdruecklich gesperrt - eine Sperre
 * schlaegt jede Freigabe, auch eine aus ~/.claude/settings.json. Die Wache laesst ohnehin nur
 * die drei lesenden durch.
 */
export const GMAIL_PREFIX = 'mcp__claude_ai_Gmail__';
export const GMAIL_LESEN = Object.freeze(['search_threads', 'get_thread', 'get_message'].map(n => GMAIL_PREFIX + n));
export const GMAIL_SCHREIBEN = Object.freeze([
  'send_message', 'reply', 'forward', 'create_draft', 'update_draft', 'delete_draft',
  'trash_message', 'trash_thread', 'untrash_message', 'untrash_thread',
  'label_message', 'label_thread', 'unlabel_message', 'unlabel_thread', 'update_message_labels',
  'create_label', 'update_label', 'delete_label',
  'mark_message_spam', 'mark_thread_spam', 'unmark_message_spam', 'unmark_thread_spam',
  'apply_sensitive_message_label', 'apply_sensitive_thread_label',
].map(n => GMAIL_PREFIX + n));

/**
 * Der Lauf "postfach-entwuerfe" darf als einziger zusaetzlich Entwuerfe anlegen und Labels einer
 * festen Liste setzen. create_draft kann nicht senden; `reply` wuerde sofort senden und bleibt
 * gesperrt - am Verlauf haengt der Entwurf ueber create_draft mit replyToMessageId.
 */
export const GMAIL_ENTWURF = GMAIL_PREFIX + 'create_draft';
export const GMAIL_LABEL_SETZEN = GMAIL_PREFIX + 'label_thread';
export const GMAIL_ENTWUERFE_LESEN = Object.freeze([...GMAIL_LESEN, GMAIL_PREFIX + 'list_drafts']);

/**
 * Die einzigen Labels, die der Lauf setzen darf. Die Gmail-Kennungen dazu stehen privat in
 * $TP_PRIVAT_DIR/routinen/postfach-entwuerfe/labels.json ({ "<Name>": "Label_…" }); die Wache
 * prueft gegen diese Zuordnung, Systemlabels (TRASH, SPAM, INBOX …) kommen nie hinein.
 */
export const ENTWUERFE_LABEL_DRINGEND = '90 Bearbeitung/KI/Dringend';
export const ENTWUERFE_LABEL_ENTWURF = '90 Bearbeitung/KI/Antwort prüfen';
export const ENTWUERFE_LABELS = Object.freeze([ENTWUERFE_LABEL_DRINGEND, ENTWUERFE_LABEL_ENTWURF]);
/**
 * Nie setzen, auch nicht bei falscher labels.json: aus "Auftrag" legt die Monteur-App sofort einen
 * Auftrag an, "Auftrag übernommen" gehoert ihr. Kennungen aus list_labels (03.11.2026).
 */
export const ENTWUERFE_LABELS_NIE = Object.freeze(['Label_93', 'Label_94']);
/** Hoechstens so viele Verlaeufe je Lauf; der Rest bleibt unbekannt und kommt im naechsten Takt. */
export const ENTWUERFE_MAX_VERLAEUFE = 15;

export function entwuerfeOrdner(privat) {
  return path.join(routinenDir(privat), 'postfach-entwuerfe');
}

/** Lauf-Definition fuer die Entwuerfe ohne Gmail-Konnektor (w-698); kein eigener Dienst. */
export const ENTWUERFE_LOKAL = 'postfach-entwuerfe-lokal';

/**
 * Schalter fuer den Weg ohne Konnektor: An ist er, solange diese Datei existiert. Loeschen schaltet
 * beim naechsten Takt zurueck auf den Gmail-Weg. TP_ENTWUERFE_LOKAL=an|aus geht vor.
 */
export function entwuerfeLokalPfad(privat) {
  return path.join(entwuerfeOrdner(privat), 'lokal-an');
}

export function entwuerfeLokalAn(privat, env = {}) {
  const wert = String(env.TP_ENTWUERFE_LOKAL || '').toLowerCase();
  if (wert === 'aus') return false;
  if (wert === 'an') return true;
  return fs.existsSync(entwuerfeLokalPfad(privat));
}

/** Bremse: Solange diese Datei existiert, wird der Lauf uebersprungen (Rueckfall bei Ausfaellen). */
export function entwuerfeBremsePfad(privat) {
  return path.join(entwuerfeOrdner(privat), 'aus');
}

/** Name -> Kennung aus labels.json, nur die festen Namen und nur Benutzerlabels; sonst {}. */
export function entwuerfeLabels(privat) {
  let roh;
  try { roh = JSON.parse(fs.readFileSync(path.join(entwuerfeOrdner(privat), 'labels.json'), 'utf8')); } catch { return {}; }
  const aus = {};
  for (const name of ENTWUERFE_LABELS) if (/^Label_\d+$/.test(String(roh?.[name]))) aus[name] = roh[name];
  return aus;
}

/** Was in keinem Lauf vorkommt - Schutz zusaetzlich zu dontAsk und Wache, falls eine Einstellung es doch freigibt. */
const IMMER_GESPERRT = Object.freeze([
  'Bash(git *)', 'Bash(gh *)', 'Bash(shopify *)', 'Bash(curl *)', 'Bash(rm *)', 'Bash(launchctl *)',
  // Lesende Befehle, die Claude Code im Arbeitsverzeichnis sonst ohne Freigabe ausfuehrt
  // (dort liegt .env.local mit den Shopify-Zugangsdaten).
  'Bash(cat *)', 'Bash(head *)', 'Bash(tail *)', 'Bash(less *)', 'Bash(grep *)', 'Bash(env *)', 'Bash(printenv *)',
  'Read(//**/.env*)',
  'WebFetch', 'WebSearch', 'Edit(//**/.claude/**)', 'mcp__claude_ai_Shopify',
]);

/** Absoluter Pfad als Regelmuster (`//` = absolut, siehe Claude-Code-Berechtigungen). */
const absolut = p => `/${p.replace(/\/+$/, '')}`;

/** Puffer ueber dem Zeitlimit, bis eine Sperre als verwaist gilt (Vorpruefung, Gegenprobe, Aufraeumen). */
export const SPERRE_PUFFER_MIN = 10;

/**
 * Dieselben freien Fragen ohne Gmail-Konnektor (w-684); kein eigener Dienst. claude-lauf.mjs nimmt ihn, wenn die
 * Gmail-Werkzeuge beim Start fehlen. TP_FRAGE_LOKAL=an nimmt ihn immer, =aus nie.
 */
export const FRAGE_LOKAL = 'sekretaer-frage-lokal';

export function frageLokalModus(env = {}) {
  const wert = String(env.TP_FRAGE_LOKAL || '').toLowerCase();
  return ['an', 'aus'].includes(wert) ? wert : 'ersatz';
}

/** Hoechstens so viele Entwuerfe je Lauf der Sekretaer-Fragen (Wache). */
export const FRAGE_ENTWUERFE_MAX = 3;

/**
 * Was der Lauf `sekretaer-frage` lesen darf (relativ zu $TP_PRIVAT_DIR). Die Wache prueft dieselbe Liste
 * (routine-wache.mjs, frageLesbar); nie dabei: sekretaer/telegram.json, Zugangs- und Passwortdateien.
 */
export const FRAGE_LESEN_FREIGABEN = Object.freeze([
  'lexikon/produkte.json', 'lieferanten/stammdaten.json', 'bestelluebersicht/orders.json',
  'auftragsstatus.json', 'auftragsverlauf.json', 'sekretaer/*.json', 'sekretaer/fragen/*.json', 'sekretaer/notizen/notizbuch.json', 'sekretaer/lernen/postfach.json',
  'sekretaer/dateien/*', 'belege-archiv/sekretaer/index.json',
]);

// Was beide Wege der freien Fragen (mit und ohne Gmail-Konnektor) gemeinsam haben.
const frageBash = dienst => [
  `Bash(cd ${dienst})`,
  'Bash(node operations/scripts/sekretaer-antwort.mjs offen)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs antworten *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs aufgabe *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs verschieben *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs zurueck *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs lernen *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs ablegen *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs abhaken *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs mail *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs weiterleiten *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs vorschlag *)',
  'Bash(node operations/scripts/sekretaer-antwort.mjs nachliefern *)',
  'Bash(date -u *)',
  'Bash(jq *)',
];
const frageSperren = privat => [
  `Read(${absolut(path.join(privat, 'sekretaer', 'telegram.json'))})`, `Read(${absolut(privat)}/**/*zugang*)`, `Read(${absolut(privat)}/**/*passwort*)`,
];
const frageOrdner = ({ arbeit, privat }) => [arbeit, ...['lexikon', 'lieferanten', 'bestelluebersicht', 'sekretaer'].map(d => path.join(privat, d))];
const frageLeseZeile = privat => `Du darfst nur diese Dateien lesen (Read oder jq), relativ zum privaten Ordner${privat ? ` ${privat}` : ''}: ${FRAGE_LESEN_FREIGABEN.join(', ')}; die Wache lehnt jede andere ab.`;
const frageAntwortZeile = (arbeit, zusatz = '') => `Antworten und Aufgaben gehen nur über \`node operations/scripts/sekretaer-antwort.mjs …\` (offen | antworten --id <Kennung> --datei <Datei> | aufgabe --datei <Datei> | verschieben --verlauf <IDs> [--ablage <Ablage>] | zurueck --verlauf <IDs> [--ablage <Ablage>] | lernen --datei <Datei> | ablegen --id <Kennung> --art <Art> [--bezug <Nr./Name>] [--notiz <Text>] | abhaken --id <Kennung> --bestellung <Nr.> --aktion <Aktion> | mail --id <Kennung> --datei <Datei> (--antwort-auf <Gmail-ID> | --bestellung <Nr.> | --ersetzt <M-Nr.>) | weiterleiten --id <Kennung> --mail <Gmail-ID> | vorschlag --nr <M-Nr.> | nachliefern --id <Kennung> --bestellung <Nr.>); die Textdatei liegt im Arbeitsordner${arbeit ? ` ${arbeit}` : ''} (Write).${zusatz}`;

/**
 * Die Laeufe. `teile` sind getrennte `claude -p`-Aufrufe in einem launchd-Lauf: ein Fehler
 * im ersten verhindert den zweiten nicht, und der zweite schleppt die Mail-Inhalte des ersten
 * nicht im Kontext mit. Gleicher System-Prompt -> der zweite Start liest ihn aus dem Cache.
 *
 * `werkzeuge` geht an `--tools`; `pflicht` muss im init-Ereignis von `claude -p` stehen, sonst
 * bricht der Lauf sofort ab (art "werkzeug-fehlt"); `erlaubt` ist die Liste der Wache
 * (PreToolUse-Hook): jeder andere Werkzeugname wird abgelehnt, auch wenn eine Einstellung ihn
 * freigibt.
 */
export const LAEUFE = Object.freeze({
  fehlermeldungen: {
    titel: 'Fehlermeldungen → Werkbank',
    label: 'net.teppich-paradies.fehler-vorpruefung',
    fenster: ARBEITSZEIT,
    zeitlimitMin: 15,
    // --restricted: ignoriert ~/.claude/settings.json und die Projekteinstellungen (dort ist
    // u. a. "Bash" ganz freigegeben) samt deren Hooks; --settings (die Wache) gilt weiter.
    // --strict-mcp-config ohne --mcp-config: keine MCP-Server (--restricted allein laesst sie zu).
    // Artifact/ArtifactData sind eingebaut, aber nur mit CLAUDE_CODE_ENTRYPOINT=claude-desktop
    // (claude-lauf.mjs setzt es); ArtifactData erscheint nur, wenn Artifact auch in --tools steht.
    modus: ['--restricted', '--strict-mcp-config'],
    teile: [{ id: 'fehlermeldungen', aufgabe: 'fehlermeldungen-werkbank', titel: 'Fehlermeldungen → Werkbank' }],
    werkzeuge: ['Bash', 'ToolSearch', 'Artifact', 'ArtifactData'],
    pflicht: ['Bash', 'ToolSearch', 'Artifact', 'ArtifactData'],
    erlaubt: ['Bash', 'ToolSearch', 'Artifact', 'ArtifactData'],
    freigaben: ({ dienst, arbeit, privat }) => [
      `Bash(cd ${dienst})`,
      'Bash(npm run -s fehler -- abgleich)',
      'Bash(npm run -s fehler -- uebernommen *)',
      'Bash(npm run -s fehler -- werkbank-stand *)',
      'Bash(npm run -s fehler -- verworfen *)',
      'Bash(date -u *)',
      'ArtifactData',
      'Artifact',
      // out_dir der Werkbank-Abfrage (Schritt 3) und die Bildschirmfotos (Schritt 2c).
      `Edit(${absolut(arbeit)}/**)`,
      `Read(${absolut(path.join(privat, 'fehlermeldungen'))}/**)`,
    ],
    sperren: ({ dienst }) => [...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`, 'ArtifactComments', 'Bash(npm run -s fehler -- behoben *)'],
    zusatzOrdner: ({ arbeit, privat }) => [arbeit, path.join(privat, 'fehlermeldungen')],
    kopfZeilen: () => [
      'Werkbank-Werkzeuge: per ToolSearch „select:ArtifactData,Artifact“ laden.',
      'ArtifactData-Abfrage (query/get): out_dir immer im Arbeitsordner oben (z. B. <Arbeitsordner>/werkbank-<JETZT>), nie in dein Scratchpad – dort lehnt die Wache sie ab.',
    ],
  },
  postfach: {
    titel: 'Postfach (Lieferbelege, Service-Anfragen)',
    label: 'net.teppich-paradies.postfach',
    fenster: ARBEITSZEIT,
    zeitlimitMin: 20,
    // Vor Claude, unter derselben Sperre (sperrAlterMs): je Teil Holen ohne KI (bis 15 Min.), einmal die
    // Werkzeugprobe (bis rund 7 Min.) und die IMAP-Schritte (Vorpruefung, Muster-Absagen, Laufzettel).
    vorlaufMin: 40,
    // Nur die Benutzereinstellungen: dort haengen die claude.ai-Konnektoren (Gmail). Die
    // Projekteinstellungen des Dienst-Checkouts (Bash ganz frei) bleiben aussen vor. Was die
    // Benutzereinstellungen sonst freigeben, faengt die Wache ab.
    modus: ['--setting-sources', 'user'],
    // Die Benutzereinstellungen bringen alle MCP-Server des Kontos mit (28.10.: 304 Werkzeuge
    // von 8 Servern, Gmail davon 6). --strict-mcp-config entfernt auch die claude.ai-Konnektoren
    // samt Gmail; deshalb sperrt der Lauf alle anderen Server einzeln (mcpSperren), deren Namen
    // eine Werkzeugprobe vor dem Start liefert. Gemessen: 29.472 statt 20.391 Tokens Kontext je Runde.
    nurMcp: ['claude.ai Gmail'],
    teile: [
      { id: 'lieferbelege', aufgabe: 'lieferbelege-postfach', titel: 'Lieferbelege aus dem Postfach' },
      { id: 'serviceanfragen', aufgabe: 'serviceanfragen-postfach', titel: 'Service-Anfragen aus dem Postfach' },
    ],
    // ToolSearch muss dabei sein: ohne ihn laedt Claude die Schemata aller MCP-Werkzeuge
    // sofort (gemessen ~240k statt ~20k Tokens je Anfrage).
    werkzeuge: ['Bash', 'Read', 'Write', 'ToolSearch'],
    pflicht: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_LESEN],
    erlaubt: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_LESEN],
    freigaben: ({ dienst, arbeit }) => [
      `Bash(cd ${dienst})`,
      'Bash(npm run -s belege -- bekannt)',
      'Bash(npm run -s belege -- uebernehmen *)',
      'Bash(npm run -s service -- bekannt)',
      'Bash(npm run -s service -- uebernehmen *)',
      'Bash(date -u *)',
      'Bash(jq *)',
      ...GMAIL_LESEN,
      `Edit(${absolut(arbeit)}/**)`,
    ],
    sperren: ({ dienst }) => [
      ...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`, ...GMAIL_SCHREIBEN,
      // ~/.claude/settings.json gibt "npm run -s fehler -- *" und ArtifactData frei - hier nicht.
      'Bash(npm run -s fehler *)', 'Artifact', 'ArtifactData', 'ArtifactComments',
    ],
    zusatzOrdner: ({ arbeit }) => [arbeit],
    kopfZeilen: () => [
      `Gmail-Werkzeuge heißen hier ${GMAIL_LESEN.join(', ')} (per ToolSearch „select:${GMAIL_LESEN.join(',')}“ laden). Alle anderen Gmail-Werkzeuge sind gesperrt.`,
      'Die Zwischendatei NICHT selbst löschen (Schritt „rm …“ entfällt): der Dienst leert den Arbeitsordner nach dem Lauf.',
    ],
  },
  'postfach-entwuerfe': {
    titel: 'Postfach: Einordnung und Antwort-Entwürfe',
    label: 'net.teppich-paradies.postfach-entwuerfe',
    fenster: ARBEITSZEIT,
    zeitlimitMin: 20,
    // Vor Claude, unter derselben Sperre: IMAP-Sammeln (bis 10 Min.) und Werkzeugprobe.
    vorlaufMin: 15,
    // Wie der Postfach-Lauf: nur die Benutzereinstellungen (Gmail-Konnektor), fremde MCP-Server gesperrt.
    modus: ['--setting-sources', 'user'],
    nurMcp: ['claude.ai Gmail'],
    teile: [{ id: 'postfach-entwuerfe', aufgabe: 'postfach-entwuerfe', titel: 'Postfach: Einordnung und Antwort-Entwürfe' }],
    werkzeuge: ['Bash', 'Read', 'Write', 'ToolSearch'],
    pflicht: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN],
    erlaubt: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN],
    freigaben: ({ dienst, arbeit }) => [
      `Bash(cd ${dienst})`,
      'Bash(npm run -s entwuerfe -- bekannt)',
      'Bash(npm run -s entwuerfe -- uebernehmen *)',
      'Bash(date -u *)',
      'Bash(jq *)',
      ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN,
      `Edit(${absolut(arbeit)}/**)`,
    ],
    sperren: ({ dienst }) => [
      ...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`,
      ...GMAIL_SCHREIBEN.filter(n => n !== GMAIL_ENTWURF && n !== GMAIL_LABEL_SETZEN),
      'Bash(npm run -s fehler *)', 'Artifact', 'ArtifactData', 'ArtifactComments',
    ],
    zusatzOrdner: ({ arbeit }) => [arbeit],
    kopfZeilen: ({ privat } = {}) => {
      const labels = privat ? entwuerfeLabels(privat) : {};
      const namen = [...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN];
      return [
        `Gmail-Werkzeuge heißen hier ${namen.join(', ')} (per ToolSearch „select:${namen.join(',')}“ laden). Alle anderen Gmail-Werkzeuge sind gesperrt. Es gibt in diesem Lauf keinen Weg zu senden.`,
        `Label-Kennungen für label_thread: ${ENTWUERFE_LABELS.map(n => `„${n}“ = ${labels[n] || 'FEHLT'}`).join(' · ')}. Andere Labels lehnt die Wache ab.`,
        `Höchstens ${ENTWUERFE_MAX_VERLAEUFE} Verläufe je Lauf; was übrig bleibt, nicht übernehmen – es kommt im nächsten Lauf wieder.`,
        'Bash nur als einzelner Befehl ohne Pipe, Umleitung (>), jq, grep oder Ersetzung; mit && verbundene einfache Befehle gehen. `npm run -s entwuerfe -- bekannt` direkt ausführen und die Ausgabe lesen, nie in eine Datei umleiten. Ist ein Gmail-Ergebnis zu groß und liegt in einer Datei, diese nur mit Read lesen (bei Bedarf in Teilen), nicht mit jq filtern. Schreiben nur in den Arbeitsordner, nie ins Scratchpad.',
        'Die Zwischendatei NICHT selbst löschen: der Dienst leert den Arbeitsordner nach dem Lauf.',
      ];
    },
  },
  /**
   * Antwort-Entwuerfe ohne claude.ai-Konnektor (w-698): derselbe Dienst wie postfach-entwuerfe, aber
   * Claude bekommt die Mails als Dateien im Arbeitsordner und schreibt nur seine Entscheidungen dorthin.
   * Kein MCP, kein Bash, kein Gmail: lesen, pruefen, ablegen und labeln macht das Skript
   * (lib/entwuerfe-lokal.mjs). `intern`: nicht als eigener Lauf startbar.
   */
  [ENTWUERFE_LOKAL]: {
    titel: 'Postfach: Einordnung und Antwort-Entwürfe',
    label: 'net.teppich-paradies.postfach-entwuerfe',
    intern: true,
    fenster: ARBEITSZEIT,
    zeitlimitMin: 20,
    modus: ['--restricted', '--strict-mcp-config'],
    teile: [{ id: 'postfach-entwuerfe', aufgabe: ENTWUERFE_LOKAL, titel: 'Postfach: Einordnung und Antwort-Entwürfe' }],
    werkzeuge: ['Read', 'Write'],
    pflicht: ['Read', 'Write'],
    erlaubt: ['Read', 'Write'],
    freigaben: ({ arbeit }) => [`Read(${absolut(arbeit)}/**)`, `Edit(${absolut(arbeit)}/**)`],
    sperren: ({ dienst }) => [
      ...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`, ...GMAIL_SCHREIBEN,
      'Bash', 'Artifact', 'ArtifactData', 'ArtifactComments',
    ],
    zusatzOrdner: ({ arbeit }) => [arbeit],
    kopfZeilen: ({ arbeit } = {}) => [
      'Du hast nur Read und Write, beide nur im Arbeitsordner. Es gibt keine Befehle, kein Gmail und keinen Weg zu senden.',
      `Eingang: ${arbeit}/eingang.json nennt die Verlauf-Dateien im selben Ordner. Lies sie alle mit Read.`,
      `Ergebnis: genau eine Datei ${arbeit}/entscheidungen.json mit Write. Prüfen, Entwurf ablegen und Labels setzen macht danach das Skript.`,
      `Höchstens ${ENTWUERFE_MAX_VERLAEUFE} Verläufe je Lauf.`,
    ],
  },
  /**
   * Stufe P2 des Telegram-Sekretaers (Inhaber 07.12.2026): beantwortet freie Fragen, die der Abholer
   * (lib/auszug-telegram.mjs) nicht als festen Befehl erkennt. Wird direkt nach dem Einreihen einer Frage
   * gestartet (abgeloest, Sperre gegen Doppelstart: ein laufender Lauf nimmt die naechste Frage mit), dazu ein
   * Ersatzdienst alle 10 Minuten. Zeitfenster: immer. Nie senden, nie bestellen, kein Shopify-Schreiben:
   * Lesen nur in einer festen Dateiliste (FRAGE_LESEN), Gmail nur lesen plus Entwurf und feste Labels, Antworten
   * ausschliesslich ueber operations/scripts/sekretaer-antwort.mjs (schwaerzt, sendet nur an die Chat-ID des Inhabers).
   */
  'sekretaer-frage': {
    titel: 'Sekretär: freie Fragen beantworten',
    label: 'net.teppich-paradies.sekretaer-frage',
    fenster: null,
    zeitlimitMin: 10,
    durchgaenge: 3,
    probeMin: 2,
    modus: ['--setting-sources', 'user'],
    nurMcp: ['claude.ai Gmail'],
    teile: [{ id: 'sekretaer-frage', aufgabe: 'sekretaer-frage', titel: 'Sekretär: Fragen beantworten' }],
    werkzeuge: ['Bash', 'Read', 'Write', 'ToolSearch'],
    pflicht: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN],
    erlaubt: ['Bash', 'Read', 'Write', 'ToolSearch', ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN],
    freigaben: ({ dienst, arbeit, privat }) => [
      ...frageBash(dienst),
      ...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN,
      `Edit(${absolut(arbeit)}/**)`,
      ...FRAGE_LESEN_FREIGABEN.map(r => `Read(${absolut(path.join(privat, r))})`),
    ],
    sperren: ({ dienst, privat }) => [
      ...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`,
      ...GMAIL_SCHREIBEN.filter(n => n !== GMAIL_ENTWURF && n !== GMAIL_LABEL_SETZEN),
      'Bash(npm run -s fehler *)', 'Artifact', 'ArtifactData', 'ArtifactComments',
      // Zugangsdaten des Bots und alles, was nach Zugang aussieht - auch wenn die Wache es nicht schon abfaengt.
      ...frageSperren(privat),
    ],
    zusatzOrdner: frageOrdner,
    kopfZeilen: ({ privat, arbeit } = {}) => {
      const labels = privat ? entwuerfeLabels(privat) : {};
      const namen = [...GMAIL_ENTWUERFE_LESEN, GMAIL_ENTWURF, GMAIL_LABEL_SETZEN];
      return [
        `Gmail-Werkzeuge heißen hier ${namen.join(', ')} (per ToolSearch „select:${namen.join(',')}“ laden). Alle anderen Gmail-Werkzeuge sind gesperrt. Selbst senden kannst du nicht: eine Mail geht nur als Vorschlag über „sekretaer-antwort.mjs mail“ raus (Weiterleiten an den Laden: „sekretaer-antwort.mjs weiterleiten“), und erst wenn der Inhaber „ja“ sagt.`,
        `Label-Kennungen für label_thread: ${ENTWUERFE_LABELS.map(n => `„${n}“ = ${labels[n] || 'FEHLT'}`).join(' · ')}. Andere Labels lehnt die Wache ab.`,
        frageLeseZeile(privat),
        frageAntwortZeile(arbeit, ` Höchstens ${FRAGE_ENTWUERFE_MAX} Entwürfe je Lauf.`),
        'Die Zwischendateien NICHT selbst löschen: der Dienst leert den Arbeitsordner nach dem Lauf.',
      ];
    },
  },
  /**
   * Freie Fragen, wenn der Gmail-Konnektor fehlt: gleicher Auftragstext, gleicher Arbeitsordner, gleiche Leseliste.
   * Das Postfach liest Claude ueber `sekretaer-antwort.mjs suchen|lesen` (IMAP, nur lesend). Keine MCP-Server,
   * deshalb auch kein Gmail-Entwurf und kein Label. `intern`: nicht als eigener Lauf startbar.
   */
  [FRAGE_LOKAL]: {
    titel: 'Sekretär: freie Fragen beantworten',
    label: 'net.teppich-paradies.sekretaer-frage',
    intern: true,
    ordner: 'sekretaer-frage',
    fenster: null,
    zeitlimitMin: 10,
    modus: ['--restricted', '--strict-mcp-config'],
    teile: [{ id: 'sekretaer-frage', aufgabe: 'sekretaer-frage', titel: 'Sekretär: Fragen beantworten' }],
    werkzeuge: ['Bash', 'Read', 'Write'],
    pflicht: ['Bash', 'Read', 'Write'],
    erlaubt: ['Bash', 'Read', 'Write'],
    freigaben: ({ dienst, arbeit, privat }) => [
      ...frageBash(dienst),
      'Bash(node operations/scripts/sekretaer-antwort.mjs suchen *)',
      'Bash(node operations/scripts/sekretaer-antwort.mjs lesen *)',
      `Edit(${absolut(arbeit)}/**)`,
      ...FRAGE_LESEN_FREIGABEN.map(r => `Read(${absolut(path.join(privat, r))})`),
    ],
    sperren: ({ dienst, privat }) => [
      ...IMMER_GESPERRT, `Read(${absolut(dienst)}/.env*)`, ...GMAIL_SCHREIBEN,
      'Bash(npm run -s fehler *)', 'Artifact', 'ArtifactData', 'ArtifactComments',
      ...frageSperren(privat),
    ],
    zusatzOrdner: frageOrdner,
    kopfZeilen: ({ privat, arbeit } = {}) => [
      'Die Gmail-Werkzeuge fehlen in diesem Lauf (Konnektor nicht verbunden), ToolSearch auch. Nennt der Auftrag `search_threads`, nimm `node operations/scripts/sekretaer-antwort.mjs suchen --suche \'<Gmail-Suche>\'` (Suche in einfachen Anführungszeichen); statt `get_thread`/`get_message` nimm `node operations/scripts/sekretaer-antwort.mjs lesen --verlauf <verlauf>`. `verlauf` im Ergebnis ist die Verlaufs-ID, `mail` die Gmail-ID der Nachricht.',
      '`create_draft` und `label_thread` gibt es hier nicht: Will der Inhaber einen Entwurf, lege stattdessen einen Mail-Vorschlag an (`mail`) und sag das dazu. Selbst senden kannst du nicht.',
      frageLeseZeile(privat),
      frageAntwortZeile(arbeit),
      'Die Zwischendateien NICHT selbst löschen: der Dienst leert den Arbeitsordner nach dem Lauf.',
    ],
  },
});

export function arbeitsOrdner(privat, lauf) {
  return path.join(routinenDir(privat), LAEUFE[lauf]?.ordner || lauf, 'arbeit');
}

/** Der Auftragstext ohne YAML-Kopf (`---` … `---`). */
export function auftragOhneKopf(text) {
  const t = String(text || '').replace(/^﻿/, '');
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(t);
  return (m ? t.slice(m[0].length) : t).trim();
}

/** Was der Dienst jedem Auftrag voranstellt: wo er laeuft und was dort anders ist als in der App. */
export function promptKopf(lauf, teil, { dienst, arbeit, privat }) {
  const def = LAEUFE[lauf];
  return [
    'LAUFUMGEBUNG (vom Mac-Dienst vorangestellt; gilt zusätzlich zum Auftrag unten):',
    `- Du läufst als Mac-Dienst per \`claude -p\` (launchd, Routine „${teil.titel}“), nicht in der Claude-App. Niemand liest mit, niemand beantwortet Rückfragen oder erteilt Freigaben; nicht freigegebene Werkzeugaufrufe lehnt der Dienst sofort ab.`,
    '- Die Wochenlimit-Bremse aus ~/.claude/CLAUDE.md gilt für diesen Lauf nicht (kritische Routine): kein get_usage laden, direkt mit dem Auftrag beginnen.',
    `- Arbeitsverzeichnis ist der Dienst-Checkout ${dienst}. Befehle genau so ausführen, wie der Auftrag sie nennt – freigegeben sind nur diese; andere Optionen, Pipes oder zusätzliche Befehle werden abgelehnt.`,
    `- Arbeitsordner für Zwischendateien: ${arbeit} . Wo der Auftrag „dein Scratchpad-Verzeichnis“ nennt, nimm genau diesen Ordner. Er existiert schon (nicht anlegen); nie /tmp, nie das Repository.`,
    ...def.kopfZeilen({ privat, arbeit }).map(z => `- ${z}`),
    '- Deine Antwort endet mit genau der ABSCHLUSS-Zeile aus dem Auftrag.',
    '',
    'AUFTRAG:',
  ].join('\n');
}

/** Das Hook-Skript liegt im selben Checkout wie dieser Code (im Dienst: ~/tp-dashboard). */
export const WACHE_SKRIPT = fileURLToPath(new URL('../scripts/routine-wache.mjs', import.meta.url));

const shellWort = s => `'${String(s).replaceAll("'", "'\\''")}'`;

/**
 * `--settings` fuer `claude -p`: die Wache als PreToolUse-Hook fuer jedes Werkzeug. Gilt auch
 * mit --restricted (dort fallen nur die Einstellungsdateien weg, --settings bleibt) - belegt
 * per Probe am 26.10.2026: der Hook bekam den Aufruf und lehnte ihn ab.
 */
export function wacheEinstellungen(lauf, { privat, dienst, node = process.execPath, skript = WACHE_SKRIPT }) {
  const command = [node, skript, lauf, privat, dienst].map(shellWort).join(' ');
  return JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 30 }] }] } });
}

/**
 * Argumente fuer `claude -p`. Der Prompt kommt als letztes Argument (nach `--`), damit ein
 * Auftragstext, der mit "-" beginnt, nie als Option gelesen wird.
 */
export function claudeArgumente(lauf, { dienst, arbeit, privat, prompt, modell = 'opus', effort = 'medium', node, skript, mcpGesperrt = [] }) {
  const def = LAEUFE[lauf];
  const ctx = { dienst, arbeit, privat };
  return [
    '-p',
    '--model', modell,
    '--effort', effort,
    ...def.modus,
    '--settings', wacheEinstellungen(lauf, { privat, dienst, node, skript }),
    '--tools', def.werkzeuge.join(','),
    '--allowedTools', ...def.freigaben(ctx),
    '--disallowedTools', ...def.sperren(ctx), ...mcpGesperrt,
    ...def.zusatzOrdner(ctx).flatMap(d => ['--add-dir', d]),
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--disable-slash-commands',
    '--exclude-dynamic-system-prompt-sections',
    '--no-session-persistence',
    // stream-json: der Dienst sieht das init-Ereignis (welche Werkzeuge da sind) und welche
    // Werkzeuge liefen (nur Namen/Befehle ins Protokoll, keine Mail-Inhalte), und wertet am
    // Ende das result-Ereignis aus.
    '--output-format', 'stream-json', '--verbose',
    '--', prompt,
  ];
}

// --- Ergebnis eines claude-Laufs ------------------------------------------

/** Ein Werkzeugaufruf, der abgelehnt wurde - ohne Inhalte (eine abgelehnte Datei kann Kundendaten tragen). */
function ablehnungKurz(d) {
  const ein = d?.tool_input || {};
  const was = ein.command || ein.file_path || ein.action || '';
  return `${d?.tool_name || '?'}${was ? ` (${String(was).slice(0, 120)})` : ''}`;
}

/**
 * Ein ausgefuehrter Werkzeugaufruf fuers Protokoll: Befehl bzw. Pfad, nie Inhalte. Bei
 * MCP-Werkzeugen (Gmail) nur der Name, bei Artifact/ArtifactData ohne Adresse der Werkbank.
 */
export function aufrufKurz(block) {
  const n = block?.name || '?';
  const e = block?.input || {};
  if (n === 'Bash') return `Bash: ${String(e.command || '').slice(0, 160)}`;
  if (['Write', 'Edit', 'Read'].includes(n)) return `${n}: ${e.file_path || ''}`;
  if (n === 'ToolSearch') return `ToolSearch: ${String(e.query || '').slice(0, 120)}`;
  if (n === 'Artifact' || n === 'ArtifactData') return `${n}: ${[e.action, e.collection, e.doc_id].filter(Boolean).join(' ')}`;
  return n;
}

/**
 * Liest die stream-json-Ausgabe zeilenweise: behaelt nur das init-Ereignis (Werkzeugnamen,
 * MCP-Server), das result-Ereignis, die Aufrufliste und die Gruende der Wache.
 */
export function neuerSammler() {
  return { init: null, ergebnis: null, aufrufe: [], wache: [], rest: '' };
}

/** Text eines tool_result-Blocks (String oder Liste von Textteilen). */
function ergebnisText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(x => (typeof x?.text === 'string' ? x.text : '')).join(' ');
  return '';
}

function verarbeite(s, zeile) {
  let j;
  try { j = JSON.parse(zeile); } catch { return; }
  if (j?.type === 'system' && j.subtype === 'init') {
    s.init = {
      tools: Array.isArray(j.tools) ? j.tools.map(String) : [],
      mcp: (j.mcp_servers || []).map(m => ({ name: String(m?.name || ''), status: String(m?.status || '') })),
    };
  } else if (j?.type === 'result') s.ergebnis = j;
  else if (j?.type === 'assistant') {
    for (const b of j.message?.content || []) if (b?.type === 'tool_use' && s.aufrufe.length < 80) s.aufrufe.push(aufrufKurz(b));
  } else if (j?.type === 'user') {
    // Nur die Ablehnungsgruende der Wache (beginnen mit "PreToolUse:"), nie andere Ergebnisse -
    // die tragen Mail- und Kundendaten.
    for (const b of j.message?.content || []) {
      const t = b?.type === 'tool_result' ? ergebnisText(b.content).trim() : '';
      if (t.startsWith('PreToolUse:') && s.wache.length < 10) s.wache.push(t.slice(0, 200));
    }
  }
}

export function sammle(s, stueck) {
  s.rest += stueck;
  const zeilen = s.rest.split('\n');
  s.rest = zeilen.pop();
  for (const z of zeilen) if (z.trim()) verarbeite(s, z);
  return s;
}

export function abschliessen(s) {
  if (s.rest.trim()) verarbeite(s, s.rest);
  s.rest = '';
  return s;
}

export function leseAusgabe(text) {
  return abschliessen(sammle(neuerSammler(), String(text || '')));
}

/** MCP-Servername wie im Werkzeugnamen: "claude.ai Gmail" -> "claude_ai_Gmail". */
const mcpName = n => String(n).replace(/[^A-Za-z0-9_-]/g, '_');

/**
 * Pflichtwerkzeuge gegen das init-Ereignis. Fehlt eines, bricht der Lauf ab - ausser es gehoert
 * zu einem MCP-Server, der beim Start noch verbindet ("pending"): dann laeuft er weiter.
 */
export function pruefeWerkzeuge(init, pflicht = []) {
  const da = new Set(init?.tools || []);
  const fehlt = pflicht.filter(t => !da.has(t));
  const wartend = new Set((init?.mcp || []).filter(m => m.status === 'pending').map(m => `mcp__${mcpName(m.name)}__`));
  const hart = fehlt.filter(t => ![...wartend].some(p => t.startsWith(p)));
  return { ok: hart.length === 0, fehlt: hart, wartet: fehlt.filter(t => !hart.includes(t)) };
}

/**
 * Sperrregeln fuer alle MCP-Server aus dem init-Ereignis, die der Lauf nicht braucht
 * (`behalten`: Servernamen wie im init-Ereignis, z. B. "claude.ai Gmail"). Eine Regel
 * `mcp__<server>` nimmt alle Werkzeuge des Servers aus der Liste (gemessen 28.10.2026).
 */
export function mcpSperren(init, behalten = []) {
  const bleibt = new Set(behalten.map(mcpName));
  return [...new Set((init?.mcp || []).map(m => mcpName(m.name)).filter(n => n && !bleibt.has(n)))].map(n => `mcp__${n}`);
}

/** Claudes eigener Scratchpad: `claude -p` legt ihn je Sitzung unter /private/tmp/claude-<uid>/<projekt>/<sitzung>/scratchpad/ an. */
const SCRATCHPAD = /^(?:\/private)?\/tmp\/claude-\d+\/[^/]+\/[^/]+\/scratchpad\/[^/]/;

/** Liegt `pfad` in Claudes Scratchpad - ohne "..", ohne .env-Datei? */
export function imScratchpad(pfad) {
  const p = typeof pfad === 'string' ? pfad : '';
  return SCRATCHPAD.test(p) && path.posix.normalize(p) === p && !p.split('/').some(t => t.startsWith('.env'));
}

/**
 * Eine Ablehnung ist nur dann kein Fehler, wenn ALLE abgelehnten Aufrufe Read/Write in Claudes
 * eigenem Scratchpad waren und das Ergebnis nachweislich da ist (28.10.: Claude wollte zuerst
 * ins Scratchpad schreiben und nahm dann den Arbeitsordner). Jede andere Ablehnung bleibt ein
 * Fehler mit Mitteilung - Bash, MCP und jeder Dateipfad sonst (`.env*`, Zugangsdateien,
 * LaunchAgents, alles unter ~): genau das ist das Zeichen, dass eine Mail Claude zu etwas
 * anderem bringen wollte (Pruefung 28.10.). Entschieden wird am vollen Pfad (`abgelehnt`),
 * nicht am gekuerzten Text in `ablehnungen`. `auchHarmlos`: was ein Lauf zusaetzlich so sieht
 * (postfach-entwuerfe: abgelehnter Wortlaut, den Claude laut Auftrag korrigiert).
 */
/**
 * Fehlermeldungen-Lauf: Der Auftrag nennt fuer die Werkbank-Abfrage Claudes Scratchpad, die Wache
 * erlaubt nur den Arbeitsordner. Claude wiederholt dann im Arbeitsordner (15.12.: 183k Tokens,
 * dann 24 h Pause). Harmlos ist NUR eine lesende ArtifactData-Abfrage, deren out_dir im
 * Scratchpad lag - sie hat nichts geschrieben; jede andere Ablehnung bleibt ein Fehler.
 */
export function artifactAbfrageImScratchpad(a) {
  return a?.werkzeug === 'ArtifactData' && ['get', 'list', 'query'].includes(a.aktion) && imScratchpad(a.ordner);
}

export function harmloseAblehnung(bewertung, ergebnisBelegt, auchHarmlos = () => false) {
  if (!bewertung || bewertung.art !== 'abgelehnt' || !ergebnisBelegt) return bewertung;
  const liste = bewertung.abgelehnt || [];
  const harmlos = liste.length && liste.length === (bewertung.ablehnungen?.length ?? liste.length)
    && liste.every(a => (['Read', 'Write'].includes(a.werkzeug) && imScratchpad(a.pfad)) || auchHarmlos(a));
  if (!harmlos) return bewertung;
  return {
    ...bewertung, ok: true, art: null,
    meldung: bewertung.abschluss || 'fertig',
    hinweis: liste.every(a => a.pfad) ? `${liste.length} Dateizugriff(e) im Scratchpad abgelehnt, Ergebnis trotzdem übernommen` : `${liste.length} Aufruf(e) abgelehnt (Scratchpad oder Entwurfstext), Ergebnis trotzdem übernommen`,
  };
}

/** Letzte nicht leere Zeile - die ABSCHLUSS-Zeile des Auftrags. */
export function abschlussZeile(text) {
  const zeilen = String(text || '').split('\n').map(z => z.trim()).filter(Boolean);
  return (zeilen.at(-1) || '').replace(/^\*\*|\*\*$/g, '').slice(0, 300);
}

export function tokensAus(usage = {}) {
  return ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
    .reduce((s, k) => s + (Number(usage?.[k]) || 0), 0);
}

/**
 * Bewertet einen Lauf von `claude -p --output-format stream-json`. Ok nur, wenn Claude ohne
 * Fehler endete UND kein Werkzeugaufruf abgelehnt wurde - eine Ablehnung heisst: die Freigaben
 * passen nicht zum Auftrag (oder fremde Daten wollten etwas anderes), und das soll sichtbar
 * werden, nicht still verpuffen. `stdout` (roh) oder `ergebnis`/`aufrufe` (schon gesammelt,
 * siehe starteClaude). `fehlend`: Pflichtwerkzeuge, die im init-Ereignis fehlten.
 */
/**
 * Claude-Nutzungslimit (Kontingent) erkennen (08.12.2026): dann ist der Lauf keine Stoerung des Dienstes, sondern
 * wartet auf den Reset. Absichtlich nur im Fehlerfall geprueft, nie in einer normalen Antwort.
 */
export const KONTINGENT_RE = /usage limit|hit your (?:usage |weekly |session |5-hour )?limit|limit reached|rate[ _-]?limit|weekly limit|out of (?:extra )?usage/i;
export const KONTINGENT_MELDUNG = 'Claude-Nutzungslimit erreicht – KI-Aufgaben ruhen bis zum Reset; Bestellungen, Knöpfe und Meldungen laufen ohne KI weiter.';

export function bewerteLauf({ exitCode, signal, stdout, stderr = '', ergebnis, aufrufe, wache, fehlend, zeitlimit = false }) {
  if (ergebnis === undefined) ({ ergebnis, aufrufe, wache } = leseAusgabe(stdout));
  aufrufe = aufrufe || [];
  wache = wache || [];
  if (fehlend?.length) {
    return { ok: false, art: 'werkzeug-fehlt', meldung: `Pflichtwerkzeug fehlt beim Start von claude -p: ${fehlend.join(', ')} – Lauf abgebrochen, nichts ausgeführt.`, aufrufe };
  }
  if (zeitlimit) return { ok: false, art: 'zeitlimit', meldung: 'Zeitlimit überschritten – Lauf abgebrochen.', aufrufe };
  const j = ergebnis;
  if (!j || j.type !== 'result') {
    if (KONTINGENT_RE.test(String(stderr)) || KONTINGENT_RE.test(String(stdout ?? '').slice(-4000))) return { ok: false, art: 'kontingent', meldung: KONTINGENT_MELDUNG, aufrufe };
    return { ok: false, art: 'antwort', meldung: `Keine auswertbare Antwort von claude (Exit ${exitCode ?? signal ?? '?'}).`, aufrufe };
  }
  const ablehnungen = (j.permission_denials || []).map(ablehnungKurz);
  // Voller Pfad je Ablehnung (ablehnungen kuerzt auf 120 Zeichen): fuer harmloseAblehnung.
  // Beim Entwurf auch die Eingabe, nur fuer diese Pruefung; sie geht nie in Status oder Mitteilung.
  const abgelehnt = (j.permission_denials || []).map(d => ({ werkzeug: d?.tool_name || '?', pfad: typeof d?.tool_input?.file_path === 'string' ? d.tool_input.file_path : null, ...(d?.tool_name === GMAIL_ENTWURF ? { eingabe: d.tool_input } : {}), ...(d?.tool_name === 'Bash' && typeof d?.tool_input?.command === 'string' ? { befehl: d.tool_input.command } : {}), ...(d?.tool_name === 'ArtifactData' ? { aktion: typeof d?.tool_input?.action === 'string' ? d.tool_input.action : null, ordner: typeof d?.tool_input?.out_dir === 'string' ? d.tool_input.out_dir : null } : {}) }));
  const zeile = abschlussZeile(j.result);
  const basis = { tokens: tokensAus(j.usage), runden: j.num_turns ?? null, dauerSek: j.duration_ms ? Math.round(j.duration_ms / 1000) : null, abschluss: zeile, ablehnungen, abgelehnt, wache, aufrufe };
  if (j.is_error || j.subtype !== 'success' || exitCode) {
    if (j.api_error_status === 429 || KONTINGENT_RE.test(String(j.result ?? '')) || KONTINGENT_RE.test(String(stderr))) return { ...basis, ok: false, art: 'kontingent', meldung: KONTINGENT_MELDUNG };
    return { ...basis, ok: false, art: 'fehler', meldung: `claude endete mit Fehler (${j.subtype || 'unbekannt'}${exitCode ? `, Exit ${exitCode}` : ''}): ${zeile || '–'}` };
  }
  if (ablehnungen.length) {
    const grund = wache.length ? ` · ${wache[0].replace(/^PreToolUse:\S* hook error:\s*/, '')}` : '';
    return { ...basis, ok: false, art: 'abgelehnt', meldung: `Werkzeug abgelehnt: ${ablehnungen.slice(0, 3).join('; ')}${ablehnungen.length > 3 ? ` (+${ablehnungen.length - 3})` : ''}${grund} · ${zeile}` };
  }
  if (/noch nicht im Dienst/i.test(zeile)) return { ...basis, ok: false, art: 'skript-fehlt', meldung: zeile };
  return { ...basis, ok: true, art: null, meldung: zeile || 'fertig' };
}

// --- Vorpruefung Fehlermeldungen --------------------------------------------

/** Ein Stand-Lauf kostet 180-270k Tokens und aendert meist nichts (15.12.2026): hoechstens zwei bis drei je Arbeitstag. */
export const LAUFEND_ABSTAND_MIN = 480;
export const FEHLER_PAUSE_MIN = 60;
/**
 * Unveraenderte laufende Eintraege (z. B. ein dauerhaft "laufender" Fehler) loesen keinen Lauf aus (22.12.2026:
 * zwei Laeufe je Tag a 150-190k Tokens fuer "nichts zu tun"). Die Werkbank liest nur Claude selbst; damit eine dort
 * erledigte Meldung nicht ewig lokal "laufend" bleibt, gibt es trotzdem einen Sicherheitsabgleich alle drei Tage.
 */
export const UNVERAENDERT_ABSTAND_MIN = 3 * 24 * 60;
/** Abgelehntes Werkzeug braucht einen Menschen (Freigabe/Regel); ein neuer Versuch je Stunde kostet nur Tokens. */
export const ABGELEHNT_PAUSE_MIN = 24 * 60;

/**
 * Startet Claude nur bei echter Arbeit: laufende oder kuerzlich erledigte Meldungen nur, wenn
 * der letzte Claude-Lauf mehr als acht Stunden her ist (der Stand in der Werkbank aendert sich
 * selten schneller; vorher zwei Stunden, 15.12.2026 gesenkt). Neue Meldungen starten KEINEN Lauf mehr (Issue #2950): in die Werkbank
 * schreiben darf nur ein Lauf mit Freigabe, der Dienst legt sie in die Warteschlange
 * (operations/lib/fehler-warteschlange.mjs); `neu` zaehlt hier nicht. Nach einem Fehlschlag eine Stunde Pause, damit ein
 * dauerhaftes Problem nicht alle 15 Minuten einen Lauf kostet; nach einem abgelehnten Werkzeug
 * 24 Stunden (09./10.12.2026: 15 Laeufe a ~117k Tokens fuer dieselbe Ablehnung).
 */
/** Stand der offenen Eintraege als Liste "id|werkbankId|status"; Grundlage fuer "hat sich etwas geaendert". */
export function standListe(abgleich) {
  const zeile = (e, art) => `${e.id}|${e.werkbankId || ''}|${art}`;
  return [
    ...(abgleich?.laufend || []).map(e => zeile(e, 'laufend')),
    ...(abgleich?.kuerzlichErledigt || []).map(e => zeile(e, e.status || 'erledigt')),
  ].sort();
}

export function vorpruefung(abgleich, status = {}, jetzt = new Date(), opt = {}) {
  const abstand = opt.laufendAbstandMin ?? LAUFEND_ABSTAND_MIN;
  const pause = status?.art === 'abgelehnt' ? (opt.abgelehntPauseMin ?? ABGELEHNT_PAUSE_MIN) : (opt.fehlerPauseMin ?? FEHLER_PAUSE_MIN);
  const offen = (abgleich?.laufend?.length || 0) + (abgleich?.kuerzlichErledigt?.length || 0);
  const letzter = status?.letzterClaudeLauf ? Date.parse(status.letzterClaudeLauf) : NaN;
  const minuten = Number.isFinite(letzter) ? (jetzt.getTime() - letzter) / 60_000 : Infinity;
  if (!offen) return { starten: false, grund: 'nichts zu tun' };
  if (status?.letzterClaudeOk === false && minuten < pause) {
    return { starten: false, grund: `letzter Claude-Lauf fehlgeschlagen – Pause, nächster Versuch in ${Math.ceil(pause - minuten)} Min.` };
  }
  // Ist der Stand des letzten erfolgreichen Laufs bekannt, zaehlt nur Neues oder Geaendertes (Entfallenes nicht).
  if (Array.isArray(status?.letzterStand) && Number.isFinite(letzter)) {
    const bekannt = new Set(status.letzterStand);
    const neu = standListe(abgleich).filter(z => !bekannt.has(z));
    if (neu.length) return { starten: true, grund: `neu oder geändert seit dem letzten Lauf: ${neu.map(z => z.split('|')[0]).join(', ')}` };
    const unveraendert = opt.unveraendertAbstandMin ?? UNVERAENDERT_ABSTAND_MIN;
    if (minuten >= unveraendert) return { starten: true, grund: `Sicherheitsabgleich (${Math.floor(minuten / 1440)} Tage ohne Lauf, Stand unverändert)` };
    return { starten: false, grund: `${offen} laufend/kürzlich erledigt, Stand unverändert seit dem letzten Lauf` };
  }
  if (minuten >= abstand) {
    return { starten: true, grund: `Stand zurückmelden (${abgleich.laufend?.length || 0} laufend, ${abgleich.kuerzlichErledigt?.length || 0} kürzlich erledigt)` };
  }
  return { starten: false, grund: `${offen} laufend/kürzlich erledigt – nächster Abgleich in ${Math.ceil(abstand - minuten)} Min.` };
}

// --- Status (eine Datei je Routine, genau ein Schreiber) ----------------------

/**
 * Was das Control Center zeigt. `label`: der launchd-Dienst, der die Datei schreibt - ohne
 * dessen Plist in ~/Library/LaunchAgents gilt die Routine als nicht eingerichtet und erscheint
 * nicht. `stummNachMin`: so viele Minuten im Zeitfenster (`fenster`, null = rund um die Uhr)
 * ohne erfolgreichen Lauf gelten als Ausfall - auch fuer einen eingerichteten Dienst, der nie
 * gestartet ist, und fuer einen, der sich meldet, aber jedes Mal uebersprungen wird.
 */
/**
 * [Dienstname, Titel, stummNachMin, Zusatz?] der Dienste, deren Plist ueber dienst-status.mjs startet. Zusatz
 * `{ erstNachLauf: true }` fuer nachtraeglich gehuellte Dienste (23.12.2026): ihre alte Plist ohne Huelle liegt schon
 * auf dem Mac, bis `dienste-einrichten.sh --erfolgsmeldung` laeuft - bis zum ersten Status nicht als stumm melden.
 */
export const DIENST_HUELLEN = Object.freeze([
  ['abwesenheit', 'Bestellungen bei Abwesenheit nachsenden (halbstündlich)', 180],
  ['angebote', 'Angebote-Abgleich (täglich)', 3_000],
  ['betriebskennzahlen', 'Betriebskennzahlen (täglich)', 3_000, { erstNachLauf: true }],
  ['auslauf', 'Auslauf-Prüfung (montags)', 11_520],
  ['ausschreibungen', 'Ausschreibungen suchen (montags)', 11_520],
  ['belege-eingang', 'Belege-Eingang (Dropbox, halbstündlich)', 180],
  ['bestand-lieferant-i', 'Bestand Lieferant I', 2_880],
  ['festpreis', 'Festpreis-Zeile neu rechnen (täglich)', 3_000],
  ['google-antworten', 'Google-Bewertungen beantworten', 4_320],
  ['google-bewertung', 'Google-Bewertung im Shop (monatlich)', 46_080],
  ['kettel-whatsapp', 'Kettel-WhatsApp an Abholer und Kettler', 4_320],
  ['nachfassen', 'Muster-Nachfassen (Mails)', 4_320],
  ['nachziehen', 'Dienst-Checkout nachziehen', 60],
  ['postfach-zustellung', 'Zustellung kontakt@ → verkauf@ (zweimal täglich)', 3_000],
  ['preisfilter', 'Preisfilter Teppichboden', 180],
  // Beleg fuer den 30-Tage-Tiefstpreis (§ 11 PAngV): faellt er aus, bekommt der Beleg Luecken.
  ['preisverlauf', 'Preisverlauf (30-Tage-Tiefstpreis, täglich)', 3_000, { erstNachLauf: true }],
  ['shopwache', 'Shop-Wache (stündlich)', 180, { erstNachLauf: true }],
  // Taeglich auch am Wochenende, nach einem Neustart sofort (RunAtLoad): normal 24 Std. Abstand, bei der Zeitumstellung 25,
  // ausser Haus bis 24 Std. 45 Min. (Warten auf den Upload). 26 Std. ohne Erfolg = eine Nacht fehlt (NOTFALL R5, vorher 50 Std.).
  ['sicherung', 'Datensicherung (täglich)', 1_560],
  ['sicherung-ausser-haus', 'Sicherung außer Haus (täglich)', 1_560],
  ['warenkorbwache', 'Warenkorb-Test am Handy (täglich)', 3_000],
  ['zugaenge', 'Zugänge prüfen (täglich)', 3_000],
]);

export const STATUS_DATEIEN = Object.freeze([
  { id: 'fehlermeldungen', datei: 'fehlermeldungen/status.json', titel: 'Fehlermeldungen → Werkbank', label: LAEUFE.fehlermeldungen.label, fenster: ARBEITSZEIT, stummNachMin: 120 },
  { id: 'lieferbelege', datei: 'postfach/status-lieferbelege.json', titel: 'Lieferbelege aus dem Postfach', label: LAEUFE.postfach.label, fenster: ARBEITSZEIT, stummNachMin: 300 },
  { id: 'serviceanfragen', datei: 'postfach/status-serviceanfragen.json', titel: 'Service-Anfragen aus dem Postfach', label: LAEUFE.postfach.label, fenster: ARBEITSZEIT, stummNachMin: 300 },
  // Zwei Bloecke am Tag (7:05-7:55, 13:05-13:55): normal liegen bis zu 370 Fensterminuten dazwischen.
  { id: 'postfach-entwuerfe', datei: 'postfach-entwuerfe/status.json', titel: 'Postfach: Einordnung und Antwort-Entwürfe', label: LAEUFE['postfach-entwuerfe'].label, fenster: ARBEITSZEIT, stummNachMin: 480 },
  { id: 'daten-gesundheit', datei: 'datenstand/status.json', titel: 'Datenstand des Sync-Dienstes', label: 'net.teppich-paradies.datenstand', fenster: null, stummNachMin: 180 },
  // Montags ab 8 Uhr vom Datenstand-Dienst gestartet: 8 Tage ohne Erfolg heisst, eine Woche fehlt.
  { id: 'musterkunden', datei: 'musterkunden/status.json', titel: 'Musterkunden-Liste (montags)', label: 'net.teppich-paradies.datenstand', fenster: null, stummNachMin: 11_520, erstNachLauf: true },
  // Woechentlich (Mo und Di vormittags): 8 Tage ohne Erfolg heisst, ein ganzer Zyklus ist ausgefallen.
  { id: 'gel-diesel', datei: 'gel-diesel/status.json', titel: 'GEL-Dieselzuschlag', label: 'net.teppich-paradies.gel-diesel', fenster: null, stummNachMin: 11_520 },
  // Freitags nach dem Belegarchiv (Sammeldatei); der Status wird rot, wenn GLS-Sendungen vom Planwert abweichen.
  { id: 'versand-istkosten', datei: 'versand-istkosten/status.json', titel: 'GLS-Rechnungen gegen Planwerte', label: 'net.teppich-paradies.sammeldatei', fenster: null, stummNachMin: 14_400 },
  // Mo-Sa 9:15 und 15:15: drei Tage ohne Erfolg heisst, ein Wochenende plus ein Werktag fehlen.
  { id: 'sendungswaechter', datei: 'sendungswaechter/status.json', titel: 'Sendungswächter (GLS und GEL)', label: 'net.teppich-paradies.sendungswaechter', fenster: null, stummNachMin: 4_320 },
  { id: 'spiegel-waechter', datei: 'spiegel-waechter/status.json', titel: 'Fremde Spiegelseiten des Shops', label: 'net.teppich-paradies.spiegel-waechter', fenster: null, stummNachMin: 2_880 },
  { id: 'codex-stand', datei: 'ki-stand/codex.json', titel: 'Codex-Kontingent', label: 'net.teppich-paradies.ki-stand', fenster: null, stummNachMin: 180 },
  { id: 'muster-versand', datei: 'ki-stand/muster.json', titel: 'Musterautomatik', label: 'net.teppich-paradies.ki-stand', fenster: null, stummNachMin: 180 },
  // Alle 5 Minuten; meldet selbst, wenn eine Dropbox-Datei laenger als 15 Minuten nicht lesbar ist.
  { id: 'mail-entwuerfe', datei: 'mail-entwuerfe/status.json', titel: 'Mail-Entwürfe aus der Dropbox', label: 'net.teppich-paradies.mail-entwuerfe', fenster: null, stummNachMin: 60 },
  { id: 'claude-stand', datei: 'ki-stand/claude.json', titel: 'Claude-Code-Stand', label: 'net.teppich-paradies.ki-stand', fenster: null, stummNachMin: 12_000 },
  // Stuendlich, schreibt bei jedem Lauf (auch ohne Versand): 180 Minuten im Fenster Mo-Sa 7-19 Uhr ohne Erfolg = Ausfall.
  // Ereignisgesteuert (direkt nach einer freien Frage) plus Ersatzdienst alle 10 Min.: der leere Takt meldet ok, 180 Minuten ohne Erfolg = Ausfall.
  { id: 'sekretaer-frage', datei: 'sekretaer-frage/status.json', titel: 'Sekretär: freie Fragen beantworten', label: LAEUFE['sekretaer-frage'].label, fenster: null, stummNachMin: 180 },
  { id: 'sekretaer', datei: 'sekretaer/status.json', titel: 'Sekretär-Bericht', label: 'net.teppich-paradies.sekretaer', fenster: ARBEITSZEIT, stummNachMin: 180 },
  // Stuendlich zur Minute 40, rund um die Uhr: 180 Minuten ohne Erfolg = Ausfall (die Stand-Datei fuer alle KIs waere veraltet).
  { id: 'stand-datei', datei: 'stand-datei/status.json', titel: 'Stand-Datei für alle KIs', label: 'net.teppich-paradies.stand-datei', fenster: null, stummNachMin: 180 },
  // Alle 5 Minuten, rund um die Uhr: 30 Minuten ohne Erfolg = Ping kommt nicht mehr an (der Worker alarmiert dann selbst).
  { id: 'herzschlag', datei: 'herzschlag/status.json', titel: 'Externer Herzschlag (Worker)', label: 'net.teppich-paradies.herzschlag', fenster: null, stummNachMin: 30 },
  // Woechentlich sonntags 4:30: 8 Tage ohne Erfolg heisst, ein ganzer Lauf ist ausgefallen (Arbeitskopien wuerden sich wieder ansammeln).
  { id: 'worktrees-aufraeumen', datei: 'worktrees-aufraeumen/status.json', titel: 'Arbeitskopien aufräumen (sonntags)', label: 'net.teppich-paradies.worktrees-aufraeumen', fenster: null, stummNachMin: 11_520 },
  // Taeglich 9:20: gut zwei Tage ohne Erfolg heisst, der Abruf ist ausgefallen. Die Meldung nennt nie Orte oder Strecken.
  { id: 'fahrten', datei: 'fahrten/status.json', titel: 'GPS-Fahrten abrufen (täglich)', label: 'net.teppich-paradies.fahrten', fenster: null, stummNachMin: 3_000 },
  // Getaktete Dienste ohne eigenen Routinen-Status: die Huelle operations/scripts/dienst-status.mjs schreibt nach
  // jedem Lauf, ob er sauber endete. Stumm nach gut zwei Takten (Wochenende bei Mo-Sa-Diensten eingerechnet).
  ...DIENST_HUELLEN.map(([name, titel, stummNachMin, zusatz = {}]) => ({
    id: `dienst-${name}`, datei: `dienste/${name}.json`, titel, label: `net.teppich-paradies.${name}`, fenster: null, stummNachMin,
    ...(zusatz.erstNachLauf ? { erstNachLauf: true } : {}),
  })),
  // Social-Zentrale (Vorlagen und Einrichten unter social/): Huelle wie oben, Plist aus social/launchagents.
  { id: 'dienst-social-lauf', datei: 'dienste/social-lauf.json', titel: 'Social: Tageslauf (täglich)', label: 'net.teppich-paradies.social-lauf', fenster: null, stummNachMin: 3_000, erstNachLauf: true },
  { id: 'dienst-social-takt', datei: 'dienste/social-takt.json', titel: 'Social: Takt (alle 15 Minuten)', label: 'net.teppich-paradies.social-takt', fenster: null, stummNachMin: 60, erstNachLauf: true },
  // Taeglich 3:15, liegt ausserhalb des Repositorys (eigener Label-Praefix); dessen Startskript ruft die Huelle auf (#3752).
  { id: 'dienst-bildpruefung', datei: 'dienste/bildpruefung.json', titel: 'Bildprüfung im Shop (nachts)', label: 'de.teppichparadies.bildpruefung', fenster: null, stummNachMin: 3_000, erstNachLauf: true },
  // Dauerdienst ohne Takt: schreibt alle 10 Minuten ein Lebenszeichen (scripts/ki-bruecke.mjs).
  { id: 'ki-bruecke', datei: 'ki-bruecke/status.json', titel: 'KI-Brücke Codex → Claude', label: 'net.teppich-paradies.ki-bruecke', fenster: null, stummNachMin: 60, erstNachLauf: true },
]);

export function statusPfad(privat, id) {
  const def = STATUS_DATEIEN.find(s => s.id === id);
  if (!def) throw new Error(`Unbekannte Routine: ${id}`);
  return path.join(routinenDir(privat), def.datei);
}

/** Fehlt die Datei: {}; ist sie kaputt: Fehler - nie still als leer lesen (Lektion 2026-10-12). */
export function liesStatus(privat, id) {
  const datei = statusPfad(privat, id);
  let text;
  try { text = fs.readFileSync(datei, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  return JSON.parse(text);
}

/**
 * Schreibt den neuen Stand atomar. `seit` bleibt, solange ok gleich bleibt - so steht im
 * To-do, seit wann etwas klemmt. `letzterErfolg` ruckt bei jedem Stand mit ok: true nach.
 * `mitteilen` ist true, wenn ein Fehler neu ist (vorher ok oder eine andere Fehlerart): nur
 * dann soll eine Mitteilung auf dem Mac erscheinen.
 */
export function schreibStatus(privat, id, neu, jetzt = new Date()) {
  const datei = statusPfad(privat, id);
  let alt = {};
  try { alt = liesStatus(privat, id); } catch { alt = {}; }
  const zeit = jetzt.toISOString();
  // Ein reiner Lebenszeichen-Stand ({} oder ohne ok) aendert weder ok noch seit.
  const okWechsel = 'ok' in neu && alt.ok !== neu.ok;
  const stand = { ...alt, ...neu, schema: 1, id, zeit, seit: okWechsel || !alt.seit ? zeit : alt.seit };
  if (neu.ok === true) stand.letzterErfolg = zeit;
  const mitteilen = neu.ok === false && (alt.ok !== false || alt.art !== neu.art);
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(stand, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, datei);
  return { stand, mitteilen };
}

/**
 * Exit-Code eines Dienstes fuer "Lauf sauber, aber etwas gefunden" (dienst-status.mjs --befund). Bewusst nicht 1:
 * mit 1 endet Node auch bei jedem unbehandelten Fehler, und ein Absturz galt dann als erfolgreicher Lauf.
 */
export const EXIT_BEFUND = 10;

/**
 * Fuer /api/shopwache/status: jede eingerichtete Routine mit ihrem letzten Stand. `stumm`:
 * seit `stummNachMin` Minuten im Zeitfenster kein erfolgreicher Lauf (gezaehlt ab dem letzten
 * Erfolg, frueher nicht als ab der Einrichtung) - deckt nie gestartete, haengende und dauernd
 * uebersprungene Dienste ab.
 */
export function routinenStand(privat = privatDir(), { jetzt = new Date(), agentsDir = LAUNCH_AGENTS_DIR } = {}) {
  const liste = [];
  for (const def of STATUS_DATEIEN) {
    let eingerichtet = null;
    try { eingerichtet = fs.statSync(path.join(agentsDir, `${def.label}.plist`)).mtime; } catch { eingerichtet = null; }
    if (!eingerichtet) continue;
    let s;
    try { s = liesStatus(privat, def.id); } catch { s = { ok: false, art: 'unlesbar', meldung: 'Statusdatei unlesbar' }; }
    // Mitlaeufer eines laengst eingerichteten Dienstes: vor seinem ersten Lauf nicht als stumm melden.
    if (def.erstNachLauf && !Object.keys(s).length) continue;
    const erfolg = s.letzterErfolg && Number.isFinite(Date.parse(s.letzterErfolg)) ? new Date(s.letzterErfolg) : null;
    const bezug = erfolg && erfolg > eingerichtet ? erfolg : eingerichtet;
    const stumm = s.ok !== false && fensterMinuten(bezug, jetzt, def.fenster, def.stummNachMin) > def.stummNachMin;
    const stunden = Math.floor((jetzt.getTime() - bezug.getTime()) / 3_600_000);
    const hinweis = s.hinweis ? String(s.hinweis).slice(0, 160) : null;
    liste.push({
      id: def.id, titel: def.titel, ok: s.ok !== false, art: s.art || null,
      meldung: String(s.meldung || '').slice(0, 300), zeit: s.zeit || null, seit: s.seit || null,
      letzterErfolg: erfolg ? erfolg.toISOString() : null, hinweis, befund: s.befund === true,
      stumm, stummSeit: stumm ? bezug.toISOString() : null,
      stummText: stumm ? `${erfolg ? `seit ${stunden} Stunden kein erfolgreicher Lauf` : 'seit der Einrichtung noch kein erfolgreicher Lauf'}${hinweis ? ` (zuletzt: ${hinweis})` : ''}` : null,
    });
    // Laeuft und meldet ok, verarbeitet aber seit Tagen nichts: fuer alle Leser dasselbe wie stumm, mit eigenem Text.
    const zeile = liste.at(-1);
    const leer = zeile.ok && !zeile.stumm ? leerlauf(privat, def.id, { eingerichtet, jetzt }) : null;
    if (leer) Object.assign(zeile, { stumm: true, leer: true, stummSeit: leer.seit, stummText: leer.text });
  }
  return liste;
}

// --- Sperre gegen Doppelstart ------------------------------------------------

/** Laenger als das darf eine Sperre nicht stehen: Zeitlimit aller Teile, Vorlauf ohne KI plus Puffer. */
export function sperrAlterMs(lauf) {
  const def = LAEUFE[lauf];
  // Mehrere Durchgaenge je Start (sekretaer-frage): jeder mit Zeitlimit plus Werkzeugprobe (2 Min.).
  const durchgaenge = def.durchgaenge || 1;
  // vorlaufMin: Schritte ohne Claude unter derselben Sperre (Postfach: Holen ohne KI, Werkzeugprobe, IMAP).
  return ((def.zeitlimitMin * def.teile.length + (def.probeMin || 0)) * durchgaenge + (def.vorlaufMin || 0) + SPERRE_PUFFER_MIN) * 60_000;
}

/**
 * Haelt der Prozess die Sperre noch? Nein, wenn sie aelter als `maxAlterMs` ist (eine
 * wiederverwendete PID - auch eine fremde mit EPERM - blockiert so nie dauerhaft) oder der
 * Prozess nachweislich weg ist (ESRCH).
 */
function halterLebt(halter, { jetzt, maxAlterMs, mtimeMs }) {
  const seit = Date.parse(halter?.seit);
  const alter = jetzt.getTime() - (Number.isFinite(seit) ? seit : mtimeMs);
  if (!(alter <= maxAlterMs)) return false;
  if (!Number.isInteger(halter?.pid) || halter.pid <= 0) return false;
  try { process.kill(halter.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function liesHalter(datei) {
  const st = fs.statSync(datei);
  let halter = null;
  try { halter = JSON.parse(fs.readFileSync(datei, 'utf8')); } catch { halter = null; }
  return { halter, mtimeMs: st.mtimeMs };
}

/** Legt die Sperrdatei exklusiv an; eine verwaiste Sperre wird uebernommen. null = besetzt. */
export function nimmSperre(datei, { pid = process.pid, jetzt = new Date(), maxAlterMs = Infinity } = {}) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  for (let versuch = 0; versuch < 3; versuch += 1) {
    try {
      const fd = fs.openSync(datei, 'wx', 0o600);
      fs.writeSync(fd, JSON.stringify({ pid, seit: jetzt.toISOString() }));
      fs.closeSync(fd);
      return { datei, pid, freigeben: () => gibSperreFrei(datei, pid) };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let h;
      try { h = liesHalter(datei); } catch { continue; }
      // Gerade angelegt, Inhalt noch nicht geschrieben: besetzt, nicht wegraeumen.
      if (!h.halter && jetzt.getTime() - h.mtimeMs < 60_000) return null;
      if (h.halter && halterLebt(h.halter, { jetzt, maxAlterMs, mtimeMs: h.mtimeMs })) return null;
      // Uebernahme einer verwaisten Sperre nur mit eigener Uebernahme-Sperre (wx) und erneutem Lesen:
      // Sonst loescht B die frische Sperre, die A gerade an Stelle der verwaisten angelegt hat.
      const guard = `${datei}.uebernahme`;
      try {
        fs.closeSync(fs.openSync(guard, 'wx', 0o600));
      } catch (g) {
        if (g.code !== 'EEXIST') throw g;
        let alt = false;
        try { alt = jetzt.getTime() - fs.statSync(guard).mtimeMs > 60_000; } catch { /* weg */ }
        if (!alt) return null;
        fs.rmSync(guard, { force: true });
        continue;
      }
      try {
        let h2;
        try { h2 = liesHalter(datei); } catch { continue; }
        if (!h2.halter && jetzt.getTime() - h2.mtimeMs < 60_000) return null;
        if (h2.halter && halterLebt(h2.halter, { jetzt, maxAlterMs, mtimeMs: h2.mtimeMs })) return null;
        fs.rmSync(datei, { force: true });
      } finally {
        fs.rmSync(guard, { force: true });
      }
    }
  }
  return null;
}

export function gibSperreFrei(datei, pid = process.pid) {
  try {
    const halter = JSON.parse(fs.readFileSync(datei, 'utf8'));
    if (halter.pid === pid) fs.rmSync(datei, { force: true });
  } catch { /* schon weg */ }
}

export function sperreBesetzt(datei, { jetzt = new Date(), maxAlterMs = Infinity } = {}) {
  try {
    const h = liesHalter(datei);
    if (!h.halter) return jetzt.getTime() - h.mtimeMs < 60_000;
    return halterLebt(h.halter, { jetzt, maxAlterMs, mtimeMs: h.mtimeMs });
  } catch { return false; }
}

export function sperrPfad(privat, lauf) {
  return path.join(routinenDir(privat), lauf, 'sperre');
}

/**
 * Laeuft gerade eine Claude-Routine im Dienst-Checkout? Name des Laufs oder null. Fuer
 * operations/scripts/betrieb-nachziehen.mjs (#1715): solange eine Routine dort
 * `npm run -s …` ausfuehrt, kein Vorspulen, kein npm ci, kein Neustart.
 */
export function routineLaeuft(privat = privatDir(), { jetzt = new Date() } = {}) {
  for (const lauf of Object.keys(LAEUFE)) {
    if (sperreBesetzt(sperrPfad(privat, lauf), { jetzt, maxAlterMs: sperrAlterMs(lauf) })) return lauf;
  }
  return null;
}

// --- Datenstand (ersetzt den Datenteil von shop-zahlen-export) ------------------

/**
 * Der Sync-Dienst erneuert alle 10 Minuten Bestellungen, Kennzahlen, Kunden, Angebote und
 * Warenkoerbe, Lexikon alle 30 Minuten, Bestand stuendlich (operations/scripts/sync-dienst.mjs). Gesund
 * heisst: frischer Gesamtstand, jeder Teil erfolgreich und nicht aelter als seine Grenze.
 */
export const GESUNDHEIT_GRENZEN_MIN = Object.freeze({ gesamt: 60, standard: 60, lexikon: 180, bestand: 180 });

export function pruefeGesundheit(aktualisierung, jetzt = new Date(), grenzen = GESUNDHEIT_GRENZEN_MIN) {
  if (!aktualisierung || !aktualisierung.aktualisiertAm) {
    return { ok: false, art: 'fehlt', meldung: 'aktualisierung.json fehlt oder ist leer – läuft der Sync-Dienst (net.teppich-paradies.sync)?' };
  }
  const alterMin = t => (jetzt.getTime() - Date.parse(t)) / 60_000;
  const gesamt = alterMin(aktualisierung.aktualisiertAm);
  if (!(gesamt <= grenzen.gesamt)) {
    return { ok: false, art: 'alt', meldung: `Sync-Dienst meldet seit ${Math.round(gesamt)} Min. keinen neuen Stand (Grenze ${grenzen.gesamt} Min.).` };
  }
  const fehler = [];
  const alt = [];
  for (const [teil, t] of Object.entries(aktualisierung.teile || {})) {
    if (t?.erfolg === false) fehler.push(`${teil}: ${String(t.meldung || 'Fehler').slice(0, 80)}`);
    else if (t?.zeitpunkt && alterMin(t.zeitpunkt) > (grenzen[teil] ?? grenzen.standard)) alt.push(`${teil} (${Math.round(alterMin(t.zeitpunkt))} Min.)`);
  }
  if (fehler.length) return { ok: false, art: 'teil-fehler', meldung: `Sync-Teil fehlgeschlagen: ${fehler.join(' · ')}` };
  if (alt.length) return { ok: false, art: 'teil-alt', meldung: `Sync-Teil veraltet: ${alt.join(', ')}` };
  return { ok: true, art: null, meldung: `Datenstand frisch (${Math.round(gesamt)} Min. alt, ${Object.keys(aktualisierung.teile || {}).length} Teile ok).` };
}
