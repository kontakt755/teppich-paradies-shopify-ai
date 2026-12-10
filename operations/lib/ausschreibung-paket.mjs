/**
 * Vorbereitungspaket je Ausschreibungs-Treffer (ohne KI, ohne Netz).
 *
 * Nach dem woechentlichen Suchlauf (operations/scripts/ausschreibungen-pruefen.mjs) legt dieser Schritt fuer jeden
 * Treffer ohne Ordner einen Ordner unter $TP_PRIVAT_DIR/ausschreibungen/<kurzname>/ an, mit CHECKLISTE.md
 * (Kopfblock fuer das Control Center, Eignungspruefung, Fristen, Unterlagen, Nachweise, Entscheidung, Abgabe,
 * Nachlauf) und KALKULATION.md (leeres Geruest). Er arbeitet nur mit dem, was status.json schon enthaelt:
 * nichts wird nachgeladen, kein Konto, keine Mail, kein Kalender. Im Vergabeportal klickt, laedt und reicht
 * nur ein Mensch ein. Alles landet im privaten Ordner, nie im Repository.
 *
 * Welche Treffer? Die, die `fuehreZusammen` (docs/ai-dashboard/lib/ausschreibungen.mjs) als "ungeprueft" fuehrt:
 * kein Ordner traegt sie im Kopfblock-Feld `treffer:`, die Frist ist nicht abgelaufen. Nicht nur `neu`:
 * `neu` meint "seit dem letzten Lauf" und liesse jeden Treffer fallen, wenn ein Lauf ausfaellt oder dieser
 * Schritt abgeschaltet war.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fuehreZusammen } from '../../docs/ai-dashboard/lib/ausschreibungen.mjs';
import { kalendertag } from '../../docs/ai-dashboard/lib/kalendertage.mjs';
import { sichereUrl } from '../../docs/ai-dashboard/lib/akquise.mjs';

/** Anfangsstatus im Kopfblock: noch nicht entschieden (die Ansicht zeigt "Beobachten"). */
export const ANFANGSSTATUS = 'beobachten';
export const MAX_NAME = 60;
export const STATUS_ID = 'ausschreibung-paket';

const text = v => (typeof v === 'string' ? v.trim() : '');
const TAG_MS = 86_400_000;
const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// --- Kurzname -----------------------------------------------------------------

const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', Ä: 'ae', Ö: 'oe', Ü: 'ue' };

/** Text -> klein, nur [a-z0-9-], Umlaute umgeschrieben, andere Akzente weg. */
export function slug(s) {
  return String(s || '')
    .replace(/[äöüßÄÖÜ]/g, c => UMLAUT[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Kennung des Verfahrens aus id/Link: Portalkennung (CXP…), TED-Nummer, Portal-Nummer oder Kurz-Hash. */
export function kennung(t) {
  const id = text(t?.id), link = text(t?.link);
  for (const s of [id, link]) {
    const cx = s.split(/[/?&=#;]+/).find(x => /^CX[A-Z0-9]{6,}$/.test(x));
    if (cx) return cx.toLowerCase();
  }
  const ted = id.match(/^(\d{4,})-\d{4}$/);
  if (ted) return ted[1];
  for (const s of [id, link]) {
    const nr = s.match(/[?&]pid=(\d+)/) || s.match(/tenderId\/(\d+)/) || s.match(/\/(\d+)\.html/);
    if (nr) return nr[1].slice(-12);
  }
  const uuid = id.match(/([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  if (uuid) return uuid[1];
  return crypto.createHash('sha1').update(`${id}|${link}`).digest('hex').slice(0, 8);
}

/**
 * Stabiler Ordnername "<ort-oder-auftraggeber>-<kennung>[-<n>]", nur [a-z0-9-], hoechstens MAX_NAME Zeichen.
 * `zusatz` ("-2") steht nur, wenn der Name schon vergeben ist.
 */
export function kurzname(t, zusatz = '') {
  const ort = text(t?.ort).replace(/^\d{5}\s*/, '');
  const schwanz = `${kennung(t).slice(0, 20)}${zusatz}`;
  const platz = MAX_NAME - schwanz.length - 1;
  const voll = slug(ort) || slug(t?.auftraggeber) || 'ausschreibung';
  const grenze = Math.min(platz, 32);
  // Zu lange Namen an einer Wortgrenze kuerzen (kein abgebrochenes Wort wie "aussenste").
  let basis = voll.slice(0, grenze);
  if (voll.length > grenze && voll[grenze] !== '-' && basis.includes('-')) basis = basis.slice(0, basis.lastIndexOf('-'));
  basis = basis.replace(/-+$/, '') || 'ausschreibung';
  return `${basis}-${schwanz}`;
}

// --- Fristen ------------------------------------------------------------------

const datumPlus = (tag, tage) => new Date(Date.parse(`${tag}T12:00:00Z`) + tage * TAG_MS).toISOString().slice(0, 10);
/** Samstag und Sonntag auf den Freitag davor. */
function werktag(tag) {
  const w = new Date(`${tag}T12:00:00Z`).getUTCDay();
  return w === 6 ? datumPlus(tag, -1) : w === 0 ? datumPlus(tag, -2) : tag;
}
const anzeige = tag => {
  const [j, m, t] = tag.split('-');
  return `${WOCHENTAG[new Date(`${tag}T12:00:00Z`).getUTCDay()]} ${t}.${m}.${j}`;
};
const kurz = tag => tag.split('-').reverse().join('.');
const FRIST_TAG = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Terminplan rueckwaerts aus der Abgabefrist. Wochenenden rutschen auf den Freitag davor;
 * liegt ein Termin vor `heute`, steht `ueberfaellig`. Ohne Frist: leere Termine, `fristBekannt: false`.
 * Die Frist selbst ist nie "Vorlauf": die Abgabe im Portal ist am Vortag, spaetestens an der Frist.
 */
export function fristenPlan(frist, heute) {
  if (!FRIST_TAG.test(text(frist))) return { fristBekannt: false, termine: [] };
  const abgabe = werktag(datumPlus(frist, -1));
  const regeln = [
    ['holen', 'Unterlagen im Portal holen (Mensch)', 'Unterlagen holen', heute, false],
    ['eignung', 'Eignung entschieden (bieten / nicht bieten)', 'Eignung entschieden', werktag(datumPlus(frist, -10)), true],
    ['bieterfragen', 'Bieterfragen gestellt (Mensch, im Portal)', 'Bieterfragen', werktag(datumPlus(frist, -7)), true],
    ['preisanfragen', 'Preisanfragen an Lieferanten raus (nur Entwurf, Freigabe durch den Inhaber)', 'Preisanfragen', werktag(datumPlus(frist, -7)), true],
    ['kalkulation', 'Kalkulation intern fertig, Preise freigegeben', 'Kalkulation fertig', werktag(datumPlus(frist, -4)), true],
    ['abgabe', 'Abgabe im Portal (Mensch), spätestens zur Frist', 'Abgabe im Portal', abgabe, true],
  ];
  const termine = regeln.map(([schluessel, was, kurzName, tag, pruefen]) => ({
    schluessel, was, kurzName, tag,
    ueberfaellig: pruefen && tag < heute,
  }));
  return { fristBekannt: true, frist, termine };
}

// --- Kopfblock und Dateien --------------------------------------------------------

/** Ein Wert fuer eine Kopfblock-Zeile: eine Zeile, kein Kommentarende, begrenzt. */
export function einzeilig(s, max = 200) {
  return String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/<!--|-->/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Schluessel fuer `treffer:`: der erste, den `fuehreZusammen` dem Treffer wirklich zuordnet (kein Komma darin). */
export function waehleSchluessel(t) {
  const kandidaten = [text(t?.id), text(t?.link)]
    .concat([text(t?.id), text(t?.link)].flatMap(s => s.split(/[/?&=#;]+/).filter(x => /^CX[A-Z0-9]{6,}$/.test(x))))
    .filter(k => k && !k.includes(',') && !/[\r\n]/.test(k));
  for (const k of kandidaten) {
    const probe = fuehreZusammen({ ordner: [{ name: 'probe', text: `<!-- uebersicht\ntreffer: ${k}\n-->\n` }], status: { treffer: [t] } });
    if (probe.ungeprueft.length === 0) return k;
  }
  return null;
}

function kopfblock(t, schluessel, plan, jetzt, heute) {
  const offen = plan.termine.filter(x => x.schluessel !== 'holen' && !x.ueberfaellig).map(x => `${x.kurzName} bis ${kurz(x.tag)}`);
  const leistung = [text(t.verfahren), text(t.umfang)].filter(Boolean).join(' · ');
  const portal = sichereUrl(t.link);
  const zeilen = [
    ['status', ANFANGSSTATUS],
    ['titel', einzeilig(t.titel) || 'Ohne Titel'],
    ['auftraggeber', einzeilig(t.auftraggeber)],
    ['ort', einzeilig(t.ort)],
    ['leistung', einzeilig(leistung)],
    ['portal', portal ? einzeilig(portal, 500) : ''],
    ['frist', plan.fristBekannt ? plan.frist : ''],
    ['nebenfrist', einzeilig(offen.join('; '), 400)],
    ['stand', `Paket automatisch angelegt am ${kurz(heute)}${text(t.quelle) ? ` (Quelle: ${einzeilig(t.quelle, 60)})` : ''}; Eignung noch nicht geprüft`],
    ['naechster_schritt', 'Eignung prüfen und Unterlagen im Portal holen (Mensch)'],
    ['treffer', schluessel],
  ];
  return `<!-- uebersicht\n${zeilen.filter(([, w]) => w).map(([k, w]) => `${k}: ${w}`).join('\n')}\n-->\n`;
}

const euro = w => `${Math.round(w).toLocaleString('de-DE')} EUR`;

export function checklisteText(t, schluessel, { heute, jetzt = new Date() }) {
  const plan = fristenPlan(t.frist, heute);
  const titel = einzeilig(t.titel) || 'Ohne Titel';
  const kopf = kopfblock(t, schluessel, plan, jetzt, heute);
  const zeile = (k, w) => (w ? `| **${k}** | ${einzeilig(w, 500)} |\n` : '');
  const portal = sichereUrl(t.link);
  const fristen = plan.fristBekannt
    ? `| Wann | Was |\n|---|---|\n${plan.termine.map(x => `| ${x.schluessel === 'holen' ? 'sofort' : anzeige(x.tag)} | ${x.was}${x.ueberfaellig ? ' – **überfällig**' : ''} |\n`).join('')}| **${anzeige(plan.frist)}** | **Angebotsfrist** (laut Suchlauf; im Portal gegenprüfen) |\n`
    : 'Frist unbekannt – im Portal nachsehen und im Kopfblock oben (`frist:`) eintragen. Danach die Termine selbst rückwärts rechnen: Eignung 10 Tage, Bieterfragen und Preisanfragen 7 Tage, Kalkulation 4 Tage vor Abgabe, Abgabe am Vortag.\n';
  return `${kopf}# ${titel}

Automatisch vorbereitet am ${kurz(heute)} aus dem Suchlauf. **Nichts ist geprüft, nichts abgegeben.** Im Vergabeportal klickt, lädt und reicht nur ein Mensch ein; hier wurde nichts aus dem Netz geholt.

| | |
|---|---|
${zeile('Auftraggeber', t.auftraggeber)}${zeile('Ort', t.ort)}${zeile('Verfahren', t.verfahren)}${zeile('Umfang laut Bekanntmachung', t.umfang)}${zeile('Geschätzter Wert', Number(t.wert) > 0 ? euro(Number(t.wert)) : '')}${zeile('Quelle', t.quelle)}${portal ? `| **Portal** | ${portal} |\n` : ''}${zeile('Kennung', schluessel)}

## Eignung prüfen (zuerst)

Sobald die Unterlagen in \`unterlagen/\` liegen, zieht der nächste Suchlauf die Forderungen (Mindestumsatz, Beschäftigte, Referenzen, Versicherung, Sicherheiten …) mit Fundstelle nach \`EIGNUNG.md\` und vergleicht sie mit unseren Eckdaten. Sofort: \`npm run -s ausschreibungen:eignung -- <ordnername>\`. Entscheidet nichts.

- [ ] Entfernung ≤ 50 km um Oranienburg (der Suchlauf filtert vor; Ausführungsort in den Unterlagen gegenprüfen)
  Beleg/Notiz:
- [ ] Leistungsumfang passt (nur Boden: Belag, Untergrund, Sockel/Profile; kein Maler-, Fliesen- oder Trockenbau-Anteil)
  Beleg/Notiz:
- [ ] Kapazität im Ausführungszeitraum vorhanden
  Beleg/Notiz:
- [ ] Geforderte Nachweise und Mindestwerte erfüllbar (Umsatz, Beschäftigte, Referenzen)
  Beleg/Notiz:
- [ ] Nachunternehmer nötig? (Wenn ja: wer, und ist er im Verfahren zugelassen?)
  Beleg/Notiz:

## Fristen (Vorlauf)

${fristen}
Wochenenden sind auf den Freitag davor gezogen. Termine mit „überfällig“ sind schon vorbei: sofort entscheiden, ob es sich noch lohnt.

## Unterlagen

Der Mensch holt sie im Portal und legt sie in den Unterordner \`unterlagen/\` (dieser Schritt lädt nichts).

- [ ] Vergabeunterlagen vollständig geholt (Aufforderung, Bewerbungsbedingungen, Leistungsverzeichnis, Pläne, Vertragsbedingungen)
- [ ] Leistungsverzeichnis lesbar abgelegt (PDF und, falls vorhanden, GAEB)
- [ ] Änderungen und Antworten des Auftraggebers (Bieterinformationen) geprüft
  Beleg/Notiz:

## Nachweise aus der Bietermappe

Allgemeine Nachweise liegen im Ordner \`bietermappe/\`; hier nur abhaken, was dieses Verfahren verlangt.

- [ ] Eigenerklärungen (Eignung, Ausschlussgründe, Tariftreue/Mindestlohn)
- [ ] Unbedenklichkeitsbescheinigungen (Finanzamt, Krankenkassen, Berufsgenossenschaft)
- [ ] Gewerbeanmeldung bzw. Handwerksrolle und Handelsregisterauszug, soweit verlangt
- [ ] Versicherungsnachweis (Betriebshaftpflicht)
- [ ] Referenzen mit Bestätigung des Auftraggebers
- [ ] Nachunternehmererklärung, falls Nachunternehmer eingesetzt werden
- [ ] Formblätter des Auftraggebers ausgefüllt
  Beleg/Notiz:

## Entscheidung

- [ ] bieten
- [ ] nicht bieten
  Grund:
  Entschieden am / von:

Danach im Kopfblock oben \`status:\` setzen (bieten, nicht-geboten, …) und \`stand:\` sowie \`naechster_schritt:\` pflegen.

## Abgabe

Nur der Mensch, im Portal. Keine eigenen AGB beilegen, wenn die Unterlagen es verbieten.

- [ ] Angebot vollständig und geprüft (Preise freigegeben, Nachweise beigefügt)
- [ ] Im Portal abgegeben (Mensch)
- [ ] Eingangsbestätigung bzw. Abgabenachweis hier abgelegt
  Beleg/Notiz:

## Nachlauf

- [ ] Zuschlag oder Absage erhalten (Datum, Inhalt)
- [ ] Bindefrist notiert
  Bindefrist bis:
- [ ] Bei Absage: Preisspiegel anfordern, Ergebnis für spätere Kalkulationen festhalten
- [ ] Bei Zuschlag: Ausführungstermine und Lieferanten planen
`;
}

export function kalkulationText(t) {
  const titel = einzeilig(t.titel) || 'Ohne Titel';
  const abschnitt = name => `## ${name}\n\n\n`;
  return `# Kalkulation – ${titel}

**Preise trägt ein Mensch ein bzw. gibt sie frei.** Dieses Gerüst enthält bewusst keine Werte und keine Annahmen.

## Positionen

| Pos. | Leistung | Menge | Einheit | Material EK | Lohn | Zuschläge | EP | GP |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

${abschnitt('Aufmaß / Mengen')}${abschnitt('Untergrund')}${abschnitt('Belag')}${abschnitt('Sockel / Profile')}${abschnitt('Nebenleistungen')}${abschnitt('An- und Abfahrt')}${abschnitt('Nachunternehmer')}${abschnitt('Risiken / Annahmen')}## Summe

| | Betrag |
|---|---|
| Summe netto | |
| Umsatzsteuer | |
| Summe brutto | |
`;
}

// --- Ablauf ----------------------------------------------------------------------

/** Ordner mit CHECKLISTE.md wie ausschreibungenListe() im Control Center (Kopf reicht). */
function leseOrdner(basis, fsx) {
  const ordner = [];
  for (const e of fsx.readdirSync(basis, { withFileTypes: true }).filter(x => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    try { ordner.push({ name: e.name, text: fsx.readFileSync(path.join(basis, e.name, 'CHECKLISTE.md'), 'utf8').slice(0, 6000) }); } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  return ordner;
}

/**
 * Legt je Treffer ohne Ordner das Paket an. Nichts Vorhandenes wird ueberschrieben (mkdir ohne recursive,
 * Dateien mit Flag wx). `trocken`: nichts schreiben, nur sagen, was angelegt wuerde.
 * deps: { fs, jetzt: () => Date }.
 * Ergebnis: { heute, trocken, angelegt: [{ ordner, id }], uebersprungen: [{ id, grund }], fehler: [{ id, grund }] }.
 */
export function legePaketeAn({ privat, trocken = false, deps = {} }) {
  const fsx = deps.fs || fs;
  const jetzt = deps.jetzt ? deps.jetzt() : new Date();
  const heute = kalendertag(jetzt);
  const basis = path.join(privat, 'ausschreibungen');
  const ergebnis = { heute, trocken, angelegt: [], uebersprungen: [], fehler: [] };
  let status;
  try { status = JSON.parse(fsx.readFileSync(path.join(basis, 'status.json'), 'utf8')); } catch (e) {
    if (e?.code === 'ENOENT') { ergebnis.hinweis = 'status.json fehlt – der Suchlauf hat noch nie geschrieben'; return ergebnis; }
    throw new Error(`status.json nicht lesbar: ${e?.code || e?.message}`);
  }
  const zusammen = fuehreZusammen({ ordner: leseOrdner(basis, fsx), status, heute });
  const nachId = new Map((Array.isArray(status.treffer) ? status.treffer : [])
    .filter(t => t && typeof t === 'object').map(t => [text(t.id) || text(t.link), t]));
  const vergeben = new Set();

  for (const e of zusammen.ungeprueft) {
    const t = nachId.get(e.id);
    if (!t) continue;
    const schluessel = waehleSchluessel(t);
    if (!schluessel) { ergebnis.uebersprungen.push({ id: e.id, grund: 'kein eindeutiger Schlüssel für den Kopfblock' }); continue; }
    try {
      let name = null, verz = null;
      for (let n = 1; n <= 20 && !name; n++) {
        const kandidat = kurzname(t, n > 1 ? `-${n}` : '');
        const pfad = path.join(basis, kandidat);
        if (trocken) {
          if (!fsx.existsSync(pfad) && !vergeben.has(kandidat)) { name = kandidat; verz = pfad; }
        } else {
          try { fsx.mkdirSync(pfad, { mode: 0o700 }); name = kandidat; verz = pfad; } catch (err) { if (err?.code !== 'EEXIST') throw err; }
        }
      }
      if (!name) throw new Error('kein freier Ordnername');
      vergeben.add(name);
      if (!trocken) {
        try {
          fsx.writeFileSync(path.join(verz, 'CHECKLISTE.md'), checklisteText(t, schluessel, { heute, jetzt }), { flag: 'wx', mode: 0o600 });
        } catch (err) {
          try { fsx.rmdirSync(verz); } catch { /* nicht leer: dann bleibt er */ }
          throw err;
        }
        fsx.writeFileSync(path.join(verz, 'KALKULATION.md'), kalkulationText(t), { flag: 'wx', mode: 0o600 });
      }
      ergebnis.angelegt.push({ ordner: name, id: e.id });
    } catch (err) {
      ergebnis.fehler.push({ id: e.id, grund: String(err?.code || err?.message || err).slice(0, 200) });
    }
  }
  return ergebnis;
}

/** Status des Schritts (eigene Datei, atomar, 600): $TP_PRIVAT_DIR/ausschreibung-paket/status.json. */
export function schreibePaketStatus(privat, neu, jetzt = new Date(), fsx = fs) {
  const datei = path.join(privat, STATUS_ID, 'status.json');
  let alt = {};
  try { alt = JSON.parse(fsx.readFileSync(datei, 'utf8')); } catch { alt = {}; }
  const zeit = jetzt.toISOString();
  const stand = { ...alt, ...neu, schema: 1, id: STATUS_ID, zeit, seit: alt.ok === neu.ok && alt.seit ? alt.seit : zeit };
  if (neu.ok === true) stand.letzterErfolg = zeit;
  fsx.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.tmp`;
  fsx.writeFileSync(tmp, `${JSON.stringify(stand, null, 2)}\n`, { mode: 0o600 });
  fsx.renameSync(tmp, datei);
  return stand;
}

/** Kurztext fuer Protokoll und Status: nur Anzahl und Kurznamen. */
export function zusammenfassung(r) {
  const namen = r.angelegt.map(a => a.ordner).join(', ');
  return `${r.trocken ? 'Trockenlauf: würde ' : ''}${r.angelegt.length} Paket(e) ${r.trocken ? 'anlegen' : 'angelegt'}${namen ? ` (${namen})` : ''}, ${r.uebersprungen.length} übersprungen, ${r.fehler.length} Fehler`;
}

/**
 * Der Schritt nach dem Suchlauf. Wirft nie: ein Fehler hier darf den Exit des Suchlaufs nicht aendern;
 * er steht im Protokoll (log) und im eigenen Status. Abschaltbar mit TP_AUSSCHREIBUNG_PAKET=aus.
 * deps: { env, log, fehler, legeAn, jetzt, fs } fuer Tests.
 */
export function paketNachSuchlauf({ privat, trocken = false, deps = {} }) {
  const env = deps.env || process.env;
  const log = deps.log || console.log;
  const fehlerLog = deps.fehler || console.error;
  const jetzt = deps.jetzt ? deps.jetzt() : new Date();
  if (String(env.TP_AUSSCHREIBUNG_PAKET || '').toLowerCase() === 'aus') {
    log('Paket: abgeschaltet (TP_AUSSCHREIBUNG_PAKET=aus)');
    return { ok: true, abgeschaltet: true };
  }
  try {
    const r = (deps.legeAn || legePaketeAn)({ privat, trocken, deps: { fs: deps.fs, jetzt: () => jetzt } });
    const meldung = zusammenfassung(r);
    log(`Paket: ${meldung}`);
    const ok = r.fehler.length === 0;
    if (!ok) fehlerLog(`Paket: Fehler bei ${r.fehler.map(f => `${f.id.slice(0, 60)} (${f.grund})`).join('; ')}`);
    if (!trocken) schreibePaketStatus(privat, { ok, art: ok ? null : 'teilweise', meldung, angelegt: r.angelegt.length, uebersprungen: r.uebersprungen.length, fehler: r.fehler.length }, jetzt, deps.fs);
    return { ok, ergebnis: r };
  } catch (e) {
    const meldung = `Paketschritt fehlgeschlagen: ${String(e?.message || e).slice(0, 200)}`;
    fehlerLog(`Paket: ${meldung}`);
    try { if (!trocken) schreibePaketStatus(privat, { ok: false, art: 'fehler', meldung }, jetzt, deps.fs); } catch (e2) { fehlerLog(`Paket: Status nicht schreibbar: ${String(e2?.message || e2).slice(0, 120)}`); }
    return { ok: false, fehler: meldung };
  }
}
