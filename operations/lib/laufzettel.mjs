/**
 * Laufzettel je Laden-Auftrag (Inhaber 08.12.2026, Issue #2850): Kommt eine Auftragsbestaetigung (AB) eines
 * Lieferanten fuer einen Laden-Auftrag oder steht ein Kalendertermin mit AG-Nummer an, entsteht genau EIN Laufzettel:
 * Dropbox-Ordner /Auftraege/<Jahr>/<AG-Nr> <Name> + Dateianfrage (Upload ohne Konto), PDF mit QR, Mail an verkauf@,
 * Kopie des PDFs im Auftragsordner. Reines Skript, keine KI.
 *
 * Ausloeser
 *   1. AB (Belegablage lieferbelege/belege.json, art "ab"): Shop-ABs (Bestellnummer "#1234" in Betreff, Text, Anhang
 *      oder PDF) und Muster-ABs fallen raus. Zuordnung: AG-Nummer in Betreff/Kommission/PDF-Text, sonst genau EIN
 *      kommender Kalendertermin mit demselben Kundennamen, sonst (mit Lexware-Schluessel) genau EIN Lexware-Angebot
 *      der letzten 120 Tage zu diesem Namen. Nichts Eindeutiges -> kein Zettel; der Kalender faengt es auf.
 *   2. Kalender (geheime iCal-Adressen): Termin mit AG-Nummer in den naechsten `vorlaufTage` Tagen ohne Zettel.
 *      Deckt Lagerware ohne AB und nicht zuordenbare ABs ab. Kalendertermin = Auftrag angenommen (Inhaber 08.12.).
 *
 * Dateien unter $TP_PRIVAT_DIR/laufzettel/ (nie im Repository, Kundendaten):
 *   einstellungen.json  { aktiv, an, ab, kalenderIcs: [url], vorlageDir, python, vorlaufTage, eigenePlz: [] }
 *                       aktiv fehlt/false = nur vorbereiten (nichts in Dropbox, keine Mail)
 *   dropbox.json        { appKey, refreshToken }   (chmod 600; `npm run laufzettel -- dropbox-start|dropbox-code`)
 *   lexware.json        { apiKey }                  (chmod 600; optional)
 *   register.json       Register je AG-Nummer + gesehene Belege (Journal: reserviert -> gesendet | unklar)
 *   pdf/<AG>.pdf        erzeugte Zettel
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const VORLAUF_TAGE = 42; // Zettel, sobald der Termin steht: die Ware kommt oft Wochen vorher
export const LEXWARE_TAGE = 120;
export const ZETTEL_JE_LAUF = 10;
const TAG_MS = 86_400_000;

export const privatDirVon = dir => dir || process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
export const ordner = dir => path.join(privatDirVon(dir), 'laufzettel');
export const einstellungenPfad = dir => path.join(ordner(dir), 'einstellungen.json');
export const registerPfad = dir => path.join(ordner(dir), 'register.json');
export const dropboxPfad = dir => path.join(ordner(dir), 'dropbox.json');
export const lexwarePfad = dir => path.join(ordner(dir), 'lexware.json');
export const belegePfad = dir => path.join(privatDirVon(dir), 'lieferbelege', 'belege.json');

export function leseJson(file, vorgabe) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e?.code === 'ENOENT') return vorgabe; throw e; }
}
export function schreibeJson(file, wert) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(wert, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
/** Geheimnis-Datei nur lesen, wenn sie nur fuer den Benutzer lesbar ist. */
export function leseGeheim(file) {
  let st; try { st = fs.statSync(file); } catch { return null; }
  if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) return { unsicher: true };
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// ---------- reine Funktionen ----------

export const normalisiere = s => String(s ?? '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** AG-Nummern ("AG902", "AG 902", "AG-902", "AG: 902") -> ["AG902"]. */
export function agNummern(text) {
  const aus = new Set();
  for (const m of String(text ?? '').matchAll(/\bAG\s*[-.:#]?\s*(\d{3,5})\b/gi)) aus.add(`AG${Number(m[1])}`);
  return [...aus];
}

const SHOP_NR = /#\d{3,5}\b/;
const MUSTER = /\b(hand)?muster|kollektion|musterbestellung/i;
/** Woerter, die nie ein Kundenname sind (Firmen, Anreden, Belegwoerter). */
const KEIN_NAME = new Set(['herr', 'frau', 'fam', 'familie', 'kom', 'komm', 'kommission', 'tel', 'telefonisch', 'teppich', 'paradies',
  'oranienburg', 'gmbh', 'lager', 'laden', 'auftrag', 'bestellung', 'referenz', 'ihre', 'unsere', 'verlegen', 'lieferung', 'abholung',
  'mit', 'und', 'fuer', 'von', 'der', 'die', 'das', 'nach', 'mass', 'rolle', 'rot', 'grau', 'anthrazit', 'beige', 'nadelvlies',
  'pvc', 'vinyl', 'teppichboden', 'sprühkleber', 'spruehkleber', 'kleber', 'treppe', 'stufen', 'oder', 'den', 'dem', 'des']);

/** Kandidaten fuer Kundennamen: Woerter mit mind. 4 Buchstaben, ohne Fuellwoerter. */
export function nameWoerter(text) {
  return [...new Set(normalisiere(text).split(/[^a-z]+/).filter(w => w.length >= 4 && !KEIN_NAME.has(w)))];
}

/** Kommissions-Zeilen aus einem PDF-Text ("Kommission: Beispiel", "Ihre Referenz ...", "KOM. TESTKUNDE"). */
export function kommissionAusText(text) {
  const zeilen = [];
  for (const m of String(text ?? '').matchAll(/(?:kommission|komm?\.|ihre\s+referenz|ihr\s+zeichen|bestellzeichen|bauvorhaben|referenz)\s*[:.]?\s*([^\n]{2,60})/gi)) zeilen.push(m[1].trim());
  return zeilen;
}

/**
 * Einordnung einer AB: 'shop' | 'muster' | 'kandidat' | 'keine-ab'.
 */
export function abArt(beleg) {
  if (!beleg || beleg.art !== 'ab') return 'keine-ab';
  const r = beleg.refs || {};
  const nummern = [...(r.betreffNummern || []), ...(r.textNummern || []), ...(r.anhangNummern || []), ...(r.pdfNummern || [])];
  if (nummern.some(n => SHOP_NR.test(String(n))) || SHOP_NR.test(beleg.betreff || '')) return 'shop';
  if (MUSTER.test(`${beleg.betreff || ''} ${r.kommission || ''}`)) return 'muster';
  return 'kandidat';
}

/** iCal-Text -> Termine { uid, start (ISO-Datum JJJJ-MM-TT), summary, description, location }. Wiederholungen werden ignoriert. */
export function leseIcs(text) {
  const zeilen = String(text ?? '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const aus = []; let e = null;
  const wert = z => z.slice(z.indexOf(':') + 1).replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
  for (const z of zeilen) {
    if (z === 'BEGIN:VEVENT') e = {};
    else if (z === 'END:VEVENT') { if (e && e.start && !e.rrule && e.status !== 'CANCELLED') aus.push(e); e = null; }
    else if (e) {
      const k = z.split(/[;:]/)[0];
      if (k === 'UID') e.uid = wert(z);
      else if (k === 'SUMMARY') e.summary = wert(z);
      else if (k === 'DESCRIPTION') e.description = wert(z).replace(/<[^>]+>/g, '\n');
      else if (k === 'LOCATION') e.location = wert(z);
      else if (k === 'RRULE') e.rrule = true;
      else if (k === 'STATUS') e.status = wert(z);
      else if (k === 'DTSTART') {
        const v = wert(z);
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2})?(Z)?/.exec(v);
        if (m) {
          if (m[6]) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])); e.start = berlinDatum(d); e.zeit = berlinZeit(d); }
          else { e.start = `${m[1]}-${m[2]}-${m[3]}`; if (m[4]) e.zeit = `${m[4]}:${m[5]}`; }
        }
      }
    }
  }
  return aus;
}
export const berlinDatum = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
const berlinZeit = d => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(d);

const WOTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export function terminText(datum, zeit) {
  if (!datum) return '';
  const d = new Date(`${datum}T12:00:00Z`);
  return `${WOTAG[d.getUTCDay()]} ${datum.slice(8, 10)}.${datum.slice(5, 7)}.${zeit && zeit !== '00:00' ? ` ${zeit}` : ''}`;
}

/** Name aus einem Termin: "AG901 · Beispiel · PVC verlegen" -> Beispiel; sonst "Kunde: …"/"Kundin: Frau Platzhalter" aus der Beschreibung. */
export function terminName(t) {
  const teile = String(t.summary || '').split('·').map(s => s.trim()).filter(Boolean);
  if (teile.length >= 3 && agNummern(teile[0]).length) return teile[1];
  const m = /(?:kunde|kundin)[^:\n]*:\s*(?:herr|frau|fam\.?|familie)?\s*([^\n;(]{2,60})/i.exec(t.description || '');
  if (m) return m[1].replace(/\s*\(.*$/, '').replace(/;.*$/, '').replace(/\s+kundennummer.*$/i, '').trim();
  return '';
}
/** Ort aus "Strasse 1, 16515 Oranienburg, 2. OG" -> Oranienburg. */
export function terminOrt(t) {
  const m = /\b\d{5}\s+([A-Za-zÄÖÜäöüß.\- ]{2,40})/.exec(t.location || t.description || '');
  return m ? m[1].trim().replace(/\s+(OT|EG|OG)\b.*$/i, '') : '';
}
export function terminArbeit(t) {
  const teile = String(t.summary || '').split('·').map(s => s.trim()).filter(Boolean);
  if (teile.length >= 3) return teile.slice(2).join(' · ');
  return String(t.summary || '').replace(/\bAG\s*[-.:#]?\s*\d{3,5}\b/gi, '').trim();
}

/** Kommende Kalender-Auftraege mit AG-Nummer, je Nummer der frueheste Termin. */
export function kalenderAuftraege(termine, { heute, bisTage = 120 } = {}) {
  const ab = heute, bis = berlinDatum(new Date(Date.parse(`${heute}T12:00:00Z`) + bisTage * TAG_MS));
  const je = new Map();
  for (const t of termine) {
    if (t.start < ab || t.start > bis) continue;
    if (/^\s*Büro\b/i.test(t.summary || '')) continue; // Bueroerinnerung (z. B. Ware bestellen), kein Einsatz
    const nr = agNummern(`${t.summary || ''}\n${t.description || ''}`)[0];
    if (!nr) continue;
    const alt = je.get(nr);
    if (!alt || t.start < alt.start) je.set(nr, { nr, start: t.start, zeit: t.zeit || '', name: terminName(t), ort: terminOrt(t), arbeit: terminArbeit(t) });
  }
  return [...je.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Ordnet eine AB einem Auftrag zu.
 * @returns {{nr, quelle} | {nr: null, grund}}
 */
export function ordneZu({ beleg, pdfText = '', auftraege = [] }) {
  const r = beleg.refs || {};
  const text = `${beleg.betreff || ''}\n${r.kommission || ''}\n${pdfText}`;
  const nummern = agNummern(text);
  if (nummern.length === 1) return { nr: nummern[0], quelle: 'ag-nummer' };
  if (nummern.length > 1) return { nr: null, grund: 'mehrere AG-Nummern' };
  const woerter = new Set(nameWoerter([r.kommission || '', ...kommissionAusText(pdfText)].join(' ')));
  if (!woerter.size) return { nr: null, grund: 'kein Name' };
  const treffer = auftraege.filter(a => nameWoerter(a.name).some(w => woerter.has(w)));
  if (treffer.length === 1) return { nr: treffer[0].nr, quelle: 'kalender-name' };
  return { nr: null, grund: treffer.length ? 'Name mehrdeutig' : 'Name nicht im Kalender', woerter: [...woerter] };
}

/** Ordner- und Dateiname: nur sichere Zeichen. */
export function ordnerName(nr, name) {
  const n = String(name || '').replace(/^(herr|frau|fam\.?|familie)\s+/i, '').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return n ? `${nr} ${n}` : nr;
}

export function zettelDaten(a) {
  const kunde = [[a.name, a.ort].filter(Boolean).join(', '), a.arbeit].filter(Boolean).join(' – ');
  return { nr: a.nr, kunde, termin: terminText(a.start, a.zeit), url: a.url };
}

export function zettelMail(a) {
  const termin = terminText(a.start, a.zeit);
  const betreff = `[LAUFZETTEL] ${a.nr}${a.name ? ` · ${a.name}` : ''}${termin ? ` · ${termin}` : ''}`;
  const text = [
    `Laufzettel für ${a.nr}${a.name ? ` (${a.name})` : ''} – bitte ausdrucken und oben auf den Auftrag legen.`,
    '',
    termin ? `Termin: ${termin}` : 'Termin: steht noch nicht im Kalender',
    a.anlass === 'ab' ? 'Anlass: Auftragsbestätigung des Lieferanten ist eingegangen – Ware kommt bald.' : 'Anlass: Termin steht bald an.',
    '',
    'Fotos und Videos: QR-Code oben rechts auf dem Zettel mit dem Handy scannen und hochladen.',
    'Die Bilder landen automatisch im Dropbox-Ordner des Auftrags.',
    '',
    'Diese Mail kommt automatisch. Fehlt ein Zettel, in Thunderbird nach der Auftragsnummer suchen.',
  ].join('\n');
  return { betreff, text };
}

// ---------- Dropbox (feste API, kein Konnektor) ----------

export function dropboxArg(obj) {
  return JSON.stringify(obj).replace(/[\u007f-￿]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function dropboxKlient({ appKey, refreshToken }, { fetch: f = fetch } = {}) {
  let token = null;
  async function zugang() {
    if (token) return token;
    const r = await f('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: appKey }),
    });
    if (!r.ok) throw new Error(`Dropbox-Anmeldung fehlgeschlagen (${r.status})`);
    token = (await r.json()).access_token; return token;
  }
  async function api(pfad, body) {
    const r = await f(`https://api.dropboxapi.com/2/${pfad}`, { method: 'POST', headers: { Authorization: `Bearer ${await zugang()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* Text */ }
    return { ok: r.ok, status: r.status, j, t };
  }
  return {
    async ordner(pfad) {
      const r = await api('files/create_folder_v2', { path: pfad, autorename: false });
      if (r.ok || (r.status === 409 && /conflict/.test(r.t))) return true;
      throw new Error(`Dropbox-Ordner nicht angelegt (${r.status})`);
    },
    async dateianfrage(titel, ziel, beschreibung) {
      const r = await api('file_requests/create', { title: titel, destination: ziel, open: true, description: beschreibung });
      if (!r.ok || !r.j?.url) throw new Error(`Dropbox-Dateianfrage nicht angelegt (${r.status})`);
      return r.j.url;
    },
    async hochladen(pfad, inhalt) {
      const r = await f('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST', headers: { Authorization: `Bearer ${await zugang()}`, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': dropboxArg({ path: pfad, mode: 'overwrite', mute: true }) }, body: inhalt,
      });
      if (!r.ok) throw new Error(`Dropbox-Upload fehlgeschlagen (${r.status})`);
      return true;
    },
  };
}

// ---------- Lexware (optional, oeffentliche API) ----------

/** Genau ein Angebot/eine Rechnung der letzten Tage zu einem der Namen -> AG-Nummer, sonst null. */
export async function lexwareSuche({ apiKey }, woerter, { heute, fetch: f = fetch } = {}) {
  const von = berlinDatum(new Date(Date.parse(`${heute}T12:00:00Z`) - LEXWARE_TAGE * TAG_MS));
  const nummern = new Set();
  for (const w of woerter.slice(0, 3)) {
    const q = new URLSearchParams({ voucherType: 'quotation,invoice', voucherStatus: 'open,accepted,paid,paidoff,draft', contactName: w, voucherDateFrom: von, size: '50' });
    const r = await f(`https://api.lexware.io/v1/voucherlist?${q}`, { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Lexware-Suche fehlgeschlagen (${r.status})`);
    for (const v of (await r.json()).content || []) for (const n of agNummern(v.voucherNumber)) nummern.add(n);
    await new Promise(res => setTimeout(res, 600)); // Lexware: hoechstens 2 Aufrufe je Sekunde
  }
  return nummern.size === 1 ? [...nummern][0] : null;
}

// ---------- Lauf ----------

/**
 * Ein Lauf. Abhaengigkeiten sind einsetzbar (Tests):
 *   holeIcs(url) -> Text · holePdfTexte(belege) -> {id: [text]} | null · erzeugePdf(daten, ziel, einst) · senden(mail) · dropbox · lexware
 */
export async function laufzettelLauf({ dir, jetzt = new Date(), trocken = false, deps = {} } = {}) {
  const privat = privatDirVon(dir);
  const einst = leseJson(einstellungenPfad(privat), {});
  const aktiv = einst.aktiv === true && !trocken;
  const reg = leseJson(registerPfad(privat), { version: 1, auftraege: {}, belege: {} });
  reg.auftraege ||= {}; reg.belege ||= {};
  const sichern = () => { if (!trocken) schreibeJson(registerPfad(privat), reg); };
  const heute = berlinDatum(jetzt);
  const stichtag = Number.isFinite(Date.parse(einst.ab)) ? Date.parse(einst.ab) : jetzt.getTime() - 3 * TAG_MS;
  const vorlauf = Number.isFinite(einst.vorlaufTage) ? einst.vorlaufTage : VORLAUF_TAGE;
  const bericht = { aktiv, kalender: 0, abNeu: 0, zugeordnet: 0, offen: [], neu: [], fehler: [] };

  // Kalender
  let termine = [];
  let kalenderGestoert = false;
  for (const url of einst.kalenderIcs || []) {
    try { termine.push(...leseIcs(await deps.holeIcs(url))); } catch (e) { kalenderGestoert = true; bericht.fehler.push(`Kalender: ${String(e?.message || e).slice(0, 80)}`); }
  }
  const auftraege = kalenderAuftraege(termine, { heute });
  bericht.kalender = auftraege.length;
  const jeNr = new Map(auftraege.map(a => [a.nr, a]));

  // ABs
  const belege = Object.values(leseJson(belegePfad(privat), { belege: {} }).belege || {})
    .filter(b => b.art === 'ab' && !reg.belege[b.id] && Date.parse(b.aufgenommenAm || b.datum) >= stichtag);
  const kandidaten = [];
  for (const b of belege) {
    const art = abArt(b);
    if (art !== 'kandidat') { reg.belege[b.id] = { ergebnis: art, am: jetzt.toISOString() }; continue; }
    kandidaten.push(b);
  }
  bericht.abNeu = kandidaten.length;
  let texte = {};
  if (kandidaten.length && deps.holePdfTexte) {
    try { texte = (await deps.holePdfTexte(kandidaten)) || {}; } catch (e) { bericht.fehler.push(`PDF: ${String(e?.message || e).slice(0, 80)}`); }
  }
  const ausAb = new Map();
  for (const b of kandidaten) {
    const pdfText = (texte[b.id] || []).join('\n');
    let z = ordneZu({ beleg: b, pdfText, auftraege });
    if (!z.nr && z.woerter?.length && deps.lexware) {
      try { const nr = await deps.lexware(z.woerter, { heute }); if (nr) z = { nr, quelle: 'lexware' }; } catch (e) { bericht.fehler.push(`Lexware: ${String(e?.message || e).slice(0, 80)}`); }
    }
    // PDF noch nicht gelesen (Postfach-Abruf fehlgeschlagen): naechster Lauf versucht es erneut.
    if (!z.nr && !texte[b.id] && deps.holePdfTexte && jetzt.getTime() - Date.parse(b.aufgenommenAm || b.datum) < 2 * TAG_MS) continue;
    // zettel 'offen': bei Schalter an steht der Zettel aus, bis reg.auftraege[nr] gesetzt ist (siehe unten).
    reg.belege[b.id] = { ergebnis: z.nr ? 'zugeordnet' : 'offen', nr: z.nr || null, quelle: z.quelle || null, grund: z.grund || null, am: jetzt.toISOString(), zettel: z.nr && aktiv ? 'offen' : undefined };
    if (z.nr) { bericht.zugeordnet += 1; if (!ausAb.has(z.nr)) ausAb.set(z.nr, b); } else bericht.offen.push(`${b.betreff?.slice(0, 50) || b.id}: ${z.grund}`);
  }
  // AB-Zettel aus frueheren Laeufen, die nicht durchkamen (Dropbox-Fehler, mehr als ZETTEL_JE_LAUF faellig):
  // erneut als Anlass "ab", bis der Auftrag im Register steht. Zuordnungen bei Schalter aus loesen nichts aus.
  // Nicht mehr, wenn der Einsatz heute ist oder vorbei (jeNr kennt nur Termine ab heute, deshalb alle Termine);
  // ohne lesbaren Kalender laesst sich das nicht sagen, dann wartet der Zettel auf den naechsten Lauf.
  const schonBegonnen = nr => {
    const naechster = jeNr.get(nr);
    if (naechster) return naechster.start.slice(0, 10) <= heute;
    return termine.some(t => t.start < heute && !/^\s*Büro\b/i.test(t.summary || '') && agNummern(`${t.summary || ''}\n${t.description || ''}`)[0] === nr);
  };
  if (!kalenderGestoert) for (const [id, x] of Object.entries(reg.belege)) {
    if (x.ergebnis === 'zugeordnet' && x.zettel === 'offen' && x.nr && !reg.auftraege[x.nr] && !ausAb.has(x.nr)
      && !schonBegonnen(x.nr)) ausAb.set(x.nr, { id });
  }

  // Faellige Zettel: aus AB (sofort) oder Kalender (vorlauf Tage vor dem Termin)
  const bis = berlinDatum(new Date(Date.parse(`${heute}T12:00:00Z`) + vorlauf * TAG_MS));
  const faellig = [];
  for (const [nr, b] of ausAb) if (!reg.auftraege[nr]) faellig.push({ ...(jeNr.get(nr) || { nr, name: '', ort: '', arbeit: '', start: '', zeit: '' }), anlass: 'ab', beleg: b.id });
  for (const a of auftraege) if (!reg.auftraege[a.nr] && a.start.slice(0, 10) > heute && a.start <= bis && !faellig.some(f => f.nr === a.nr)) faellig.push({ ...a, anlass: 'kalender' });

  if (!aktiv) { bericht.neu = faellig.map(f => `${f.nr} (${f.anlass}, vorbereitet)`); sichern(); return { ...bericht, meldung: meldung(bericht, faellig.length) }; }

  const jahr = heute.slice(0, 4);
  for (const f of faellig.slice(0, ZETTEL_JE_LAUF)) {
    const name = ordnerName(f.nr, f.name);
    const ziel = `/Aufträge/${jahr}/${name}`;
    const e = { nr: f.nr, name: f.name, start: f.start || null, anlass: f.anlass, beleg: f.beleg || null, ordner: ziel, status: 'reserviert', am: jetzt.toISOString() };
    try {
      await deps.dropbox.ordner(ziel);
      e.url = await deps.dropbox.dateianfrage(`${name} – Fotos`, ziel, `Fotos und Videos zu ${f.nr} (Ware, Untergrund, Randabstände) hochladen.`);
    } catch (err) { bericht.fehler.push(`${f.nr}: ${String(err?.message || err).slice(0, 80)}`); continue; } // naechster Lauf versucht es erneut
    const pdf = path.join(ordner(privat), 'pdf', `${name}.pdf`);
    try { await deps.erzeugePdf(zettelDaten({ ...f, url: e.url }), pdf, einst); } catch (err) {
      e.status = 'pdf-fehler'; e.fehler = String(err?.message || err).slice(0, 120); reg.auftraege[f.nr] = e; sichern(); bericht.fehler.push(`${f.nr}: PDF ${e.fehler}`); continue;
    }
    try { await deps.dropbox.hochladen(`${ziel}/Laufzettel ${f.nr}.pdf`, fs.readFileSync(pdf)); } catch { e.kopieFehlt = true; }
    reg.auftraege[f.nr] = e; sichern(); // reserviert steht vor dem Senden auf der Platte: nie doppelt
    const mail = zettelMail(f);
    try { await deps.senden({ betreff: mail.betreff, text: mail.text, anhaenge: [{ name: `Laufzettel-${f.nr}.pdf`, typ: 'application/pdf', inhalt: fs.readFileSync(pdf) }] }); e.status = 'gesendet'; e.gesendetAm = jetzt.toISOString(); bericht.neu.push(f.nr); } catch (err) {
      e.status = 'unklar'; e.fehler = String(err?.message || err).slice(0, 120); bericht.fehler.push(`${f.nr}: Mail unklar`);
    }
    sichern();
  }
  if (faellig.length > ZETTEL_JE_LAUF) bericht.rest = faellig.length - ZETTEL_JE_LAUF;
  sichern();
  return { ...bericht, meldung: meldung(bericht, faellig.length) };
}

function meldung(b, faellig) {
  const teile = [];
  if (!b.aktiv && faellig) teile.push(`${faellig} Laufzettel vorbereitet (Schalter aus)`);
  if (b.neu.length && b.aktiv) teile.push(`${b.neu.length} Laufzettel an verkauf@: ${b.neu.join(', ')}`);
  if (b.fehler.length) teile.push(`Fehler: ${b.fehler.slice(0, 3).join('; ')}`);
  return teile.join(' · ') || `nichts Neues (${b.kalender} Kalender-Aufträge, ${b.abNeu} neue Laden-ABs)`;
}
