/**
 * Ladenpost: "Belegte Fakten" fuer den Entwurf von Claude. Nur aus Quellen, die es schon gibt - keine eigene
 * Kunden- oder Bestelllogik:
 * - Oeffnungszeiten: JSON-LD in sections/header.liquid, Sondertage: Liste in snippets/tp-sondertage.liquid
 * - feste Auskuenfte: Fragen und Antworten aus templates/*.json (genau die Texte, die der Kunde im Shop liest)
 * - Lexikon: content/lexikon, nur freigegebene Eintraege
 * - Fakten des Ladens: whatsapp/antworten-wissen.md im Privatordner (pflegt der Inhaber, gilt auch fuer WhatsApp)
 * - Stand der Bestellungen: Kundenakte, nur erledigte Schritte mit Datum, in Worten fuer den Kunden
 * Aus dem Hauptpostfach (kontakt@) nur, dass und wann geantwortet wurde - nie Betreff oder Text.
 * Was hier steht, darf der Entwurf behaupten; der Schutz in ladenpost-entwurf.mjs prueft gegen genau diese Zeilen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHRITT_LABEL } from './auftragsverlauf.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOP = 'https://www.teppich-paradies.net';
const WISSEN_MAX = 3000;
const FRAGEN_MAX = 4;
const LEXIKON_MAX = 3;
const SONDERTAGE_TAGE = 21;

const TAGE = { Monday: 'Montag', Tuesday: 'Dienstag', Wednesday: 'Mittwoch', Thursday: 'Donnerstag', Friday: 'Freitag', Saturday: 'Samstag', Sunday: 'Sonntag' };
const REIHE = Object.keys(TAGE);
const uhr = s => s.replace(/^0(\d)/, '$1');
const datumDe = iso => { const [j, m, t] = String(iso).slice(0, 10).split('-'); return t ? `${t}.${m}.${j}` : ''; };

/** Regelzeiten aus dem JSON-LD des Headers. Fehlt das Muster, kommt null (der Test merkt, wenn sich die Datei aendert). */
export function oeffnungszeiten(wurzel = REPO) {
  const quelle = fs.readFileSync(path.join(wurzel, 'sections', 'header.liquid'), 'utf8');
  const zeiten = [...quelle.matchAll(/"dayOfWeek":\s*(\[[^\]]*\]|"[A-Za-z]+")\s*,\s*"opens":\s*"(\d{2}:\d{2})"\s*,\s*"closes":\s*"(\d{2}:\d{2})"/g)]
    .map(m => ({ tage: JSON.parse(m[1]), auf: uhr(m[2]), zu: m[3] })).map(z => ({ ...z, tage: [].concat(z.tage).filter(t => TAGE[t]) }));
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

const ohneHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cache = new Map();
const gemerkt = (schluessel, laden) => { if (!cache.has(schluessel)) cache.set(schluessel, laden()); return cache.get(schluessel); };

/** Fragen und Antworten (Bloecke mit "question" und "answer") aus allen Vorlagen des Shops. */
export function shopFragen(wurzel = REPO) {
  return gemerkt(`fragen:${wurzel}`, () => {
    const ordner = path.join(wurzel, 'templates');
    const aus = new Map();
    for (const datei of fs.readdirSync(ordner).filter(d => d.endsWith('.json')).sort()) {
      let j;
      try { j = JSON.parse(fs.readFileSync(path.join(ordner, datei), 'utf8').replace(/^\s*\/\*[\s\S]*?\*\//, '')); } catch { continue; } // eine kaputte Vorlage ist ein Fall fuer theme:guard, nicht fuer den Entwurf
      const laufe = o => {
        if (!o || typeof o !== 'object') return;
        const s = o.settings;
        if (s && typeof s.question === 'string' && typeof s.answer === 'string' && !o.disabled) {
          const frage = ohneHtml(s.question); const antwort = ohneHtml(s.answer);
          if (frage && antwort && !aus.has(frage.toLowerCase())) aus.set(frage.toLowerCase(), { frage, antwort, quelle: datei });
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

/** Fakten des Ladens, die der Inhaber pflegt. Nur eine FEHLENDE Datei ist leer. */
export function ladenWissen(privat) {
  if (!privat) return [];
  let text;
  try { text = fs.readFileSync(path.join(privat, 'whatsapp', 'antworten-wissen.md'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  return text.slice(0, WISSEN_MAX).split('\n').map(z => z.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
}

export const STOPP = new Set('teppich paradies oranienburg frau herr ihre ihnen gern bitte dank beste aber alle allem allen aller alles also andere anderen auch bitte damit dann dass denen derzeit diese diesem diesen dieser dieses doch durch eine einem einen einer eines etwas gerne haben hallo hatte heute ihnen ihre ihrem ihren ihrer immer jetzt kann koennen können leider machen mehr meine meinem meinen meiner muss nach nicht noch oder schon sehr sein seine sich sind sollen sowie ueber über unser unsere unserem unseren unserer viele vielen vielleicht wann warum weil welche wenn werden wieder wird wollen wurde würde zwischen guten grüßen freundlichen vielen dank danke'.split(' '));
/** Inhaltswoerter fuer den Abgleich: ab fuenf Buchstaben, ohne Fuellwoerter, auf sechs Zeichen gekuerzt (Muster/Mustern). */
export const inhaltsWoerter = text => new Set((String(text || '').toLowerCase().match(/#\d+|[a-zäöüß]{5,}/g) || []).filter(w => !STOPP.has(w)).map(w => (w.startsWith('#') ? w : w.slice(0, 6))));

const treffer = (woerter, text) => { let n = 0; for (const w of inhaltsWoerter(text)) if (woerter.has(w)) n++; return n; };

/** Zum Anliegen passende Fragen des Shops: mindestens zwei gemeinsame Inhaltswoerter, die besten zuerst. */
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

const VERWEISE = `Seiten zum Verweisen: Muster ${SHOP}/pages/muster · Versand und Lieferung ${SHOP}/pages/versand-lieferung · Liefer- und Verlegeservice ${SHOP}/pages/liefer-verlegeservice · Kettelteppich nach Maß ${SHOP}/pages/kettelteppich-nach-mass · Kontakt ${SHOP}/pages/kontakt · Widerruf (nur verweisen, nichts selbst erklären) ${SHOP}/pages/vertrag-widerrufen`;

/**
 * Alle Fakten fuer einen Entwurf, je Zeile eine Aussage. Faellt eine Quelle aus, fehlt nur sie: weniger Fakten
 * heisst mehr Platzhalter, nie eine falsche Angabe.
 */
export function faktenFuer({ kunde = null, anliegen = '', heute, wurzel = REPO, privat = null } = {}) {
  const sicher = fn => { try { return fn(); } catch { return null; } };
  const zeilen = [
    sicher(() => oeffnungszeiten(wurzel)),
    ...(sicher(() => sondertage(heute, wurzel)) || []),
    ...(sicher(() => ladenWissen(privat)) || []),
    ...bestellStand(kunde),
    ...(sicher(() => passendeFragen(anliegen, shopFragen(wurzel))) || []).map(f => `Auskunft im Shop – ${f.frage} ${f.antwort}`),
    ...(sicher(() => passendesLexikon(anliegen, lexikon(wurzel))) || []).map(e => `Lexikon ${e.begriff}: ${e.kurz}`),
    VERWEISE,
  ];
  return zeilen.filter(Boolean).map(z => z.replace(/\s+/g, ' ').trim().slice(0, 900));
}
