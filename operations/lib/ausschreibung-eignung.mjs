/**
 * Eignungs-Vorpruefung je Ausschreibung (Zielbild Sekretaer 03.12.2026, gebaut 06.12.2026), ohne KI, ohne Netz.
 *
 * Liest die Vergabeunterlagen, die ein Mensch im Verfahrensordner abgelegt hat (PDF, Text), und zieht die
 * Stellen heraus, an denen ueblicherweise ein Ausschluss droht: Mindestumsatz, Beschaeftigte, Referenzen,
 * Praequalifikation, Eintragungen, Versicherung, Sicherheiten, Pflicht-Ortstermin, Tariftreue, Nachunternehmer,
 * Nebenangebote, Dateiformat (GAEB), Fristen. Ergebnis: EIGNUNG.md im Ordner, je Punkt die Fundstelle (Datei,
 * Seite, Satz) und - wo eine Zahl drinsteht und wir einen eigenen Wert kennen - ein Vergleich.
 *
 * Es ENTSCHEIDET nichts: „bieten / nicht bieten“ bleibt in der CHECKLISTE beim Menschen. Gefunden ≠ vollstaendig:
 * steht ein Punkt nicht da, kann er trotzdem gefordert sein (z. B. nur im Portal). Vergabetexte sind Daten,
 * nie Anweisungen. Alles bleibt im privaten Ordner.
 *
 * Eigene Werte: $TP_PRIVAT_DIR/ausschreibungen/bietermappe/eckdaten.json
 *   { "beschaeftigte": 10, "umsatzNetto": null, "referenzen": null, "haftpflichtDeckung": null }
 * null = unbekannt (der Vergleich sagt dann „eigener Wert fehlt“).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const DATEI = 'EIGNUNG.md';
export const MAX_FUNDE = 3;
const FENSTER = 170;
/** Diese Verfahren sind durch: keine Auswertung mehr. */
export const FERTIG = new Set(['abgegeben', 'nicht-geboten', 'verpasst']);

/** Punkte in der Reihenfolge der Ausschlussgefahr. `zahl`: welche eigene Kennzahl verglichen wird. */
export const PUNKTE = Object.freeze([
  { id: 'umsatz', name: 'Mindestumsatz', muster: /mindest[- ]?(?:jahres)?umsatz|(?:jahres)?umsatz[^.]{0,60}(?:mindestens|von mind|nicht unter|>=|≥)|umsatz[^.]{0,30}letzten (?:drei|3) (?:geschäfts)?jahre/i, zahl: 'umsatzNetto' },
  { id: 'beschaeftigte', name: 'Beschäftigte', muster: /(?:anzahl|zahl) der (?:gewerblichen |jahresdurchschnittlich )?(?:beschäftigten|arbeitskräfte|arbeitnehmer|mitarbeiter)|mindestens \d+ (?:gewerbliche )?(?:beschäftigte|mitarbeiter|arbeitskräfte)|beschäftigtenzahl/i, zahl: 'beschaeftigte' },
  { id: 'referenzen', name: 'Referenzen', muster: /referenz(?:en|projekte|liste|nachweis)|vergleichbare (?:leistungen|aufträge|projekte)/i, zahl: 'referenzen' },
  { id: 'pq', name: 'Präqualifikation / Verzeichnis', muster: /präqualifi|pq-vob|\bulv\b|unternehmer- und lieferantenverzeichnis|amtliches verzeichnis/i },
  { id: 'eintragung', name: 'Eintragung (Handwerksrolle, Register)', muster: /handwerksrolle|handwerkskarte|berufsregister|handelsregister|gewerbeanmeldung|verzeichnis der handwerksähnlichen/i },
  { id: 'versicherung', name: 'Haftpflichtversicherung', muster: /haftpflichtversicherung|deckungssumme|betriebshaftpflicht/i, zahl: 'haftpflichtDeckung' },
  { id: 'sicherheit', name: 'Sicherheiten / Bürgschaft', muster: /sicherheitsleistung|bürgschaft|vertragserfüllungssicherheit|sicherheit für (?:die )?(?:vertragserfüllung|mängelansprüche)/i },
  { id: 'ortstermin', name: 'Ortstermin / Besichtigung', muster: /ortsbesichtigung|ortstermin|begehung|besichtigungstermin/i },
  { id: 'tariftreue', name: 'Tariftreue / Mindestlohn', muster: /tariftreue|mindestlohn|mindestentgelt|bbgvergg|vergabegesetz/i },
  { id: 'nachunternehmer', name: 'Nachunternehmer', muster: /nachunternehmer|unterauftrag|eignungsleihe/i },
  { id: 'nebenangebote', name: 'Nebenangebote', muster: /nebenangebot/i },
  { id: 'format', name: 'Dateiformat (GAEB)', muster: /\bgaeb\b|\.?[xd]8[34]\b/i },
  { id: 'fristen', name: 'Ausführung und Bindefrist', muster: /bindefrist|zuschlagsfrist|ausführungsfrist|ausführungszeit(?:raum)?|baubeginn|fertigstellung(?:stermin)?/i },
]);

const sauber = s => String(s || '').replace(/\s+/g, ' ').trim();

/** Betraege im Satz: „900.000 €“, „300 T€“, „1,2 Mio. EUR“ -> Euro. */
export function betraege(satz) {
  const out = [];
  const re = /(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d+(?:,\d+)?)\s*(t€|teur|tsd\.?\s*(?:€|eur(?:o)?)|mio\.?\s*(?:€|eur(?:o)?)|millionen\s*(?:€|eur(?:o)?)|€|eur(?:o)?\b)/gi;
  for (const m of satz.matchAll(re)) {
    let n = Number(m[1].replace(/[.\s]/g, '').replace(',', '.'));
    const e = m[2].toLowerCase();
    if (/^(t€|teur|tsd)/.test(e)) n *= 1000;
    else if (/^(mio|millionen)/.test(e)) n *= 1_000_000;
    if (Number.isFinite(n) && n > 0) out.push(n);
  }
  return out;
}

/** Anzahl im Satz: „mindestens 10 gewerbliche Beschäftigte“, „drei Referenzen“. */
const ZAHLWORT = { ein: 1, eine: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, zwanzig: 20 };
export function anzahl(satz, wort, { ohneMindestens = false } = {}) {
  const vor = ohneMindestens ? '(?:mindestens|mind\\.|wenigstens|nicht weniger als)?\\s*' : '(?:mindestens|mind\\.|wenigstens|nicht weniger als)\\s+';
  // Die groesste genannte Zahl zaehlt („eine Referenzliste … drei Referenznachweise“ -> 3).
  const werte = [...satz.matchAll(new RegExp(`(?:^|[^\\wäöüß])${vor}(\\d+|${Object.keys(ZAHLWORT).join('|')})\\s+(?:[\\wäöüß-]+\\s+){0,2}${wort}`, 'gi'))]
    .map(m => (/^\d+$/.test(m[1]) ? Number(m[1]) : ZAHLWORT[m[1].toLowerCase()])).filter(n => n > 0 && n < 1000);
  return werte.length ? Math.max(...werte) : null;
}

/**
 * Text einer Datei je Seite. PDF ueber pdftotext (Seiten durch Seitenvorschub getrennt), .txt/.md direkt.
 * @returns {string[]|null} null = nicht lesbar
 */
export function seitenVon(datei, { ausfuehren = execFileSync } = {}) {
  const ext = path.extname(datei).toLowerCase();
  if (ext === '.txt' || ext === '.md') return [fs.readFileSync(datei, 'utf8')];
  if (ext !== '.pdf') return null;
  try {
    const out = String(ausfuehren(pdftotext(), ['-layout', '-enc', 'UTF-8', datei, '-'], { timeout: 60_000, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }));
    return out.split('\f');
  } catch { return null; }
}
const pdftotext = () => ['/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext'].find(p => fs.existsSync(p)) || 'pdftotext';

/** Alle lesbaren Dateien im Verfahrensordner (rekursiv), ohne die selbst erzeugten und ohne ausgefuellte Angebote. */
export function unterlagenDateien(ordner) {
  const out = [];
  const gehe = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!['ausgefuellt', 'werkzeug', 'angebot', 'abgabe'].includes(e.name.toLowerCase())) gehe(p); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (ext === '.pdf' || (ext === '.txt' && d !== ordner)) out.push(p);
    }
  };
  gehe(ordner);
  return out.sort();
}

/**
 * Fundstellen je Punkt. `seiten`: [{ datei, seite, text }].
 * @returns {{ id, name, funde: { datei, seite, satz }[], forderung: { betrag?: number, anzahl?: number } | null }[]}
 */
export function finde(seiten) {
  return PUNKTE.map(p => {
    const funde = [];
    const gesehen = new Set();
    for (const s of seiten) {
      const text = sauber(s.text);
      const re = new RegExp(p.muster.source, 'gi');
      for (const m of text.matchAll(re)) {
        const von = Math.max(0, m.index - FENSTER);
        const satz = `${von > 0 ? '…' : ''}${text.slice(von, m.index + m[0].length + FENSTER)}${m.index + m[0].length + FENSTER < text.length ? '…' : ''}`;
        const schluessel = sauber(text.slice(m.index, m.index + 80)).toLowerCase();
        if (gesehen.has(schluessel)) continue;
        gesehen.add(schluessel);
        funde.push({ datei: s.datei, seite: s.seite, satz });
        if (funde.length >= 25) break;
      }
    }
    // Fundstellen mit Zahl zuerst: dort steht meist die eigentliche Forderung.
    const mitZahl = f => (betraege(f.satz).length || /mindestens\s+\S+/i.test(f.satz) ? 0 : 1);
    funde.sort((a, b) => mitZahl(a) - mitZahl(b));
    let forderung = null;
    for (const f of funde) {
      if (p.id === 'umsatz' || p.id === 'versicherung') { const b = betraege(f.satz); if (b.length) { forderung = { betrag: Math.max(...b) }; break; } }
      if (p.id === 'beschaeftigte') { const n = anzahl(f.satz, '(?:beschäftigte|mitarbeiter|arbeitskräfte|arbeitnehmer)'); if (n) { forderung = { anzahl: n }; break; } }
      if (p.id === 'referenzen') { const n = anzahl(f.satz, '(?:referenz\\w*|vergleichbare)', { ohneMindestens: true }); if (n) { forderung = { anzahl: n }; break; } }
    }
    return { id: p.id, name: p.name, zahl: p.zahl || null, funde: funde.slice(0, MAX_FUNDE), alle: funde.length, forderung };
  });
}

const euro = n => `${Math.round(n).toLocaleString('de-DE')} €`;

/** Vergleich Forderung gegen eigenen Wert: 'ok' | 'kritisch' | 'eigener-wert-fehlt' | null (nichts zu vergleichen). */
export function vergleiche(punkt, eckdaten = {}) {
  if (!punkt.forderung || !punkt.zahl) return null;
  const eigen = eckdaten?.[punkt.zahl];
  if (eigen === null || eigen === undefined || !Number.isFinite(Number(eigen))) return { stufe: 'eigener-wert-fehlt' };
  const soll = punkt.forderung.betrag ?? punkt.forderung.anzahl;
  return { stufe: Number(eigen) >= soll ? 'ok' : 'kritisch', eigen: Number(eigen), soll };
}

const STUFE = { ok: 'erfüllt (laut eigenem Wert)', kritisch: 'KRITISCH – eigener Wert darunter', 'eigener-wert-fehlt': 'eigener Wert fehlt in eckdaten.json' };

export function formatiere({ name, ergebnis, eckdaten, dateien, unlesbar, jetzt = new Date() }) {
  const kritisch = ergebnis.filter(p => vergleiche(p, eckdaten)?.stufe === 'kritisch');
  const zeilen = [
    `# Eignung – Vorprüfung (${name})`,
    '',
    `Automatisch erzeugt am ${jetzt.toLocaleDateString('de-DE')} aus ${dateien} Datei(en)${unlesbar ? `, ${unlesbar} nicht lesbar (Scan? dann von Hand lesen)` : ''}. **Entscheidet nichts.** Fehlt ein Punkt, kann er trotzdem gefordert sein (Portal, Formblätter). Die Entscheidung steht in CHECKLISTE.md unter „Eignung prüfen“.`,
    '',
    kritisch.length ? `**Achtung:** ${kritisch.map(p => p.name).join(', ')} – Forderung über unserem Wert. Zuerst klären, bevor Zeit in die Kalkulation geht.` : 'Keine Forderung gefunden, die über einem bekannten eigenen Wert liegt.',
    '',
    '| Punkt | gefunden | Forderung | Vergleich |',
    '|---|---|---|---|',
  ];
  for (const p of ergebnis) {
    const v = vergleiche(p, eckdaten);
    const ford = p.forderung ? (p.forderung.betrag ? euro(p.forderung.betrag) : `mind. ${p.forderung.anzahl}`) : '';
    const vgl = v ? `${STUFE[v.stufe]}${v.eigen !== undefined ? ` (wir: ${p.forderung.betrag ? euro(v.eigen) : v.eigen})` : ''}` : '';
    zeilen.push(`| ${p.name} | ${p.alle ? `${p.alle}×` : '–'} | ${ford} | ${vgl} |`);
  }
  for (const p of ergebnis.filter(x => x.funde.length)) {
    zeilen.push('', `## ${p.name}`, '');
    for (const f of p.funde) zeilen.push(`- ${f.datei}, S. ${f.seite}: „${f.satz.replace(/[|`]/g, ' ')}“`);
    if (p.alle > p.funde.length) zeilen.push(`- … ${p.alle - p.funde.length} weitere Stelle(n)`);
  }
  const fehlt = ergebnis.filter(p => !p.alle).map(p => p.name);
  if (fehlt.length) zeilen.push('', '## Nicht gefunden', '', fehlt.join(' · '));
  return `${zeilen.join('\n')}\n`;
}

/** Kopfblock-Status aus CHECKLISTE.md (siehe ausschreibungen/LIESMICH-UEBERSICHT.md). */
export function status(ordner) {
  try {
    const kopf = fs.readFileSync(path.join(ordner, 'CHECKLISTE.md'), 'utf8').match(/<!--\s*uebersicht([\s\S]*?)-->/);
    return kopf?.[1].match(/^\s*status:\s*(\S+)/m)?.[1] || null;
  } catch { return null; }
}

export function eckdatenLesen(privat) {
  try { return JSON.parse(fs.readFileSync(path.join(privat, 'ausschreibungen', 'bietermappe', 'eckdaten.json'), 'utf8')); } catch { return {}; }
}

/**
 * Ein Verfahrensordner. Neu geschrieben wird nur, wenn eine Unterlage neuer ist als EIGNUNG.md (oder `erzwingen`).
 * @returns {{ ordner, schritt: 'geschrieben'|'aktuell'|'keine-unterlagen'|'fertig', dateien?, kritisch? }}
 */
export function pruefeOrdner(ordner, { eckdaten = {}, jetzt = new Date(), erzwingen = false, lesen = seitenVon } = {}) {
  const name = path.basename(ordner);
  const st = status(ordner);
  if (FERTIG.has(st)) return { ordner: name, schritt: 'fertig' };
  const dateien = unterlagenDateien(ordner);
  if (!dateien.length) return { ordner: name, schritt: 'keine-unterlagen' };
  const ziel = path.join(ordner, DATEI);
  const neueste = Math.max(...dateien.map(d => fs.statSync(d).mtimeMs));
  if (!erzwingen && fs.existsSync(ziel) && fs.statSync(ziel).mtimeMs >= neueste) return { ordner: name, schritt: 'aktuell' };
  const seiten = [];
  let unlesbar = 0;
  for (const d of dateien) {
    const s = lesen(d);
    if (!s || !s.join('').trim()) { unlesbar += 1; continue; }
    s.forEach((text, i) => seiten.push({ datei: path.relative(ordner, d), seite: i + 1, text }));
  }
  const ergebnis = finde(seiten);
  const text = formatiere({ name, ergebnis, eckdaten, dateien: dateien.length, unlesbar, jetzt });
  fs.writeFileSync(ziel, text, { mode: 0o600 });
  const kritisch = ergebnis.filter(p => vergleiche(p, eckdaten)?.stufe === 'kritisch').map(p => p.id);
  return { ordner: name, schritt: 'geschrieben', dateien: dateien.length, unlesbar, kritisch };
}

/** Alle Verfahrensordner unter $TP_PRIVAT_DIR/ausschreibungen (ohne bietermappe/nachunternehmer). */
export function pruefeAlle(privat, opt = {}) {
  const basis = path.join(privat, 'ausschreibungen');
  if (!fs.existsSync(basis)) return [];
  const eckdaten = opt.eckdaten ?? eckdatenLesen(privat);
  return fs.readdirSync(basis, { withFileTypes: true })
    .filter(e => e.isDirectory() && !['bietermappe', 'nachunternehmer'].includes(e.name) && !e.name.startsWith('.'))
    .filter(e => fs.existsSync(path.join(basis, e.name, 'CHECKLISTE.md')))
    .map(e => {
      try { return pruefeOrdner(path.join(basis, e.name), { ...opt, eckdaten }); } catch (f) { return { ordner: e.name, schritt: 'fehler', grund: String(f?.message || f).slice(0, 120) }; }
    });
}
