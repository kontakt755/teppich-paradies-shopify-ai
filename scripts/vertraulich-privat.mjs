/**
 * Abgleich des Vertraulich-Guards mit echten Kunden- und Kontodaten.
 *
 * Diese Daten liegen NUR privat ($TP_PRIVAT_DIR) und kommen in keiner Form ins Repository, auch nicht als Hash oder
 * gekuerzt: Namen liessen sich per Woerterbuch zurueckrechnen. Das Modul liest nur, ruft nichts aus dem Netz ab und
 * schreibt nichts. Fehlen die Daten (CI, Remote-Sitzung), sagt der Guard, dass er den Abgleich uebersprungen hat.
 *
 * Quellen: Kunden aus kunden/kunden.json, bestelluebersicht/orders.json, angebote/angebote.json, serviceanfragen.json
 * und laufzettel/register.json; eigene Kundennummern aus lieferanten/stammdaten.json; Rechnungsnummern aus
 * belege-archiv/JJJJ/MM/manifest.json; Werbe- und Haendlerkonto aus vertraulich-guard.json, Feld `kontonummern`.
 *
 * Nicht gesucht werden einzelne Vor- oder Nachnamen, blosse Bestellnummern und Packstationen: die treffen zufaellig.
 * Gemessen am 24.12.2026: Nachnamen allein 16.410 Treffer im Bestand, nur nach Anrede oder "Kunde" 6, alle erfundene Beispiele.
 */
import fs from 'node:fs';
import path from 'node:path';

const klein = (t, glatt) => glatt(t).toLowerCase();
const ziffern = (t) => String(t).replace(/\D/g, '');
const kompakt = (t) => String(t).replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** Platzhalter und der eigene Betrieb sind keine Kunden. */
const KEIN_KUNDE = new Set(['mustermann', 'musterfrau', 'muster', 'test', 'tester', 'testkunde', 'kunde', 'kundin', 'teppich', 'paradies']);
/** Steht oeffentlich im Impressum und in config/settings_schema.json; Probebestellungen tragen diese Angaben. */
const BETRIEB = { telefone: ['33015733720', '17657931322'], strasse: 'saarlandstr73', domains: /@(?:teppich-paradies\.net|tp-oranienburg\.de|example\.(?:com|org|net))$/ };
const ANREDE = new Set(['herr', 'frau', 'herrn', 'familie', 'fam', 'dr', 'prof', 'dipl', 'ing', 'und', 'firma']);
const NAME_MAX = 5;

const worte = (t) => [...t.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0], von: m.index, bis: m.index + m[0].length }));

/** "Vorname Nachname", "Nachname Vorname" und bei mehr Teilen auch der ganze Name. Ein Wort allein zaehlt nicht. */
function namensFormen(name, glatt) {
  const t = worte(klein(name, glatt)).map((x) => x.w).filter((w) => !ANREDE.has(w));
  if (t.length < 2 || t.length > NAME_MAX || t.some((w) => /\d/.test(w) || KEIN_KUNDE.has(w))) return [];
  const [vor, nach] = [t[0], t.at(-1)];
  if (vor.length < 2 || nach.length < 2 || vor === nach) return [];
  return [t.join(' '), `${vor} ${nach}`, `${nach} ${vor}`];
}

/** Rufnummer ohne Landes- und Ortsvorwahl-Null; kuerzere als neun Ziffern treffen zufaellig. */
function rufnummer(t) {
  const roh = String(t).trim();
  let z = ziffern(roh);
  if (/^(?:\+|00)/.test(roh)) z = z.replace(/^00/, '').replace(/^49/, '');
  z = z.replace(/^0+/, '');
  return z.length >= 9 && z.length <= 12 ? z : null;
}

const strassenWort = (w) => w.replace(/strasse$/, 'str');
/** "Beispielstrasse 12 a", "Beispielstr. 12A" und "Beispiel Str. 12a" ergeben dieselbe Form. */
function strassenForm(teile) {
  return teile.map(strassenWort).join('');
}
function strasse(anschrift, glatt) {
  const t = worte(klein(anschrift, glatt)).map((x) => x.w);
  const i = t.findIndex((w, n) => n > 0 && /^\d{1,4}[a-z]?$/.test(w));
  if (i < 1 || t.slice(0, i).join('').length < 5 || /^(?:muster|beispiel|test)/.test(t[0]) || /^(?:dhl)?(?:packstation|postfiliale|paketshop|postfach)/.test(t.join(''))) return null;
  const zusatz = /^\d+$/.test(t[i]) && /^[a-z]$/.test(t[i + 1] || '') ? t[i + 1] : '';
  return strassenForm(t.slice(0, i)) + t[i] + zusatz;
}

const istMail = (m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);

/** Je Quelle: Datei, Liste der Datensaetze, Kontakte eines Datensatzes ({ name, email, telefon, strasse }). */
const QUELLEN = [
  ['kunden/kunden.json', (j) => j.kunden, (k) => [{ name: k.name, email: k.email, telefon: k.telefon }, k.anschrift, ...(k.weitereAnschriften || [])]],
  ['bestelluebersicht/orders.json', (j) => j.orders, (o) => [
    { email: o.email, telefon: o.phone }, { name: o.customer?.displayName, email: o.customer?.email, telefon: o.customer?.phone },
    ...[o.billingAddress, o.shippingAddress].filter(Boolean).map((a) => ({ name: a.name, telefon: a.phone, strasse: [a.address1, a.address2].filter(Boolean).join(' ') })),
  ]],
  ['angebote/angebote.json', (j) => j.angebote, (a) => [{ name: a.kunde, email: a.email, telefon: a.telefon }]],
  ['serviceanfragen.json', (j) => j.eintraege, (e) => [{ name: e.name, email: e.email, telefon: e.telefon }]],
  ['laufzettel/register.json', (j) => Object.values(j.auftraege), (a) => [{ name: a.name }]],
];

const lies = (datei) => {
  try { return { json: JSON.parse(fs.readFileSync(datei, 'utf8')) }; } catch (e) { return { fehlt: e.code === 'ENOENT' }; }
};

export function ladeAbgleich({ privat, eigen, glatt }) {
  const a = { namen: new Set(), mails: new Set(), telefone: new Set(), strassen: new Set(), nummern: new Map(), hinweise: [], kunden: false };
  const stamm = lies(path.join(privat, 'lieferanten', 'stammdaten.json')).json;

  const geladen = [];
  for (const [ort, liste, kontakte] of QUELLEN) {
    const { json, fehlt } = lies(path.join(privat, ort));
    let saetze; try { saetze = liste(json); } catch { /* gilt als kaputt */ }
    if (!Array.isArray(saetze)) { geladen.push([ort, false]); if (!fehlt) a.hinweise.push(`Kundenabgleich ohne ${ort}: Datei kaputt`); continue; }
    geladen.push([ort, true]);
    // Ein fehlerhafter Datensatz darf die uebrigen Kunden nicht aus dem Abgleich nehmen.
    let uebersprungen = 0;
    for (const satz of saetze) {
      try {
        for (const k of kontakte(satz).filter(Boolean)) {
          if (k.name) namensFormen(k.name, glatt).forEach((f) => a.namen.add(f));
          if (k.email && istMail(k.email)) a.mails.add(k.email.trim().toLowerCase());
          const tel = k.telefon && rufnummer(k.telefon);
          if (tel) a.telefone.add(tel);
          const str = k.strasse && strasse(k.strasse, glatt);
          if (str) a.strassen.add(str);
        }
      } catch { uebersprungen += 1; }
    }
    if (uebersprungen) a.hinweise.push(`Kundenabgleich: ${uebersprungen} fehlerhafte Datensaetze in ${ort} uebersprungen`);
  }

  for (const t of BETRIEB.telefone) a.telefone.delete(t);
  for (const s of a.strassen) if (s.startsWith(BETRIEB.strasse)) a.strassen.delete(s);
  for (const m of a.mails) if (BETRIEB.domains.test(m)) a.mails.delete(m);
  // Verkaeufer bestellen zur Probe selbst.
  const abs = stamm?.absender || {};
  for (const e of [...(Array.isArray(abs.verkaeufer) ? abs.verkaeufer : []), { name: abs.kontaktName }]) {
    if (e?.name) namensFormen(e.name, glatt).forEach((f) => a.namen.delete(f));
    if (e?.whatsapp) a.telefone.delete(rufnummer(e.whatsapp));
  }

  a.kunden = a.namen.size + a.mails.size + a.telefone.size + a.strassen.size > 0;
  if (!a.kunden) a.hinweise.push('Kundenabgleich übersprungen: keine privaten Daten');
  else for (const [ort, da] of geladen.slice(0, 2)) if (!da && !a.hinweise.some((h) => h.includes(ort))) a.hinweise.push(`Kundenabgleich unvollstaendig: ${ort} fehlt`);

  const nummer = (wert, was, min) => {
    const n = kompakt(wert);
    // Ein Datum wie 20261224 und Nummern fast ohne Ziffern treffen zufaellig.
    if (n.length < min || ziffern(n).length < Math.min(4, min - 1) || /^20\d\d(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])$/.test(n)) return;
    a.nummern.set(n, was);
  };
  for (const l of Object.values(stamm?.lieferanten || {})) if (l?.kundennummer) nummer(l.kundennummer, 'eigene Kundennummer beim Lieferanten', 4);
  const archiv = path.join(privat, 'belege-archiv');
  const ordner = (d) => { try { return fs.readdirSync(d).filter((n) => /^\d+$/.test(n)); } catch { return []; } };
  for (const jahr of ordner(archiv)) for (const monat of ordner(path.join(archiv, jahr))) {
    const { json, fehlt } = lies(path.join(archiv, jahr, monat, 'manifest.json'));
    if (Array.isArray(json?.belege)) for (const b of json.belege) { if (b?.rechnungsnummer) nummer(b.rechnungsnummer, 'Rechnungsnummer aus dem Belegarchiv', 8); }
    else if (!fehlt) a.hinweise.push(`Nummernabgleich ohne ${jahr}/${monat}/manifest.json: Datei kaputt`);
  }
  if (Array.isArray(eigen?.kontonummern)) for (const k of eigen.kontonummern) nummer(k, 'Nummer des Werbe- oder Haendlerkontos', 6);
  else if (eigen) a.hinweise.push('Werbe- und Haendlerkonto nicht geprueft: Feld kontonummern fehlt in vertraulich-guard.json');
  if (!a.nummern.size) a.hinweise.push('Nummernabgleich übersprungen: keine privaten Daten');
  return a;
}

const NUMMERNWORT = /kunden-?\s*(?:nr|nummer|no)|kd\.?-?\s*nr|customer\s*(?:id|no)/i;
const MAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const RUF = /(?<![\p{L}\p{N}])(?:\+|00)?\d[\d\s/().-]{6,24}\d(?![\p{L}\p{N}])/gu;
const KENNUNG = /[\p{L}\p{N}]+(?:[-/._ ]{1,3}[\p{L}\p{N}]+)*/gu;
/** Leerzeichen, Trenner, Fettung - und die Grenze zweier Felder: "A","B" | A | B | A;B. */
const NAMENSLUECKE = /^(?:[*_]{0,2}(?:[\s_.+/-]|\s{1,3})[*_]{0,2}|["'`*]{0,2}\s*[,;|]\s*["'`*]{0,2})$/;
/** Geschuetztes Leerzeichen als Zeichen, in HTML und als Escape: ohne Ersatz zaehlt "nbsp" als eigenes Wort zwischen den Namen. */
const GESCHUETZT = /[\u00a0\u202f]|&nbsp;|&#0*160;|&#x0*a0;|\\u00a0|\\xa0/g;
/** Ein Zeichen samt Akzenten oder ein geschuetztes Leerzeichen in jeder Schreibweise. */
const ZEICHEN = new RegExp(`${GESCHUETZT.source}|\\P{M}\\p{M}*|\\p{M}+`, 'giu');
/** Stelle in der geglaetteten Zeile -> Stelle im Original: "ä" wird dort laenger, "&nbsp;" kuerzer. */
function originalStelle(zeile, stelle, glaette) {
  let n = 0;
  for (const m of zeile.matchAll(ZEICHEN)) {
    const l = glaette(m[0]).length;
    if (n + l > stelle) return m.index;
    n += l;
  }
  return stelle;
}
const VORNAME = /(?:vor_?name|first_?name)["'`]?\s*[:=]\s*["'`]?([\p{L}][\p{L} -]*)/iu;
const NACHNAME = /(?:nach_?name|last_?name|familien_?name|surname)["'`]?\s*[:=]\s*["'`]?([\p{L}][\p{L} -]*)/iu;

/** Treffer einer Zeile: [{ was, spalte }]. Der Wert selbst wird nie zurueckgegeben, damit er in keiner Ausgabe landet. */
export function sucheKunden(zeile, a, glatt) {
  const funde = new Map();
  const melde = (was, von) => { if (!funde.has(`${was}:${von}`)) funde.set(`${was}:${von}`, { was, spalte: von + 1 }); };
  const glaette = (t) => klein(t, glatt).replace(GESCHUETZT, ' ');
  const g = glaette(zeile);
  const w = worte(g);

  if (a.namen.size || a.strassen.size) {
    for (let i = 0; i < w.length; i++) {
      if (a.namen.size && /^\p{L}/u.test(w[i].w)) {
        let s = w[i].w;
        for (let j = i + 1; j < Math.min(w.length, i + NAME_MAX); j++) {
          if (!NAMENSLUECKE.test(g.slice(w[j - 1].bis, w[j].von))) break;
          s += ` ${w[j].w}`;
          if (a.namen.has(s) || (s.endsWith('s') && a.namen.has(s.slice(0, -1)))) { melde('Kundenname', w[i].von); break; }
        }
      }
      if (a.strassen.size && i > 0 && /^\d{1,4}[a-z]?$/.test(w[i].w)) {
        const nr = [w[i].w];
        if (/^\d+$/.test(w[i].w) && /^[a-z]$/.test(w[i + 1]?.w || '')) nr.push(w[i].w + w[i + 1].w);
        let vorn = '';
        for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
          if (w[j + 1].von - w[j].bis > 3) break;
          vorn = strassenWort(w[j].w) + vorn;
          if (nr.some((n) => a.strassen.has(vorn + n))) { melde('Kundenanschrift', w[j].von); break; }
        }
      }
    }
  }
  if (a.namen.size && /name/.test(g)) {
    const [vor, nach] = [VORNAME, NACHNAME].map((m) => g.match(m));
    if (vor && nach && namensFormen(`${vor[1]} ${nach[1]}`, glatt).some((f) => a.namen.has(f))) melde('Kundenname', Math.min(vor.index, nach.index));
  }
  if (a.mails.size && g.includes('@')) for (const m of g.matchAll(MAIL)) if (a.mails.has(m[0].replace(/^[.%+-]+/, ''))) melde('Kunden-Mailadresse', m.index);
  if (a.telefone.size) for (const m of g.matchAll(RUF)) if (telefonTreffer(m[0], a.telefone)) melde('Kunden-Telefonnummer', m.index);
  if (a.nummern.size) nummernTreffer(g, a.nummern, melde);
  return [...funde.values()].map((f) => ({ ...f, spalte: originalStelle(String(zeile), f.spalte - 1, glaette) + 1 }));
}

/** Nachbarzahlen ("12 0170 …") gehoeren nicht zur Nummer: jede zusammenhaengende Folge der Zifferngruppen zaehlt. */
function telefonTreffer(text, telefone) {
  const gruppen = [...text.matchAll(/(?:\+|00)?\d+/g)].map((m) => m[0]);
  for (let i = 0; i < gruppen.length; i++) {
    let s = '';
    for (let j = i; j < gruppen.length; j++) {
      s += gruppen[j].replace('+', j === i ? '+' : '');
      if (ziffern(s).length > 16) break;
      const ohneLand = rufnummer(s);
      if ((ohneLand && telefone.has(ohneLand)) || (/^49\d/.test(s) && telefone.has(s.slice(2).replace(/^0/, '')))) return true;
    }
  }
  return false;
}

function nummernTreffer(g, nummern, melde) {
  const mitWort = NUMMERNWORT.test(g);
  for (const m of g.matchAll(KENNUNG)) {
    if (ziffern(m[0]).length < 3) continue;
    // "208415AB050" traegt hinten die Kundennummer: vor zwei Buchstaben nach einer Ziffer beginnt ein neues Stueck.
    const t = worte(m[0]).flatMap(({ w, von }) => { let ab = von; return w.split(/(?<=\d)(?=\p{L}{2})/u).map((x) => { ab += x.length; return { w: x, von: ab - x.length }; }); });
    for (let i = 0; i < t.length; i++) {
      let s = '';
      for (let j = i; j < Math.min(t.length, i + 6); j++) {
        s += t[j].w;
        const was = nummern.get(s);
        // Eine reine Zahl unter sechs Stellen trifft zufaellig; dann muss "Kundennummer" in der Zeile stehen.
        if (was && (s.length >= 6 || /\p{L}{2}/u.test(s) || mitWort)) melde(was, m.index + t[i].von);
      }
    }
  }
}
