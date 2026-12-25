/**
 * Ladenpost, Antwort vorschlagen: die Faktenlage je Vorgang. Nur aus Quellen, die es schon gibt - keine eigene Kunden-,
 * Bestell- oder Nachrichtenlogik, nur lesen:
 * - Oeffnungszeiten: JSON-LD in sections/header.liquid; Sondertage: Liste in snippets/tp-sondertage.liquid
 * - Versandgrenze und Betriebspause: Theme-Einstellungen (config/settings_schema.json, ueberschrieben von settings_data.json)
 * - feste Auskuenfte (Musterregeln usw.): Fragen und Antworten aus templates/*.json, genau die Texte des Shops
 * - Lexikon: content/lexikon, nur freigegebene Eintraege
 * - Anschrift, Telefon: whatsapp/antworten-wissen.md im Privatordner (pflegt der Inhaber, gilt auch fuer WhatsApp)
 * - Bestell- und Lieferstand: Kundenakte des Control Centers, nur erledigte Schritte mit Datum, in Worten fuer den Kunden
 * - Vermerke: Notizen am Vorgang der Ladenpost
 * - die Mail selbst: was der Kunde schreibt (zaehlt nur fuer Daten und Produktnamen, nie fuer Zusagen oder Preise)
 * Aus dem Hauptpostfach (kontakt@) nur, dass und wann geantwortet wurde - nie Betreff oder Text.
 * Jede Zeile hat eine Art; der Schutz (ladenpost-ki-schutz.mjs) entscheidet je Art, was sie belegen darf.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHRITT_LABEL } from './auftragsverlauf.mjs';
import { pruefeStammdaten, stammdatenPfad } from './lieferanten.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOP = 'https://www.teppich-paradies.net';
const WISSEN_MAX = 3000;
const MAIL_MAX = 4000;
const FRAGEN_MAX = 4;
const LEXIKON_MAX = 3;
const SONDERTAGE_TAGE = 21;

/** Arten einer Faktenzeile. firma/bestellung/eingang sind Angaben von uns, kunde ist, was der Kunde schreibt. */
export const ART = Object.freeze({ firma: 'firma', bestellung: 'bestellung', eingang: 'eingang', kunde: 'kunde', verweis: 'verweis' });

const TAGE = { Monday: 'Montag', Tuesday: 'Dienstag', Wednesday: 'Mittwoch', Thursday: 'Donnerstag', Friday: 'Freitag', Saturday: 'Samstag', Sunday: 'Sonntag' };
const REIHE = Object.keys(TAGE);
const uhr = s => s.replace(/^0(\d)/, '$1');
export const datumDe = iso => { const [j, m, t] = String(iso || '').slice(0, 10).split('-'); return t ? `${t}.${m}.${j}` : ''; };

/** Regelzeiten aus dem JSON-LD des Headers. Fehlt das Muster, kommt null (der Test merkt, wenn sich die Datei aendert). */
export function oeffnungszeiten(wurzel = REPO) {
  const quelle = fs.readFileSync(path.join(wurzel, 'sections', 'header.liquid'), 'utf8');
  const zeiten = [...quelle.matchAll(/"dayOfWeek":\s*(\[[^\]]*\]|"[A-Za-z]+")\s*,\s*"opens":\s*"(\d{2}:\d{2})"\s*,\s*"closes":\s*"(\d{2}:\d{2})"/g)]
    .map(m => ({ tage: [].concat(JSON.parse(m[1])).filter(t => TAGE[t]), auf: uhr(m[2]), zu: m[3] }));
  if (!zeiten.length) return null;
  const offen = new Set(zeiten.flatMap(z => z.tage));
  const teile = zeiten.map(z => {
    const i = z.tage.map(t => REIHE.indexOf(t)).sort((a, b) => a - b);
    const am = i.length > 2 && i.at(-1) - i[0] === i.length - 1 ? `${TAGE[REIHE[i[0]]]} bis ${TAGE[REIHE[i.at(-1)]]}` : i.map(x => TAGE[REIHE[x]]).join(', ');
    return `${am} ${z.auf} bis ${z.zu} Uhr`;
  });
  const zu = REIHE.filter(t => !offen.has(t)).map(t => TAGE[t]);
  return `Öffnungszeiten: Das Fachgeschäft ist geöffnet ${teile.join(', ')}${zu.length ? `; ${zu.join(', ')} geschlossen` : ''}.`;
}

/** Sondertage der naechsten drei Wochen aus derselben Liste, die der Shop zeigt. */
export function sondertage(heute, wurzel = REPO, tage = SONDERTAGE_TAGE) {
  const quelle = fs.readFileSync(path.join(wurzel, 'snippets', 'tp-sondertage.liquid'), 'utf8');
  const liste = /assign tpst_liste = '([^']+)'/.exec(quelle)?.[1];
  if (!liste) return [];
  const von = String(heute).slice(0, 10);
  const bis = new Date(Date.parse(`${von}T12:00:00Z`) + tage * 86_400_000).toISOString().slice(0, 10);
  return liste.split(',').map(e => e.split('|')).filter(([d]) => d >= von && d <= bis)
    .map(([d, name, auf, zu]) => (auf === '00:00' && zu === '00:00'
      ? `Sondertag ${datumDe(d)} (${name}): Das Fachgeschäft ist geschlossen.`
      : `Sondertag ${datumDe(d)} (${name}): Das Fachgeschäft ist geöffnet ${uhr(auf)} bis ${zu} Uhr.`));
}

/** Wert einer Theme-Einstellung: settings_data.json (current) vor dem Vorgabewert aus settings_schema.json. */
export function themeEinstellung(id, wurzel = REPO) {
  const lies = datei => JSON.parse(fs.readFileSync(path.join(wurzel, 'config', datei), 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//, ''));
  let aktuell;
  try { aktuell = lies('settings_data.json')?.current?.[id]; } catch { aktuell = undefined; }
  if (aktuell !== undefined && aktuell !== '') return aktuell;
  for (const gruppe of lies('settings_schema.json')) for (const s of gruppe.settings || []) if (s.id === id) return s.default ?? null;
  return null;
}

/** Versandgrenze (wie im Warenkorb) und, solange sie nicht vorbei ist, die Betriebspause der Hersteller. */
export function versand(heute, wurzel = REPO) {
  const aus = [];
  const frei = themeEinstellung('tp_versand_frei_ab', wurzel);
  const preis = themeEinstellung('tp_versand_preis', wurzel);
  if (frei != null && frei !== '') aus.push(`Versand: Versandkostenfrei in Deutschland ab ${frei} € Bestellwert${preis ? `, darunter Versand ${preis}` : ''}.`);
  const von = themeEinstellung('tp_lieferpause_von', wurzel);
  const bis = themeEinstellung('tp_lieferpause_bis', wurzel);
  if (/^\d{4}-\d{2}-\d{2}$/.test(von || '') && /^\d{4}-\d{2}-\d{2}$/.test(bis || '') && String(heute).slice(0, 10) <= bis) {
    aus.push(`Betriebspause der Hersteller: Vom ${datumDe(von)} bis ${datumDe(bis)} liefern die Hersteller nicht aus, Lieferungen verzögern sich entsprechend.`);
  }
  return aus;
}

const ohneHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cache = new Map();
const gemerkt = (schluessel, laden) => { if (!cache.has(schluessel)) cache.set(schluessel, laden()); return cache.get(schluessel); };

/** Fragen und Antworten (Bloecke mit "question" und "answer") aus allen Vorlagen des Shops; [versandfrei] wie im Shop ersetzt. */
export function shopFragen(wurzel = REPO) {
  return gemerkt(`fragen:${wurzel}`, () => {
    const ordner = path.join(wurzel, 'templates');
    const frei = (() => { try { return themeEinstellung('tp_versand_frei_ab', wurzel); } catch { return null; } })();
    const aus = new Map();
    for (const datei of fs.readdirSync(ordner).filter(d => d.endsWith('.json')).sort()) {
      let j;
      try { j = JSON.parse(fs.readFileSync(path.join(ordner, datei), 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//, '')); } catch { continue; } // kaputte Vorlage: Fall fuer theme:guard
      const laufe = o => {
        if (!o || typeof o !== 'object') return;
        const s = o.settings;
        if (s && typeof s.question === 'string' && typeof s.answer === 'string' && !o.disabled) {
          const frage = ohneHtml(s.question); const antwort = ohneHtml(s.answer).replace(/\[versandfrei\]/g, frei ?? '[versandfrei]');
          if (frage && antwort && !/\[versandfrei\]/.test(antwort) && !aus.has(frage.toLowerCase())) aus.set(frage.toLowerCase(), { frage, antwort, quelle: datei });
        }
        for (const v of Object.values(o)) if (v && typeof v === 'object') laufe(v);
      };
      laufe(j);
    }
    return [...aus.values()];
  });
}

/** Freigegebene Lexikon-Eintraege (Begriff, Synonyme, Kurztext). */
export function lexikon(wurzel = REPO) {
  return gemerkt(`lexikon:${wurzel}`, () => {
    const ordner = path.join(wurzel, 'content', 'lexikon');
    if (!fs.existsSync(ordner)) return [];
    return fs.readdirSync(ordner).filter(d => d.endsWith('.json')).sort()
      .map(d => JSON.parse(fs.readFileSync(path.join(ordner, d), 'utf8')))
      .filter(e => ['freigegeben', 'veroeffentlicht'].includes(e.status) && e.begriff && e.kurz)
      .map(e => ({ begriff: e.begriff, synonyme: e.synonyme || [], kurz: ohneHtml(e.kurz) }));
  });
}

/** Fakten des Ladens, die der Inhaber pflegt (Anschrift, Telefon ...). Nur eine FEHLENDE Datei ist leer. */
export function ladenWissen(privat) {
  if (!privat) return [];
  let text;
  try { text = fs.readFileSync(path.join(privat, 'whatsapp', 'antworten-wissen.md'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return text.slice(0, WISSEN_MAX).split('\n').map(z => z.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
}

export const STOPP = new Set('teppich paradies oranienburg frau herr ihre ihnen gern bitte dank beste aber alle allem allen aller alles also andere anderen auch damit dann dass denen derzeit diese diesem diesen dieser dieses doch durch eine einem einen einer eines etwas gerne haben hallo hatte heute ihre ihrem ihren ihrer immer jetzt kann koennen können leider machen mehr meine meinem meinen meiner muss nach nicht noch oder schon sehr sein seine sich sind sollen sowie ueber über unser unsere unserem unseren unserer viele vielen vielleicht wann warum weil welche wenn werden wieder wird wollen wurde würde zwischen guten grüßen freundlichen danke'.split(' '));
/** Inhaltswoerter fuer den Abgleich: ab fuenf Buchstaben, ohne Fuellwoerter, auf sechs Zeichen gekuerzt (Muster/Mustern). */
export const inhaltsWoerter = text => new Set((String(text || '').toLowerCase().match(/#\d+|[a-zäöüß]{5,}/g) || []).filter(w => !STOPP.has(w)).map(w => (w.startsWith('#') ? w : w.slice(0, 6))));
const treffer = (woerter, text) => { let n = 0; for (const w of inhaltsWoerter(text)) if (woerter.has(w)) n++; return n; };

/** Zum Anliegen passende Fragen des Shops: genug gemeinsame Inhaltswoerter, die besten zuerst. */
export function passendeFragen(anliegen, fragen) {
  const woerter = inhaltsWoerter(anliegen);
  return fragen.map(f => ({ f, n: treffer(woerter, f.frage) * 2 + treffer(woerter, f.antwort) })).filter(x => x.n >= 3)
    .sort((a, b) => b.n - a.n).slice(0, FRAGEN_MAX).map(x => x.f);
}
const wortIn = (wort, text) => new RegExp(`(?<![a-zäöüß])${wort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text);
export const passendesLexikon = (anliegen, eintraege) => eintraege.filter(e => [e.begriff, ...e.synonyme].some(w => w && wortIn(w, anliegen))).slice(0, LEXIKON_MAX);

/** Erledigte Schritte einer Bestellung in Worten fuer den Kunden. Unbekannte und interne Schritte fallen weg. */
const L = { ...SCHRITT_LABEL.ware, ...Object.fromEntries(Object.entries(SCHRITT_LABEL.muster).map(([k, v]) => [`m_${k}`, v])) };
const KUNDENSPRACHE = new Map([
  [L.kunde_hat_bestellt, 'Bestellung eingegangen'],
  [L.bestellt, 'Ware bestellt'],
  [L.geliefert, 'Ware ist bei uns eingetroffen'],
  [L.geliefert_lager, 'Ware ist zugeschnitten und liegt bei uns bereit'],
  [L.kunde_informiert, 'Ware ist bei uns eingetroffen, Kunde wurde informiert'],
  [L.raus, 'an Sie versendet bzw. übergeben'],
  [L.m_angefragt, 'Musteranfrage eingegangen'],
  [L.m_bestellt, 'Muster bestellt'],
  [L.m_geliefert, 'Muster ist bei uns eingetroffen'],
  [L.m_raus, 'Muster an Sie versendet'],
  [L.m_raus_eigen, 'Muster an Sie versendet'],
  [L.m_raus_vorbei, 'Muster persönlich übergeben'],
  [L.m_raus_direkt, 'Muster an Sie versendet'],
]);

export function bestellStand(kunde) {
  if (!kunde) return [];
  const aus = [];
  for (const b of (kunde.bestellungen || []).slice(0, 5)) {
    aus.push(`Bestellung ${b.name} vom ${datumDe(b.datum)}${b.art === 'muster' ? ' (Muster)' : ''}: ${(b.positionen || []).join('; ') || 'ohne Positionen'}${b.storniert ? '. Diese Bestellung ist storniert.' : ''}`);
  }
  for (const v of (kunde.verlauf || []).filter(x => x.art === 'schritt')) {
    const m = /^(#?\S+): (.+)$/.exec(String(v.text || ''));
    const wort = m && KUNDENSPRACHE.get(m[2]);
    if (wort) aus.push(`Bestellung ${m[1]}: ${wort} am ${datumDe(v.am)}`);
  }
  // kontakt@: nur der feste Satz mit Datum, nie Inhalt.
  for (const v of (kunde.verlauf || []).filter(x => x.art === 'haupt').slice(0, 3)) aus.push(`Aus dem Hauptpostfach wurde am ${datumDe(v.am)} schon geantwortet; was dort stand, ist nicht bekannt.`);
  return aus;
}

/*
 * Notizen und Vermerke am Vorgang gehen nie an die KI und belegen nichts (Pruefung PRUEF-LP-KI, zweite Runde): dort
 * stehen Einkaufspreise und Lieferanten in jeder Schreibweise, ein Filter haette immer Luecken. Telefonische Absprachen
 * traegt der Mitarbeiter als Stichwort ein.
 */

/**
 * Namen der Lieferanten aus den Stammdaten (zur Laufzeit, nie eine Liste im Repository), kleingeschrieben: der ganze
 * Name, was in Klammern steht, und jedes kennzeichnende Wort. Bindestriche bleiben ("x-bodo" wird nie zu "bodo").
 */
/** Woerter, die keinen Lieferanten kennzeichnen: Firmenform, Bindewort, Ware. Allein nie ein Name, sonst traefe er gewoehnliche Saetze. */
const FIRMA_WORT = /^(?:gmbh|ag|kg|ohg|gbr|ug|nv|bv|co|partner|sohn|söhne|belag|beläge|belaege|vinyl|laminat|parkett|design|muster|waren?|farben?|kleber|fliesen|leisten|profile|und|der|die|das|teppich\w*|boden\w*|handel\w*|großhandel\w*|grosshandel\w*|vertrieb\w*|deutschland|international|gruppe|werk\w*)$/i;
const NAMENSTEILE = /[\s,&/().+]+/;
export function lieferantenNamen(stammdaten) {
  const aus = new Set();
  const dazu = n => { const t = String(n || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (t.length >= 3) aus.add(t); };
  for (const l of Object.values(stammdaten?.lieferanten || {})) {
    for (const n of [l?.anzeigename, l?.name]) {
      const name = String(n || '');
      dazu(name.replace(/\s*\([^)]*\)\s*/g, ' '));
      for (const k of name.matchAll(/\(([^)]+)\)/g)) dazu(k[1]);
      for (const w of name.split(NAMENSTEILE)) if (w.length >= 3 && !FIRMA_WORT.test(w)) dazu(w.replace(/^-+|-+$/g, ''));
    }
  }
  return aus;
}

const FIRMENFORM = /(?:\s+(?:gmbh|ag|kg|ohg|gbr|ug|nv|bv|b\.v\.|n\.v\.|e\.\s?k\.|&\s*co\.?))+$/i;
export const WEITERE_NAMEN = path.join('lieferanten', 'weitere-namen.json');
/** Grund fuer den Mitarbeiter: ohne Namen, Kennungen und Pfade. */
const ohneNamen = grund => Object.assign(new Error(grund), { grund });
/** Unsichtbare Zeichen (Nullbreite, weiches Trennzeichen, Fuellzeichen) weg, Leerraum einfach. */
const sichtbar = n => String(n).replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '').replace(/\s+/g, ' ').trim();
const zeichen = n => (n.match(/[\p{L}\p{N}]/gu) || []).length;

/**
 * Steht im JSON-Text ein Schluessel zweimal im selben Objekt? JSON.parse behaelt still nur den letzten. `zaehlt` bekommt den
 * Pfad samt Schluessel. Nur fuer Text, den JSON.parse schon angenommen hat.
 */
function doppelterSchluessel(text, zaehlt) {
  const stapel = []; let letzter = null;
  for (const [t] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:]/g)) {
    const oben = stapel.at(-1);
    if (t === '{' || t === '[') stapel.push({ schluessel: new Set(), jetzt: null });
    else if (t === '}' || t === ']') stapel.pop();
    else if (t === ':') {
      const k = JSON.parse(letzter);
      oben.jetzt = k;
      if (oben.schluessel.has(k) && zaehlt(stapel.map(o => o.jetzt))) return true;
      oben.schluessel.add(k);
    } else letzter = t;
  }
  return false;
}

/**
 * Kurzformen eines Namens aus den Stammdaten, die der Schutz nicht selbst bilden kann: sie muessen in der weiteren Liste
 * stehen. null: kein brauchbarer Name (ohne Firmenform weniger als zwei Buchstaben oder Ziffern, auch in der Klammer).
 */
function offeneKurzformen(name) {
  const stuecke = [name.replace(/\([^)]*\)/g, ' '), ...[...name.matchAll(/\(([^)]*)\)/g)].map(m => m[1])].map(sichtbar).filter(Boolean);
  if (!stuecke.length) return null;
  const aus = [];
  for (const stueck of stuecke) {
    const kern = ` ${stueck}`.replace(FIRMENFORM, '').trim();
    if (zeichen(kern) < 2) return null;
    const worte = kern.split(NAMENSTEILE).filter(w => zeichen(w));
    const eigen = worte.filter(w => !FIRMA_WORT.test(w));
    const lang = eigen.some(w => w.length >= 3);
    // Zwei Zeichen: kleine Fuellwoerter ("am") zaehlen nur, wenn sonst nichts da ist ("qx gmbh").
    const zwei = eigen.flatMap(w => w.split(STRICHE)).filter(w => w.length === 2 && !FIRMA_WORT.test(w) && (!lang || w !== w.toLowerCase()));
    aus.push(...zwei.map(w => (w === w.toLowerCase() ? w.toUpperCase() : w)));
    // "Name-Werk": der Name allein ist nicht geschuetzt.
    for (const w of eigen) { const t = w.split(STRICHE).filter(Boolean); if (t.some(x => FIRMA_WORT.test(x))) aus.push(...t.filter(x => x.length >= 3 && !FIRMA_WORT.test(x))); }
    // Nur allgemeine Woerter ("Teppichhaus GmbH", "Q Belag"): ein Mensch muss entscheiden, was als Name gilt.
    if (!lang && !zwei.length && (eigen.length < 2 || eigen.length < worte.length)) aus.push(kern);
  }
  return aus;
}
const STRICHE = /\p{Pd}+/u;

/**
 * Alle Lieferantennamen fuer den Schutz: Stammdaten plus $TP_PRIVAT_DIR/lieferanten/weitere-namen.json
 * ({"namen": ["Name", "Zweiter Name"]}) fuer Lieferanten ohne Eintrag dort (z. B. Grosshaendler). Umlaute,
 * Leerzeichen und Striche gleicht der Schutz selbst aus; Namen bis drei Zeichen gelten nur genau so, mit Grossbuchstaben.
 * Eine Firmenform am Ende ("GmbH & Co. KG") faellt weg, damit auch der blosse Name zaehlt.
 * Kein Schutz mit Luecke, sondern ein Fehler: Liste fehlt oder ist kaputt; ein Lieferant der Stammdaten faellt beim Lesen weg
 * (Form, Kennung, doppelter Schluessel) oder hat keinen brauchbaren Namen; eine Kurzform (offeneKurzformen) steht nicht in der
 * weiteren Liste. Andere Feldfehler der Stammdaten (Telefon, Mail, Lieferzeit ...) sind hier egal.
 */
export function alleLieferantenNamen(privat) {
  let roh; let text;
  try { text = fs.readFileSync(stammdatenPfad(privat), 'utf8'); roh = JSON.parse(text); } catch { throw ohneNamen('Die Stammdaten der Lieferanten sind nicht lesbar'); }
  const kommentar = k => String(k).startsWith('_');
  if (doppelterSchluessel(text, p => p[0] === 'lieferanten' && !kommentar(p[1] ?? '') && (p.length < 3 || (p.length === 3 && p[2] === 'anzeigename')))) throw ohneNamen('In den Stammdaten der Lieferanten steht ein Eintrag oder Name doppelt');
  const eintraege = Object.values(pruefeStammdaten(roh).lieferanten).map(l => ({ anzeigename: sichtbar(l.anzeigename ?? '') }));
  const erwartet = Object.keys(roh?.lieferanten || {}).filter(k => !kommentar(k)).length;
  const kurz = eintraege.map(l => offeneKurzformen(l.anzeigename));
  if (!eintraege.length || eintraege.length !== erwartet || kurz.includes(null)) throw ohneNamen('In den Stammdaten der Lieferanten ist ein Eintrag fehlerhaft oder ohne brauchbaren Namen');
  let namen;
  try { const t = fs.readFileSync(path.join(privat, WEITERE_NAMEN), 'utf8'); ({ namen } = JSON.parse(t)); if (doppelterSchluessel(t, p => p.length === 1 && p[0] === 'namen')) namen = null; } catch { /* unten */ }
  const weitere = Array.isArray(namen) ? namen.map(n => (typeof n === 'string' ? sichtbar(n) : '')) : [];
  if (!weitere.length || weitere.some(n => zeichen(n) < 2 || (n.length <= 3 && n === n.toLowerCase()))) throw ohneNamen('Die Liste der weiteren Lieferantennamen fehlt oder ist ungültig');
  const ohneForm = n => [n, n.replace(FIRMENFORM, '')].filter(x => zeichen(x) >= 2).map(x => (x.length <= 3 ? x : x.toLowerCase()));
  const liste = new Set(weitere.flatMap(ohneForm));
  if (kurz.flat().some(n => !liste.has(n.length <= 3 ? n : n.toLowerCase()))) throw ohneNamen('In den Stammdaten der Lieferanten steht ein Name, dessen Kurzform in der Liste der weiteren Namen fehlt');
  // Kern ohne Firmenform; "Q&X" auch mit Leerzeichen. Bloss allgemeine Woerter ("Teppichhaus") kommen nie von selbst dazu.
  const kerne = eintraege.map(l => l.anzeigename.replace(/\([^)]*\)/g, ' ').trim().replace(FIRMENFORM, '').replace(/\s*&\s*/g, ' & ').toLowerCase()).filter(n => n.length >= 3 && n.split(NAMENSTEILE).some(w => w && !FIRMA_WORT.test(w)));
  return new Set([...lieferantenNamen({ lieferanten: eintraege }), ...kerne, ...liste]);
}

/**
 * Was der Kunde schreibt: belegt nur Namen und Nummern (Art kunde). Das Datum seiner Mail kennen wir selbst (Art eingang).
 */
export function kundenAngaben(mail) {
  if (!mail) return [];
  const text = [mail.betreff, mail.neu].filter(Boolean).join('\n').replace(/\s+/g, ' ').trim().slice(0, MAIL_MAX);
  const am = mail.am && !Number.isNaN(new Date(mail.am).getTime()) ? datumDe(new Date(mail.am).toISOString()) : '';
  return [am ? [ART.eingang, `Mail des Kunden vom ${am}`] : null, text ? [ART.kunde, `Der Kunde schreibt: ${text}`] : null].filter(Boolean);
}

const VERWEISE = `Seiten zum Verweisen: Muster ${SHOP}/pages/muster · Versand und Lieferung ${SHOP}/pages/versand-lieferung · Liefer- und Verlegeservice ${SHOP}/pages/liefer-verlegeservice · Kettelteppich nach Maß ${SHOP}/pages/kettelteppich-nach-mass · Kontakt ${SHOP}/pages/kontakt · Widerruf (nur verweisen, nichts selbst erklären) ${SHOP}/pages/vertrag-widerrufen`;

/**
 * Produktnamen des Shops fuer den Schutz: Woerter aus den Produkttiteln des Lexikon-Exports, die nur zu wenigen Linien
 * gehoeren ("Landora", nicht "Eiche"). Nur die Titel werden gelesen (kein JSON.parse der ganzen Datei), gemerkt je Stand.
 */
export const GATTUNG = new Set('muster teppich teppichboden teppiche vinyl vinylboden klebe klick laminat parkett linoleum kork fliese fliesen leiste sockelleiste fußleiste läufer zuschnitt restrolle rolle kettelteppich nach maß maßteppich designboden designbelag kautschuk kunstrasen sauberlauf treppe stufe profil kleber grundierung spachtel ausgleich zubehör paket velours schlinge hochflor kurzflor sonderposten farbe dekor eiche grau beige braun weiß schwarz anthrazit natur creme sand hell dunkel mittel diele planke allover rund oval quadrat rechteck'.split(' '));
/** Alltagswoerter aus Titeln ("Läuferstangen, Paar", "für geölte Böden"), nie ein Produktname. */
const ALLTAG = new Set(['paar', 'böden']);
let produktCache = null;
export function produktNamenAus(datei) {
  let stand;
  try { stand = fs.statSync(datei).mtimeMs; } catch { return new Set(); }
  if (produktCache?.datei === datei && produktCache.stand === stand) return produktCache.namen;
  const text = fs.readFileSync(datei, 'utf8');
  const jeWort = new Map(); // Wort -> Menge der Linien (erstes Titelwort), in denen es vorkommt
  for (const m of text.matchAll(/"titel":\s*"((?:[^"\\]|\\.)*)"/g)) {
    const titel = m[1].split(/\s[–-]\s/)[0];
    const woerter = titel.match(/[A-ZÄÖÜ][A-Za-zÄÖÜäöüß]{3,}/g) || [];
    const linie = (woerter[0] || '').toLowerCase();
    for (const w of woerter) { const k = w.toLowerCase(); if (!jeWort.has(k)) jeWort.set(k, new Set()); jeWort.get(k).add(linie); }
  }
  const namen = new Set([...jeWort].filter(([w, linien]) => linien.size <= 3 && !GATTUNG.has(w) && !STOPP.has(w) && !ALLTAG.has(w)).map(([w]) => w));
  produktCache = { datei, stand, namen };
  return namen;
}

/**
 * Alle Fakten fuer einen Vorschlag: [{ art, text }]. Faellt eine Quelle aus, fehlt nur sie: weniger Fakten heisst mehr
 * markierte Stellen, nie eine falsche Angabe.
 */
export function faktenFuer({ kunde = null, mail = null, anliegen = '', heute, wurzel = REPO, privat = null } = {}) {
  const sicher = fn => { try { return fn(); } catch { return null; } };
  const zeilen = [
    ...[sicher(() => oeffnungszeiten(wurzel))].map(t => [ART.firma, t]),
    ...(sicher(() => sondertage(heute, wurzel)) || []).map(t => [ART.firma, t]),
    ...(sicher(() => versand(heute, wurzel)) || []).map(t => [ART.firma, t]),
    ...(sicher(() => ladenWissen(privat)) || []).map(t => [ART.firma, t]),
    ...(sicher(() => passendeFragen(anliegen, shopFragen(wurzel))) || []).map(f => [ART.firma, `Auskunft im Shop – ${f.frage} ${f.antwort}`]),
    ...(sicher(() => passendesLexikon(anliegen, lexikon(wurzel))) || []).map(e => [ART.firma, `Lexikon ${e.begriff}: ${e.kurz}`]),
    ...bestellStand(kunde).map(t => [ART.bestellung, t]),
    ...kundenAngaben(mail),
    [ART.verweis, VERWEISE],
  ];
  return zeilen.filter(([, t]) => t).map(([art, t]) => ({ art, text: String(t).replace(/\s+/g, ' ').trim().slice(0, art === ART.kunde ? MAIL_MAX : 900) }));
}
