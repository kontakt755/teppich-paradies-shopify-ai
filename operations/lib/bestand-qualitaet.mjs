/**
 * Qualitaetspruefung des ganzen Produktbestands - reine Funktionen ohne Netz.
 *
 * Eingabe: Export-Ordner von operations/scripts/bestand-pruefen.mjs (produkte.jsonl + zusatz.json).
 * Jede Regel ist eine kleine Funktion (ctx) => Befund[]; REGELN listet sie mit Gruppe und Sicherheit.
 * Die Regeln der Importpruefung (operations/lib/import-pruefung.mjs) laufen unveraendert mit, auf dem
 * ganzen Bestand (Regelname mit Praefix "import:"); was dort schon geprueft wird, steht hier nicht noch einmal.
 *
 * Massstab "ueblich" wie in der Importpruefung: Was mindestens 80 % der Kundenprodukte einer Produktart
 * tragen, fehlt einem Produkt dieser Art vermutlich. Pflichtfelder werden nie fest erfunden.
 *
 * Befund: { regel, handle, titel, produktart, status, text, gewicht } - gewicht ist Umsatz/Musternachfrage
 * aus einer optionalen CSV (--gewichte), sonst 0; sortiert wird nach gewicht, dann Sichtbarkeit.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  pruefeImporte, istMusterProdukt, istHilfsprodukt, istTeppichfliese, farbOption, kategorieSammlungen,
  UEBLICH_AB, MIN_VERGLEICH,
} from './import-pruefung.mjs';

const klein = (s) => String(s ?? '').trim().toLowerCase();
/** Vergleichsform fuer Namen: Kleinbuchstaben, Umlaute ausgeschrieben, nur Buchstaben und Ziffern. */
export const normal = (s) => klein(s).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------------------------------------------------------------- Einlesen

/** Metafeld-Werte, die als "leer" gelten. */
const leer = (v) => v == null || String(v).trim() === '' || v === '[]';

/** JSONL der Bulk-Abfrage (BULK_QUERY) zu Produkten. Zeilen mit __parentId haengen am Produkt oder an der Variante. */
export function jsonlZuBestand(text) {
  const produkte = new Map();
  const varianten = new Map();
  for (const zeile of String(text).split('\n')) {
    if (!zeile.trim()) continue;
    const o = JSON.parse(zeile);
    const id = String(o.id ?? '');
    if (!o.__parentId && id.includes('/Product/')) {
      produkte.set(id, normalisiere(o));
    } else if (id.includes('/ProductVariant/')) {
      const v = {
        id, sku: o.sku ?? '', title: o.title ?? '', price: o.price, image: o.image?.url ?? null,
        selectedOptions: o.selectedOptions ?? [], custom: {},
        einkaufLieferant: o.einkaufLieferant?.reference?.kuerzel?.value ?? null,
        einkaufFarbname: String(o.einkaufFarbname?.value ?? '').trim() || null,
        requiresShipping: o.inventoryItem?.requiresShipping ?? true,
        // nicht im Export (Recht read_shipping, Verbindungsgrenze) - die Importpruefung meldet das einmal
        versandprofil: null,
      };
      varianten.set(id, v);
      produkte.get(o.__parentId)?.variants.push(v);
    } else if (o.mediaContentType != null || id.includes('/MediaImage/') || id.includes('/Video/') || id.includes('/Model3d/')) {
      produkte.get(o.__parentId)?.medien.push({
        id, art: o.mediaContentType ?? null, alt: o.alt ?? '', url: o.image?.url ?? null,
        breite: o.image?.width ?? null, hoehe: o.image?.height ?? null, bytes: o.originalSource?.fileSize ?? null,
      });
    } else if (typeof o.namespace === 'string' && typeof o.key === 'string') {
      const p = produkte.get(o.__parentId);
      if (!p || leer(o.value)) continue;
      p.metafelder[`${o.namespace}.${o.key}`] = { typ: o.type ?? null, wert: o.value };
      if (o.namespace === 'custom') p.custom[o.key] = o.value;
    } else if (typeof o.handle === 'string' && o.__parentId) {
      produkte.get(o.__parentId)?.collections.push(o.handle);
    }
  }
  const liste = [...produkte.values()];
  for (const p of liste) {
    const erstes = p.medien.find((m) => m.breite);
    p.hauptbild = erstes ? { breite: erstes.breite, hoehe: erstes.hoehe, bytes: erstes.bytes } : null;
    p.mediaCount = p.mediaCount || p.medien.length;
  }
  return liste;
}

function normalisiere(o) {
  return {
    id: o.id, handle: o.handle, title: o.title ?? '', status: o.status, productType: o.productType ?? '',
    vendor: o.vendor ?? '', tags: o.tags ?? [], createdAt: o.createdAt, updatedAt: o.updatedAt ?? null,
    onlineStoreUrl: o.onlineStoreUrl ?? null, templateSuffix: o.templateSuffix ?? null,
    description: o.description ?? '', seo: { title: o.seo?.title ?? '', description: o.seo?.description ?? '' },
    category: o.category?.fullName ?? null, mediaCount: o.mediaCount?.count ?? 0, hauptbild: null,
    options: (o.options ?? []).map((x) => ({ name: x.name, values: x.values ?? [] })),
    collections: [], custom: {}, metafelder: {}, medien: [], variants: [],
  };
}

/** Export-Ordner (oder direkt eine produkte.jsonl) lesen. zusatz.json ist optional. */
export function ladeExport(ziel) {
  const istOrdner = fs.statSync(ziel).isDirectory();
  const jsonl = istOrdner ? path.join(ziel, 'produkte.jsonl') : ziel;
  const zusatzDatei = path.join(istOrdner ? ziel : path.dirname(ziel), 'zusatz.json');
  const produkte = jsonlZuBestand(fs.readFileSync(jsonl, 'utf8'));
  const zusatz = fs.existsSync(zusatzDatei) ? JSON.parse(fs.readFileSync(zusatzDatei, 'utf8')) : null;
  return { produkte, zusatz };
}

/** Gewicht je Handle aus einer CSV mit Spalten handle und gewicht (Trenner ; oder ,), z. B. hauptbilder.csv des Bilder-Audits. */
export function leseGewichte(text) {
  const zeilen = String(text).split(/\r?\n/).filter(Boolean);
  if (!zeilen.length) return new Map();
  const trenner = zeilen[0].includes(';') ? ';' : ',';
  const kopf = zeilen[0].split(trenner).map((s) => s.replace(/^"|"$/g, '').trim());
  const h = kopf.indexOf('handle');
  const g = kopf.indexOf('gewicht');
  if (h < 0 || g < 0) throw new Error('Gewichte-CSV braucht die Spalten handle und gewicht');
  const m = new Map();
  for (const z of zeilen.slice(1)) {
    const f = z.split(trenner).map((s) => s.replace(/^"|"$/g, '').trim());
    const n = Number(String(f[g]).replace(',', '.'));
    if (f[h] && Number.isFinite(n)) m.set(f[h], n);
  }
  return m;
}

// ---------------------------------------------------------------- Abgrenzung

/** Kundenprodukt: aktiv, kein Musterprodukt, kein Hilfsprodukt, kein Testprodukt. */
export function istKundenprodukt(p) {
  if (p.status !== 'ACTIVE' || istMusterProdukt(p) || istHilfsprodukt(p)) return false;
  return !(p.tags ?? []).some((t) => klein(t) === 'test');
}

/** Zubehoer und Service brauchen kein Raumbild und keine Bodentechnik. */
export const ZUBEHOER_ARTEN = Object.freeze(['zubehör', 'zubehoer', 'bauchemie', 'kleber', 'sockelleisten', 'profile', 'werkzeug', 'unterlage', 'unterlagen', 'service', 'pflege', 'leisten', 'treppenkanten', 'reinigung', 'grundierung', 'spachtelmasse']);
export function istZubehoer(p) {
  const art = klein(p.productType);
  if (ZUBEHOER_ARTEN.some((z) => art.includes(z))) return true;
  return (p.tags ?? []).some((t) => klein(t) === 'zubehoer');
}

const MUSTER_PRAEFIX = 'muster-';

// ---------------------------------------------------------------- Hilfen

function befund(p, regel, text, extra = {}) {
  return { regel, handle: p.handle, titel: p.title, produktart: p.productType || '', status: p.status ?? null, text, ...extra };
}

function nachArt(produkte) {
  const m = new Map();
  for (const p of produkte) {
    const art = p.productType || '';
    if (!m.has(art)) m.set(art, []);
    m.get(art).push(p);
  }
  return m;
}

/** Dateiname ohne Abfrage und ohne die Kennung, die Shopify bei doppeltem Hochladen anhaengt (_<uuid>). */
export function dateiStamm(url) {
  if (!url) return null;
  const name = decodeURIComponent(String(url).split('?')[0].split('/').pop() ?? '');
  return klein(name).replace(/_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\.)/, '');
}

const bilder = (p) => (p.medien ?? []).filter((m) => m.art === 'IMAGE' || (m.art == null && m.url));

/** Raumbild laut Skill raumbilder-recherche: Alt oder Dateiname enthaelt "raum" oder "RB_". Unsicher: Inhalt wird nicht angesehen. */
export function istRaumbild(m) {
  return /raum/i.test(m.alt ?? '') || /raum|(^|[\/_-])rb_/i.test(String(m.url ?? '').split('?')[0].split('/').pop() ?? '');
}

/** Levenshtein-Abstand, abgebrochen bei mehr als max. */
export function abstand(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let vorher = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const jetzt = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      jetzt[j] = Math.min(vorher[j] + 1, jetzt[j - 1] + 1, vorher[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (jetzt[j] < min) min = jetzt[j];
    }
    if (min > max) return max + 1;
    vorher = jetzt;
  }
  return vorher[b.length];
}

/** Breiten in cm aus einem Text ("400cm 500cm", "Breite 200 cm", "400/500 cm"). */
export function breitenAusText(text) {
  const s = String(text ?? '');
  const werte = new Set();
  for (const m of s.matchAll(/(\d{2,3}(?:\s*\/\s*\d{2,3})*)\s*cm\b/gi)) {
    for (const z of m[1].split('/')) werte.add(Number(z.trim()));
  }
  return [...werte].filter((n) => n >= 50 && n <= 600).sort((a, b) => a - b);
}

/** Wortmenge eines Textes (3-Wort-Folgen) fuer den Aehnlichkeitsvergleich, ohne Produktnamen. */
export function schindeln(text, ohne = []) {
  let s = ` ${normal(text)} `;
  for (const w of ohne) if (w && w.length > 2) s = s.split(` ${w} `).join(' ');
  const woerter = s.trim().split(/\s+/).filter((w) => w && !/^\d+$/.test(w));
  const menge = new Set();
  for (let i = 0; i + 2 < woerter.length; i++) menge.add(`${woerter[i]} ${woerter[i + 1]} ${woerter[i + 2]}`);
  return menge;
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let gleich = 0;
  const [k, g] = a.size < b.size ? [a, b] : [b, a];
  for (const x of k) if (g.has(x)) gleich += 1;
  return gleich / (a.size + b.size - gleich);
}

// ---------------------------------------------------------------- Regeln: Bilder

export function regelNurEinBild(ctx) {
  return ctx.kunden.filter((p) => bilder(p).length === 1).map((p) => befund(p, 'bild-nur-eins', 'nur ein Bild'));
}

/** Doppelt: gleicher Dateistamm oder gleiche Abmessung und Dateigroesse am selben Produkt (Pruefsummen liefert die API nicht). */
export function regelDoppelteBilder(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const bs = bilder(p);
    const nachStamm = new Map();
    const nachMass = new Map();
    for (const m of bs) {
      const s = dateiStamm(m.url);
      if (s) nachStamm.set(s, (nachStamm.get(s) ?? 0) + 1);
      if (m.breite && m.bytes) {
        const k = `${m.breite}x${m.hoehe}:${m.bytes}`;
        nachMass.set(k, (nachMass.get(k) ?? 0) + 1);
      }
    }
    const stamm = [...nachStamm].filter(([, n]) => n > 1);
    const mass = [...nachMass].filter(([, n]) => n > 1);
    const zuviel = Math.max(stamm.reduce((a, [, n]) => a + n - 1, 0), mass.reduce((a, [, n]) => a + n - 1, 0));
    if (zuviel) out.push(befund(p, 'bild-doppelt', `${zuviel} doppelte(s) Bild(er) von ${bs.length}${stamm.length ? ` (z. B. ${stamm[0][0]})` : ` (gleiche Masse und Groesse ${mass[0][0]})`}`, { anzahl: zuviel }));
  }
  return out;
}

export const BILD_MIN_KANTE = 1000;
export function regelKleineBilder(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const klein1000 = bilder(p).filter((m) => m.breite && Math.max(m.breite, m.hoehe ?? 0) < BILD_MIN_KANTE);
    if (klein1000.length) out.push(befund(p, 'bild-unter-1000px', `${klein1000.length} von ${bilder(p).length} Bildern unter ${BILD_MIN_KANTE} px (kleinstes ${Math.min(...klein1000.map((m) => Math.max(m.breite, m.hoehe ?? 0)))} px)`, { anzahl: klein1000.length }));
  }
  return out;
}

/** Farbe ohne eigenes Bild: weder Variantenbild noch ein Bild, dessen Alt-Text die Farbe nennt. */
export function regelFarbeOhneBild(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const option = farbOption(p);
    if (!option || option.values.length < 2) continue;
    const alts = bilder(p).map((m) => ` ${normal(m.alt)} `);
    const mitVariantenbild = new Set();
    for (const v of p.variants) {
      const wert = (v.selectedOptions ?? []).find((o) => klein(o.name) === klein(option.name))?.value;
      if (wert && v.image) mitVariantenbild.add(klein(wert));
    }
    const ohne = option.values.filter((w) => !mitVariantenbild.has(klein(w)) && !alts.some((a) => a.includes(` ${normal(w)} `)));
    if (ohne.length) out.push(befund(p, 'farbe-ohne-bild', `${ohne.length} von ${option.values.length} Farben ohne eigenes Bild: ${ohne.slice(0, 5).join(', ')}${ohne.length > 5 ? ' ...' : ''}`, { anzahl: ohne.length }));
  }
  return out;
}

/**
 * Ohne Raumbild (Vermutung): nur Bodenware; Teppich nach Mass ausgenommen (Kettelbilder, Skill raumbilder-recherche),
 * Restposten auch: Sie zeigen das echte Foto der Rolle samt Schnittkante (Skill restrollen-bilder, regelRestrolleKante).
 * Gemeldet nur in Produktarten, in denen mindestens die Haelfte ein erkennbares Raumbild hat - sonst taugt die
 * Erkennung ueber Alt-Text und Dateiname dort nicht (Anteil steht in der Zusammenfassung "nicht erkennbar").
 */
export function regelKeinRaumbild(ctx) {
  const out = [];
  const ware = ctx.kunden.filter((p) => !istZubehoer(p) && !istRestposten(p) && !istMassteppich(p) && bilder(p).length);
  for (const [art, liste] of nachArt(ware)) {
    const mit = liste.filter((p) => bilder(p).some(istRaumbild)).length;
    if (liste.length < MIN_VERGLEICH || mit / liste.length < 0.5) {
      if (liste.length >= MIN_VERGLEICH && mit < liste.length) ctx.hinweise?.push(`kein-raumbild: ${art} nicht erkennbar (${mit} von ${liste.length} mit "raum"/"RB_" in Alt oder Dateiname)`);
      continue;
    }
    for (const p of liste) if (!bilder(p).some(istRaumbild)) out.push(befund(p, 'kein-raumbild', `kein Bild mit "raum"/"RB_" in Alt-Text oder Dateiname (${bilder(p).length} Bilder; ${mit} von ${liste.length} ${art}-Produkten haben eins) - Vermutung, Bildinhalt nicht angesehen`));
  }
  return out;
}

const istRestposten = (p) => (p.tags ?? []).some((t) => klein(t) === 'sonderposten');
const istMassteppich = (p) => /nach ma(ss|ß)/i.test(p.productType);

/** Restrolle ohne Bild der Schnittkante oder Ecke (Skill restrollen-bilder); Kettelteppiche aus Rollen prueft regelKanteFehlt. */
export function regelRestrolleKante(ctx) {
  return ctx.kunden
    .filter((p) => istRestposten(p) && !istMassteppich(p) && !istZubehoer(p) && !bilder(p).some((m) => /kante|ecke|kettel|schräg|schraeg/i.test(m.alt ?? '')))
    .map((p) => befund(p, 'restrolle-kante-fehlt', `kein Bild mit Schnittkante oder Ecke im Alt-Text (${bilder(p).length} Bilder)`));
}

const KANTENBILD = /kettelecke|teppichecke|einfassung|kante|gekettelt|paspel|cover/i;
/**
 * Teppich nach Mass: je Farbe ein Bild der eingefassten Kante - das Startbild der Galerie (snippets/tp-mass-startbild),
 * ohne Treffer bleibt es leer. Ein Bild gehoert zur laengsten Farbe, die im Alt-Text steht ("Grau Dunkel", nicht "Grau");
 * die Kante muss dahinter stehen, sonst zaehlt der Produktname ("Kettelteppich") mit. Skizzen gehoeren zu keiner Farbe.
 */
export function regelKanteFehlt(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    if (p.productType !== 'Teppich nach Maß' || !bilder(p).length) continue;
    const farben = farbOption(p)?.values ?? [];
    const jeLaenge = [...farben].sort((a, b) => b.length - a.length);
    const mit = new Set();
    for (const m of bilder(p)) {
      const alt = String(m.alt ?? '');
      if (/skizze/i.test(alt)) continue;
      const farbe = jeLaenge.find((f) => alt.includes(f));
      if (farbe && KANTENBILD.test(alt.slice(alt.indexOf(farbe) + farbe.length))) mit.add(farbe);
    }
    const ohne = farben.filter((f) => !mit.has(f));
    if (ohne.length) out.push(befund(p, 'kante-fehlt', `${ohne.length} von ${farben.length} Farben ohne Bild der eingefassten Kante: ${ohne.slice(0, 6).join(', ')}${ohne.length > 6 ? ' ...' : ''}`, { farben: ohne }));
  }
  return out;
}

export function regelAltFehlt(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const ohne = bilder(p).filter((m) => !String(m.alt ?? '').trim());
    if (ohne.length) out.push(befund(p, 'alt-fehlt', `${ohne.length} von ${bilder(p).length} Bildern ohne Alt-Text`, { anzahl: ohne.length }));
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Daten

/** Diese Namensraeume tragen Produkt- und Serviceangaben; SEO, Einkauf, Bewertungen und App-Felder zaehlen nicht. */
export const DATEN_NAMENSRAEUME = Object.freeze(['custom', 'service']);

/** Felder, die 80 % der Kundenprodukte einer Art (mindestens 5) tragen - je Art abgeleitet, nicht festgelegt. */
export function ueblicheDatenfelder(kunden, { ab = UEBLICH_AB, min = MIN_VERGLEICH } = {}) {
  const m = new Map();
  for (const [art, liste] of nachArt(kunden)) {
    if (liste.length < min) continue;
    const zaehler = new Map();
    for (const p of liste) for (const k of Object.keys(p.metafelder)) {
      if (DATEN_NAMENSRAEUME.includes(k.split('.')[0])) zaehler.set(k, (zaehler.get(k) ?? 0) + 1);
    }
    m.set(art, { anzahl: liste.length, felder: [...zaehler].filter(([, n]) => n / liste.length >= ab).map(([k]) => k).sort() });
  }
  return m;
}

export function regelDatenFehlen(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const u = ctx.ueblich.get(p.productType || '');
    if (!u) continue;
    const fehlt = u.felder.filter((k) => !(k in p.metafelder));
    if (fehlt.length) out.push(befund(p, 'daten-fehlen', `fehlt, was ${Math.round(UEBLICH_AB * 100)} % der ${u.anzahl} ${p.productType}-Produkte tragen: ${fehlt.join(', ')}`, { anzahl: fehlt.length, felder: fehlt }));
  }
  return out;
}

/** Titel nennt andere Breiten als die Varianten (z. B. Titel 400 cm, Variante 500 cm). */
export function regelBreiteWiderspruch(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const opt = (p.options ?? []).find((o) => /^breite$|rollenbreite/i.test(o.name));
    if (!opt) continue;
    const imTitel = breitenAusText(p.title);
    if (!imTitel.length) continue;
    const varianten = [...new Set(opt.values.flatMap((w) => breitenAusText(w)))];
    if (!varianten.length) continue;
    const nurTitel = imTitel.filter((b) => !varianten.includes(b));
    const nurVariante = varianten.filter((b) => !imTitel.includes(b));
    if (nurTitel.length || nurVariante.length) {
      out.push(befund(p, 'breite-widerspruch', `Titel ${imTitel.join('/')} cm, Varianten ${varianten.join('/')} cm${nurTitel.length ? ` - im Titel, ohne Variante: ${nurTitel.join('/')}` : ''}${nurVariante.length ? ` - Variante, nicht im Titel: ${nurVariante.join('/')}` : ''}`));
    }
  }
  return out;
}

/**
 * Art-Tag passt nicht zur Produktart. Teppichfliesen tragen bewusst die Produktart "Teppichboden"
 * (import-pruefung.mjs, istTeppichfliese) - gemeldet wird dort nur der fehlende Tag "art: teppichfliese".
 */
export function regelArtWiderspruch(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    if (istTeppichfliese(p) && !(p.tags ?? []).some((t) => klein(t) === 'art: teppichfliese') && !/sauberlauf/i.test(p.title)) {
      out.push(befund(p, 'art-widerspruch', 'Teppichfliese nach Name oder Kategorie, aber ohne Tag "art: teppichfliese"'));
    }
  }
  // Seltene art:-Tags innerhalb einer Produktart (hoechstens 3 Produkte und unter 3 %).
  for (const [art, liste] of nachArt(ctx.kunden)) {
    if (liste.length < 20) continue;
    const zaehler = new Map();
    for (const p of liste) for (const t of p.tags) if (/^art:/i.test(t)) zaehler.set(klein(t), (zaehler.get(klein(t)) ?? 0) + 1);
    for (const p of liste) {
      const selten = p.tags.filter((t) => /^art:/i.test(t)).map(klein).filter((t) => zaehler.get(t) <= 3 && zaehler.get(t) / liste.length < 0.03);
      if (selten.length) out.push(befund(p, 'art-widerspruch', `Tag ${selten.map((t) => `"${t}"`).join(', ')} ist in der Produktart ${art} selten (${selten.map((t) => zaehler.get(t)).join('/')} von ${liste.length}) - Tippfehler oder falsche Produktart?`));
    }
  }
  return out;
}

/** Englische Farbwoerter in Titeln (Wohnteppiche heissen "... Grey Teppich", die Option "Grau"). */
export const FARB_UEBERSETZUNG = Object.freeze({
  grau: ['grey', 'gray'], hellgrau: ['lightgrey', 'lightgray', 'light'], dunkelgrau: ['darkgrey', 'darkgray', 'dark'], mokka: ['mocca', 'mocha'], creme: ['cream', 'creme'], blau: ['blue'], gruen: ['green'], braun: ['brown'], schwarz: ['black'],
  weiss: ['white'], rot: ['red'], rosa: ['rose', 'pink'], gelb: ['yellow'], silber: ['silver'], anthrazit: ['anthracite', 'anthrazit'],
  natur: ['natural', 'nature'], bunt: ['multi', 'multicolor'], elfenbein: ['ivory'], terrakotta: ['terra', 'terracotta'], lila: ['lilac', 'purple'],
  tuerkis: ['turquoise', 'turkis'], petrol: ['petrol'], gold: ['gold'], taupe: ['taupe'], beige: ['beige'], sand: ['sand'], orange: ['orange'],
});
const farbWoerter = (wert) => normal(wert).split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w)).flatMap((w) => [w, ...(FARB_UEBERSETZUNG[w] ?? [])]);
function nenntFarbe(p) {
  const opt = farbOption(p);
  if (!opt || opt.values.length !== 1) return null;
  const woerter = farbWoerter(opt.values[0]);
  if (!woerter.length || /^(standard|default|einheitlich|wie abgebildet)$/.test(normal(opt.values[0]))) return null;
  const titel = ` ${normal(p.title)} ${normal(p.handle)} `;
  return woerter.some((w) => titel.includes(` ${w}`));
}

/** Nur eine Farbe als Option, der Titel nennt sie nicht - gemeldet nur, wo die Mehrheit der Art die Farbe im Titel fuehrt. */
export function regelFarbeTitel(ctx) {
  const out = [];
  for (const [art, liste] of nachArt(ctx.kunden)) {
    const einfarbig = liste.filter((p) => nenntFarbe(p) !== null);
    if (einfarbig.length < MIN_VERGLEICH) continue;
    const mit = einfarbig.filter((p) => nenntFarbe(p)).length;
    if (mit / einfarbig.length < 0.5) continue;
    for (const p of einfarbig) if (!nenntFarbe(p)) out.push(befund(p, 'farbe-titel', `Option Farbe "${farbOption(p).values[0]}", Titel nennt sie nicht (${mit} von ${einfarbig.length} einfarbigen ${art}-Produkten tun es)`));
  }
  return out;
}

/** Metaobjekt-Eintraege desselben Typs mit fast gleichem Namen (Tippfehler, Umlaut, Leerzeichen). */
export function regelMetaobjektTippfehler(ctx) {
  const out = [];
  const nachTyp = new Map();
  for (const e of ctx.zusatz?.metaobjekte ?? []) {
    if (!nachTyp.has(e.type)) nachTyp.set(e.type, []);
    nachTyp.get(e.type).push(e);
  }
  for (const [typ, liste] of nachTyp) {
    for (let i = 0; i < liste.length; i++) for (let j = i + 1; j < liste.length; j++) {
      const a = normal(liste[i].displayName);
      const b = normal(liste[j].displayName);
      if (!a || !b) continue;
      const gleich = a === b || a.replace(/ /g, '') === b.replace(/ /g, '');
      const fast = Math.min(a.length, b.length) >= 6 && abstand(a, b, 2) <= (Math.min(a.length, b.length) >= 10 ? 2 : 1);
      // Zahlenwerte (Nutzungsklasse 32/33, Bfl-s1/Cfl-s1) unterscheiden sich gewollt nur in einem Zeichen.
      const nurZiffer = a.replace(/\d/g, '#') === b.replace(/\d/g, '#') || /^[a-z]{1,3}fl/.test(a);
      if (gleich || (fast && !nurZiffer)) {
        out.push({ regel: 'metaobjekt-tippfehler', handle: `${typ}:${liste[i].handle}`, titel: `${liste[i].displayName} / ${liste[j].displayName}`, produktart: typ, status: null, text: `${typ}: "${liste[i].displayName}" und "${liste[j].displayName}" ${gleich ? 'sind gleich geschrieben (Doppel)' : 'unterscheiden sich kaum (Tippfehler?)'}` });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Zuordnung

/** Zeitlich begrenzte Sammlungen (Aktionen, Reste) sind keine Kategorie, in der ein Produkt liegen muss. */
export const AKTIONS_SAMMLUNG = /black-week|cyber|aktion|angebot|sale|rabatt|weihnacht|neuheit|ausverkauf|restposten|sonderposten|reste/;
const kategorienFuerVergleich = (p) => kategorieSammlungen(p).filter((h) => !AKTIONS_SAMMLUNG.test(h));

/**
 * Hauptkategorie je Produktart: Sammlung (ohne intern-* und Aktionen), in der mindestens 80 % der Art liegen.
 * Teppichfliesen tragen bewusst die Produktart Teppichboden und haben eigene Kategorien - sie zaehlen nicht mit.
 */
export function hauptkategorien(kunden, { ab = UEBLICH_AB, min = MIN_VERGLEICH } = {}) {
  const m = new Map();
  for (const [art, liste] of nachArt(kunden.filter((p) => !istTeppichfliese(p)))) {
    if (liste.length < min) continue;
    const zaehler = new Map();
    for (const p of liste) for (const h of new Set(kategorienFuerVergleich(p))) zaehler.set(h, (zaehler.get(h) ?? 0) + 1);
    const haupt = [...zaehler].filter(([, n]) => n / liste.length >= ab).map(([h]) => h);
    if (haupt.length) m.set(art, haupt);
  }
  return m;
}

/** Produkt fehlt in einer Sammlung, in der fast alle Produkte seiner Art liegen (falsche Produktart oder fehlende Zuordnung). */
export function regelKategorieTyp(ctx) {
  const out = [];
  const haupt = hauptkategorien(ctx.kunden);
  for (const p of ctx.kunden) {
    if (istTeppichfliese(p)) continue;
    const soll = haupt.get(p.productType || '');
    if (!soll) continue;
    const fehlt = soll.filter((h) => !p.collections.includes(h));
    if (fehlt.length) out.push(befund(p, 'kategorie-typ', `nicht in ${fehlt.join(', ')} - dort liegen mindestens ${Math.round(UEBLICH_AB * 100)} % der ${p.productType}-Produkte; Produktart oder Regel der Sammlung pruefen`));
  }
  return out;
}

const REFERENZ = /metaobject_reference/;
function referenzen(p) {
  const ids = [];
  for (const { typ, wert } of Object.values(p.metafelder)) {
    if (!REFERENZ.test(typ ?? '')) continue;
    if (String(wert).startsWith('[')) { try { ids.push(...JSON.parse(wert)); } catch { /* kein JSON */ } } else ids.push(wert);
  }
  return ids;
}

/**
 * Filterwert ohne Produkt: Metaobjekt-Eintrag eines Typs, auf den Produktmetafelder verweisen, den aber kein
 * Kundenprodukt nutzt; dazu Auswahlwerte (validations choices) von Produkt-Metafeldern, die kein Kundenprodukt traegt.
 */
export function regelFilterwertOhneProdukt(ctx) {
  const out = [];
  const genutzt = new Set(ctx.kunden.flatMap(referenzen));
  const alleRef = new Set(ctx.produkte.flatMap(referenzen));
  const eintraege = ctx.zusatz?.metaobjekte ?? [];
  const typen = new Set(eintraege.filter((e) => alleRef.has(e.id)).map((e) => e.type));
  for (const e of eintraege) {
    if (typen.has(e.type) && !genutzt.has(e.id)) {
      out.push({ regel: 'filterwert-ohne-produkt', handle: `${e.type}:${e.handle}`, titel: e.displayName, produktart: e.type, status: null, text: `Metaobjekt ${e.type} "${e.displayName}" an keinem aktiven Produkt${alleRef.has(e.id) ? ' (nur an Entwurf/Archiv/Muster)' : ''}` });
    }
  }
  for (const d of ctx.zusatz?.definitionen ?? []) {
    const choices = (d.validations ?? []).find((v) => v.name === 'choices');
    if (!choices) continue;
    let werte = [];
    try { werte = JSON.parse(choices.value); } catch { continue; }
    const k = `${d.namespace}.${d.key}`;
    const vorhanden = new Set();
    for (const p of ctx.kunden) {
      const w = p.metafelder[k]?.wert;
      if (w == null) continue;
      if (String(w).startsWith('[')) { try { for (const x of JSON.parse(w)) vorhanden.add(x); } catch { vorhanden.add(w); } } else vorhanden.add(w);
    }
    for (const w of werte) if (!vorhanden.has(w)) out.push({ regel: 'filterwert-ohne-produkt', handle: `${k}:${w}`, titel: w, produktart: k, status: null, text: `Auswahlwert "${w}" von ${k} (${d.name}) an keinem aktiven Produkt` });
  }
  return out;
}

/** Kundenprodukt ohne einen einzigen Metaobjekt-Filterwert, wo 80 % seiner Art welche tragen. */
export function regelOhneFilterwerte(ctx) {
  const out = [];
  for (const [art, liste] of nachArt(ctx.kunden)) {
    if (liste.length < MIN_VERGLEICH) continue;
    const mit = liste.filter((p) => referenzen(p).length);
    if (mit.length / liste.length < UEBLICH_AB) continue;
    for (const p of liste) if (!referenzen(p).length) out.push(befund(p, 'ohne-filterwerte', `keine Filterwerte (Metaobjekt-Verweise), ${mit.length} von ${liste.length} ${art}-Produkten haben welche`));
  }
  return out;
}

/** Linienname: erstes Wort des Titels ohne Marke davor (z. B. "Kontura Teppichboden 400cm" -> kontura). */
export function linienName(p) {
  const w = normal(p.title).split(' ').filter(Boolean);
  if (!w.length) return null;
  const marken = new Set(normal(p.vendor).split(' ').filter(Boolean));
  const ohneMarke = w.filter((x, i) => !(i < 2 && marken.has(x)));
  return ohneMarke[0] && ohneMarke[0].length > 2 ? ohneMarke[0] : null;
}

/**
 * Unvollstaendige Linie (Vermutung): Produkte derselben Linie in verschiedenen Produktarten (Teppichboden,
 * Teppich nach Mass, Laeufer ...) - Farben, die das Geschwister fuehrt, fehlen hier. Kann gewollt sein
 * (Farbe nicht im Format lieferbar); Restposten/Sonderposten zaehlen nicht.
 */
export function regelLinieLuecke(ctx) {
  const out = [];
  const gruppen = new Map();
  for (const p of ctx.kunden) {
    if ((p.tags ?? []).some((t) => ['sonderposten', 'auslauf'].includes(klein(t)))) continue;
    const opt = farbOption(p);
    const linie = linienName(p);
    if (!opt || !linie || opt.values.length < 2) continue;
    const k = `${klein(p.vendor)}|${linie}`;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push({ p, farben: new Set(opt.values.map(normal)), roh: new Map(opt.values.map((v) => [normal(v), v])) });
  }
  for (const liste of gruppen.values()) {
    if (liste.length < 2) continue;
    for (const a of liste) {
      const fehlt = new Map();
      for (const b of liste) {
        if (a === b || a.p.productType === b.p.productType) continue;
        // Nur vergleichen, wenn sich die Farbwelten ueberhaupt decken (sonst ist es keine gemeinsame Linie).
        const gemeinsam = [...a.farben].filter((f) => b.farben.has(f)).length;
        if (gemeinsam < Math.max(2, Math.min(a.farben.size, b.farben.size) * 0.5)) continue;
        for (const f of b.farben) if (!a.farben.has(f)) fehlt.set(f, `${b.roh.get(f)} (in ${b.p.handle})`);
      }
      if (fehlt.size) out.push(befund(a.p, 'linie-luecke', `${fehlt.size} Farbe(n) des Geschwisterprodukts fehlen: ${[...fehlt.values()].slice(0, 4).join(', ')}${fehlt.size > 4 ? ' ...' : ''} - Vermutung, Lieferbarkeit im Format nicht geprueft`, { anzahl: fehlt.size }));
    }
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Erreichbarkeit

const pfad = (s) => klein(String(s ?? '').replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]).replace(/\/+$/, '');

/** Archiviertes Produkt ohne 301 von /products/<handle>; Weiterleitung, deren Ziel ein archiviertes oder fehlendes Produkt ist. */
export function regelWeiterleitung(ctx) {
  if (!ctx.zusatz?.weiterleitungen) return [];
  const out = [];
  const quellen = new Map(ctx.zusatz.weiterleitungen.map((r) => [pfad(r.path), r.target]));
  const nachHandle = new Map(ctx.produkte.map((p) => [p.handle, p]));
  const kollektionen = new Set((ctx.zusatz.kollektionen ?? []).map((k) => k.handle));
  for (const p of ctx.produkte) {
    if (p.status !== 'ARCHIVED' || istMusterProdukt(p) || istHilfsprodukt(p)) continue;
    // Testprodukte (Tag test oder Handle tp-...-test-...) hatten nie Kundenlinks.
    if ((p.tags ?? []).some((t) => klein(t) === 'test') || /^tp-.*test/.test(p.handle)) continue;
    if (!quellen.has(`/products/${klein(p.handle)}`)) out.push(befund(p, 'archiviert-ohne-weiterleitung', `archiviert, /products/${p.handle} leitet nicht weiter (404 fuer alte Links und Suchtreffer)`));
  }
  for (const r of ctx.zusatz.weiterleitungen) {
    const ziel = pfad(r.target);
    const mp = ziel.match(/^\/products\/([^/]+)$/);
    const mk = ziel.match(/^\/collections\/([^/]+)$/);
    let grund = null;
    if (mp) {
      const z = nachHandle.get(mp[1]);
      if (!z) grund = 'Zielprodukt gibt es nicht (mehr)';
      else if (z.status !== 'ACTIVE') grund = `Zielprodukt steht auf ${z.status}`;
    } else if (mk && kollektionen.size && !kollektionen.has(mk[1])) grund = 'Zielsammlung gibt es nicht';
    if (quellen.has(ziel)) grund = `Kette: Ziel leitet selbst weiter nach ${quellen.get(ziel)}`;
    if (grund) out.push({ regel: 'weiterleitung-ins-leere', handle: r.path, titel: r.target, produktart: '', status: null, text: `${r.path} -> ${r.target}: ${grund}` });
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Texte und SEO

export const TEXT_MIN = 200;

export function regelSeoFehlt(ctx) {
  const out = [];
  for (const p of ctx.kunden) {
    const t = String(p.seo?.title ?? '').trim();
    const d = String(p.seo?.description ?? '').trim();
    if (!t || !d) out.push(befund(p, 'seo-fehlt', `${!t ? 'SEO-Titel' : ''}${!t && !d ? ' und ' : ''}${!d ? 'SEO-Beschreibung' : ''} leer (Shopify nimmt dann Titel bzw. Textanfang)`));
  }
  return out;
}

/** Gleicher SEO-Titel oder gleiche SEO-Beschreibung bei mehreren Kundenprodukten (leere zaehlen als Produkttitel bzw. Textanfang). */
export function regelSeoDoppelt(ctx) {
  const out = [];
  for (const [feld, wert] of [['Titel', (p) => p.seo?.title || p.title], ['Beschreibung', (p) => p.seo?.description || String(p.description).slice(0, 160)]]) {
    const gruppen = new Map();
    for (const p of ctx.kunden) {
      const k = normal(wert(p));
      if (!k) continue;
      if (!gruppen.has(k)) gruppen.set(k, []);
      gruppen.get(k).push(p);
    }
    for (const liste of gruppen.values()) {
      if (liste.length < 2) continue;
      for (const p of liste) out.push(befund(p, 'seo-doppelt', `SEO-${feld} gleich bei ${liste.length} Produkten (z. B. ${liste.filter((x) => x !== p).slice(0, 2).map((x) => x.handle).join(', ')})`, { gruppe: normal(wert(p)).slice(0, 80) }));
    }
  }
  return out;
}

export function regelTextKurz(ctx) {
  return ctx.kunden.filter((p) => String(p.description).trim().length < TEXT_MIN)
    .map((p) => befund(p, 'text-kurz', `Produkttext ${String(p.description).trim().length} Zeichen (unter ${TEXT_MIN})`));
}

/** Gleichlautende Texte je Produktart: Jaccard der 3-Wort-Folgen ohne Produktnamen und Farben ab 0,9. */
export const TEXT_GLEICH_AB = 0.9;
export function regelTextGleich(ctx) {
  const out = [];
  for (const liste of nachArt(ctx.kunden).values()) {
    const mitText = liste.filter((p) => String(p.description).length >= TEXT_MIN).slice(0, 2000);
    const sets = mitText.map((p) => {
      const ohne = [...normal(p.title).split(' '), ...(farbOption(p)?.values ?? []).flatMap((v) => normal(v).split(' '))];
      return schindeln(p.description, ohne);
    });
    const partner = new Map();
    for (let i = 0; i < mitText.length; i++) for (let j = i + 1; j < mitText.length; j++) {
      if (jaccard(sets[i], sets[j]) >= TEXT_GLEICH_AB) {
        for (const [x, y] of [[i, j], [j, i]]) {
          if (!partner.has(x)) partner.set(x, []);
          partner.get(x).push(y);
        }
      }
    }
    // Je Gruppe (zusammenhaengende Paare) ein Befund am wichtigsten Produkt - sonst ertraenkt eine Vorlage fuer 500 Dekore den Bericht.
    const gesehen = new Set();
    for (const start of partner.keys()) {
      if (gesehen.has(start)) continue;
      const gruppe = [];
      const stapel = [start];
      while (stapel.length) {
        const i = stapel.pop();
        if (gesehen.has(i)) continue;
        gesehen.add(i);
        gruppe.push(mitText[i]);
        for (const j of partner.get(i) ?? []) if (!gesehen.has(j)) stapel.push(j);
      }
      gruppe.sort((a, b) => (ctx.gewicht?.(b.handle) ?? 0) - (ctx.gewicht?.(a.handle) ?? 0) || a.handle.localeCompare(b.handle));
      const [kopf, ...rest] = gruppe;
      out.push(befund(kopf, 'text-gleich', `${gruppe.length} Produkte mit fast gleichem Text (ohne Name und Farben): ${rest.slice(0, 3).map((x) => x.handle).join(', ')}${rest.length > 3 ? ' ...' : ''}`, { anzahl: gruppe.length, mitglieder: gruppe.map((x) => x.handle) }));
    }
  }
  return out;
}

/** Pflege- und Verlegehinweise: im Text, in einem Metafeld (Schluessel mit pflege/verleg/anleitung/datenblatt). Gemeldet nur, wo die Mehrheit der Art sie hat. */
// "pflegeleicht" ist eine Eigenschaft, kein Hinweis (Bestand 23.12.: Vinyl galt sonst durchweg als versorgt).
const PFLEGE = /pflege(?!leicht)|reinig/i;
const VERLEGE = /verleg|montage|einbau/i;
const hatHinweis = (p, re) => re.test(p.description) || Object.keys(p.metafelder).some((k) => re.test(k) || /anleitung|datenblatt/i.test(k));
export function regelPflegeVerlegung(ctx) {
  const out = [];
  for (const [art, liste] of nachArt(ctx.kunden.filter((p) => !istZubehoer(p)))) {
    if (liste.length < MIN_VERGLEICH) continue;
    for (const [name, re] of [['Pflegehinweis', PFLEGE], ['Verlegehinweis', VERLEGE]]) {
      const mit = liste.filter((p) => hatHinweis(p, re)).length;
      if (mit / liste.length < 0.5) { ctx.hinweise?.push(`${name}: ${art} ohne Mehrheit, nicht je Produkt gemeldet (${mit} von ${liste.length} haben einen)`); continue; }
      for (const p of liste) if (!hatHinweis(p, re)) out.push(befund(p, 'pflege-verlegung-fehlt', `kein ${name} in Text oder Metafeld (${mit} von ${liste.length} ${art}-Produkten haben einen)`));
    }
  }
  return out;
}

const zahl = (p, k) => {
  const w = Number(String(p.metafelder?.[k]?.wert ?? '').replace(',', '.'));
  return Number.isFinite(w) && w > 0 ? w : null;
};

/**
 * Veraltete Angaben im Text, je gegen das Metafeld des Produkts selbst (das ist die Quelle, die Rechner und Warenkorb
 * nutzen): Mindestpreis gegen service.mindestpreis, Hoechstmass gegen service.max_breite_cm/max_laenge_cm.
 * Ohne Metafeld kein Urteil - dieselbe Zahl kann bei einer Linie stimmen und bei der naechsten veraltet sein
 * (Bestand 23.12.: "500 × 600 cm" ist bei Marken-Massteppichen mit max_laenge_cm 600 richtig).
 */
export const VERALTET = Object.freeze([
  {
    muster: /mindestpreis\D{0,15}(\d{2,3})(?:[,.]\d{2})?\s*(?:,-|€|eur)/i,
    pruefe: (p, m) => {
      const soll = zahl(p, 'service.mindestpreis');
      return soll != null && Number(m[1]) !== Math.round(soll) ? `service.mindestpreis ist ${soll} €` : null;
    },
  },
  {
    muster: /(?:bis|max(?:imal)?\.?|h(?:oe|ö)chstens)\s*(?:zu\s*)?(\d{3})\s*[x×]\s*(\d{3,4})\s*cm/i,
    pruefe: (p, m) => {
      const b = zahl(p, 'service.max_breite_cm');
      const l = zahl(p, 'service.max_laenge_cm');
      if (b == null || l == null) return null;
      const text = [Number(m[1]), Number(m[2])].sort((x, y) => x - y).join('×');
      const soll = [b, l].sort((x, y) => x - y).join('×');
      return text !== soll ? `service.max_breite_cm × max_laenge_cm ist ${b} × ${l} cm` : null;
    },
  },
]);
function texteVon(p) {
  const t = [['Text', p.description], ['SEO-Beschreibung', p.seo?.description], ['SEO-Titel', p.seo?.title]];
  for (const [k, { typ, wert }] of Object.entries(p.metafelder)) if (/text_field|rich_text/.test(typ ?? '')) t.push([k, wert]);
  return t;
}
export function regelVeraltet(ctx, liste = VERALTET) {
  const out = [];
  for (const p of ctx.kunden) {
    for (const [ort, text] of texteVon(p)) for (const v of liste) {
      const m = String(text ?? '').match(v.muster);
      const grund = m && v.pruefe(p, m);
      if (grund) out.push(befund(p, 'veraltete-angabe', `${ort}: "${m[0]}" - ${grund}`));
    }
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Zubehoer

export const ERGAENZUNG = 'shopify--discovery--product_recommendation.complementary_products';
/** Bodenprodukt ohne verknuepfte Ergaenzungsprodukte (Search & Discovery), wo die Haelfte seiner Art welche hat. */
export function regelZubehoer(ctx) {
  const out = [];
  for (const [art, liste] of nachArt(ctx.kunden.filter((p) => !istZubehoer(p)))) {
    if (liste.length < MIN_VERGLEICH) continue;
    const mit = liste.filter((p) => ERGAENZUNG in p.metafelder).length;
    if (!mit || mit / liste.length < 0.5) continue;
    for (const p of liste) if (!(ERGAENZUNG in p.metafelder)) out.push(befund(p, 'zubehoer-fehlt', `keine Ergaenzungsprodukte verknuepft (${mit} von ${liste.length} ${art}-Produkten haben welche)`));
  }
  return out;
}

// ---------------------------------------------------------------- Regeln: Auslauf

/**
 * Tag auslauf gegen Status, dazu die Befunde der Montagspruefung (auslauf:pruefen schreibt status.json;
 * hier wird sie nur gelesen, nie nachgebaut): gemeldeter Artikel, dessen Produkt noch aktiv ist.
 */
export function regelAuslauf(ctx) {
  const out = [];
  for (const p of ctx.produkte) {
    if (istMusterProdukt(p)) continue;
    const tag = (p.tags ?? []).some((t) => klein(t) === 'auslauf');
    if (tag && p.status === 'DRAFT') out.push(befund(p, 'auslauf-status', 'Tag auslauf, aber Entwurf - Restbestand verkaufen (ACTIVE) oder archivieren'));
  }
  const nachHandle = new Map(ctx.produkte.map((p) => [p.handle, p]));
  for (const b of ctx.auslauf?.befunde ?? []) {
    if (!['fehlt', 'nicht-verfuegbar', 'nichtVerfuegbar'].includes(b.ergebnis)) continue;
    for (const h of b.handles ?? []) {
      const p = nachHandle.get(h);
      if (p && p.status === 'ACTIVE') out.push(befund(p, 'auslauf-status', `Auslauf-Pruefung (${ctx.auslauf.geprueftAm?.slice(0, 10)}): Lieferant ${b.lieferant} ${b.ergebnis} (${b.kennung}) - Produkt noch aktiv`));
    }
  }
  return out;
}

// ---------------------------------------------------------------- Ablauf

/** Reihenfolge = Reihenfolge im Bericht. sicherheit: belegt (aus Daten eindeutig) oder vermutung (Heuristik). */
export const REGELN = Object.freeze([
  { regel: 'bild-nur-eins', gruppe: 'Bilder', sicherheit: 'belegt', fn: regelNurEinBild },
  { regel: 'bild-doppelt', gruppe: 'Bilder', sicherheit: 'vermutung', fn: regelDoppelteBilder },
  { regel: 'bild-unter-1000px', gruppe: 'Bilder', sicherheit: 'belegt', fn: regelKleineBilder },
  { regel: 'farbe-ohne-bild', gruppe: 'Bilder', sicherheit: 'belegt', fn: regelFarbeOhneBild },
  { regel: 'kein-raumbild', gruppe: 'Bilder', sicherheit: 'vermutung', fn: regelKeinRaumbild },
  { regel: 'kante-fehlt', gruppe: 'Bilder', sicherheit: 'vermutung', fn: regelKanteFehlt },
  { regel: 'restrolle-kante-fehlt', gruppe: 'Bilder', sicherheit: 'vermutung', fn: regelRestrolleKante },
  { regel: 'alt-fehlt', gruppe: 'Bilder', sicherheit: 'belegt', fn: regelAltFehlt },
  { regel: 'daten-fehlen', gruppe: 'Daten', sicherheit: 'vermutung', fn: regelDatenFehlen },
  { regel: 'breite-widerspruch', gruppe: 'Daten', sicherheit: 'belegt', fn: regelBreiteWiderspruch },
  { regel: 'art-widerspruch', gruppe: 'Daten', sicherheit: 'vermutung', fn: regelArtWiderspruch },
  { regel: 'farbe-titel', gruppe: 'Daten', sicherheit: 'vermutung', fn: regelFarbeTitel },
  { regel: 'metaobjekt-tippfehler', gruppe: 'Daten', sicherheit: 'vermutung', fn: regelMetaobjektTippfehler, braucht: ['metaobjekte'] },
  { regel: 'kategorie-typ', gruppe: 'Zuordnung', sicherheit: 'vermutung', fn: regelKategorieTyp },
  { regel: 'filterwert-ohne-produkt', gruppe: 'Zuordnung', sicherheit: 'belegt', fn: regelFilterwertOhneProdukt, braucht: ['metaobjekte', 'definitionen'] },
  { regel: 'ohne-filterwerte', gruppe: 'Zuordnung', sicherheit: 'belegt', fn: regelOhneFilterwerte },
  { regel: 'linie-luecke', gruppe: 'Zuordnung', sicherheit: 'vermutung', fn: regelLinieLuecke },
  { regel: 'archiviert-ohne-weiterleitung', gruppe: 'Erreichbarkeit', sicherheit: 'belegt', fn: (c) => regelWeiterleitung(c).filter((b) => b.regel === 'archiviert-ohne-weiterleitung'), braucht: ['weiterleitungen'] },
  { regel: 'weiterleitung-ins-leere', gruppe: 'Erreichbarkeit', sicherheit: 'belegt', fn: (c) => regelWeiterleitung(c).filter((b) => b.regel === 'weiterleitung-ins-leere'), braucht: ['weiterleitungen'] },
  { regel: 'seo-fehlt', gruppe: 'Texte/SEO', sicherheit: 'belegt', fn: regelSeoFehlt },
  { regel: 'seo-doppelt', gruppe: 'Texte/SEO', sicherheit: 'belegt', fn: regelSeoDoppelt },
  { regel: 'text-kurz', gruppe: 'Texte/SEO', sicherheit: 'belegt', fn: regelTextKurz },
  { regel: 'text-gleich', gruppe: 'Texte/SEO', sicherheit: 'belegt', fn: regelTextGleich },
  { regel: 'pflege-verlegung-fehlt', gruppe: 'Texte/SEO', sicherheit: 'vermutung', fn: regelPflegeVerlegung },
  { regel: 'veraltete-angabe', gruppe: 'Texte/SEO', sicherheit: 'belegt', fn: regelVeraltet },
  { regel: 'zubehoer-fehlt', gruppe: 'Zubehoer', sicherheit: 'vermutung', fn: regelZubehoer },
  { regel: 'auslauf-status', gruppe: 'Auslauf', sicherheit: 'belegt', fn: regelAuslauf },
]);

/** Regeln der Importpruefung, die hier nicht doppelt laufen sollen (eigene Regel deckt sie genauer ab). */
const IMPORT_ERSETZT = new Set(['filterfelder', 'entwurf']);

function sichtbarkeit(p) {
  if (!p) return 0;
  return (p.status === 'ACTIVE' ? 2 : 0) + (p.onlineStoreUrl ? 2 : 0) + Math.min(kategorieSammlungen(p).length, 3) * 0.1;
}

/**
 * @param {{produkte:object[], zusatz?:object, gewichte?:Map<string,number>, auslauf?:object}} eingabe
 * @returns {{geprueft:object, regeln:object[]}}
 */
export function pruefeBestand({ produkte, zusatz = null, gewichte = new Map(), auslauf = null }) {
  const kunden = produkte.filter(istKundenprodukt);
  const gewicht = (h) => gewichte.get(h) ?? gewichte.get(String(h).replace(/^muster-/, '')) ?? 0;
  const hinweise = [];
  const ctx = { produkte, kunden, zusatz, auslauf, ueblich: ueblicheDatenfelder(kunden), gewicht, hinweise };
  const nachHandle = new Map(produkte.map((p) => [p.handle, p]));
  const sortiere = (liste) => liste.map((b) => ({ ...b, gewicht: gewicht(b.handle) }))
    .sort((a, b) => b.gewicht - a.gewicht || sichtbarkeit(nachHandle.get(b.handle)) - sichtbarkeit(nachHandle.get(a.handle)) || String(a.handle).localeCompare(String(b.handle)));

  const regeln = [];
  for (const r of REGELN) {
    // Braucht die Regel Teile aus zusatz.json, reicht einer davon; fehlen alle, meldet sie "nicht geprueft".
    if (r.braucht && !r.braucht.some((t) => Array.isArray(zusatz?.[t]))) {
      const grund = !zusatz ? 'zusatz.json fehlt' : r.braucht.map((t) => `${t}: ${zusatz.fehlt?.[t] ?? 'fehlt'}`).join('; ');
      regeln.push({ regel: r.regel, gruppe: r.gruppe, sicherheit: r.sicherheit, anzahl: null, nichtGeprueft: grund, faelle: [] });
      continue;
    }
    const faelle = sortiere(r.fn(ctx));
    regeln.push({ regel: r.regel, gruppe: r.gruppe, sicherheit: r.sicherheit, anzahl: faelle.length, produkte: new Set(faelle.map((f) => f.handle)).size, faelle });
  }
  // Regeln der Importpruefung auf dem ganzen Bestand (seit Anfang): nicht nachgebaut, nur aufgerufen.
  const imp = pruefeImporte({ produkte, seit: '0000-00-00' });
  const jeRegel = new Map();
  for (const b of imp.befunde) {
    if (IMPORT_ERSETZT.has(b.regel)) continue;
    const k = `import:${b.regel}`;
    if (!jeRegel.has(k)) jeRegel.set(k, []);
    const p = nachHandle.get(b.handle);
    jeRegel.get(k).push({ regel: k, handle: b.handle, titel: b.titel, produktart: b.produktart, status: p?.status ?? null, text: b.text, stufe: b.stufe });
  }
  for (const [k, liste] of [...jeRegel].sort()) {
    const faelle = sortiere(liste);
    regeln.push({ regel: k, gruppe: 'Importpruefung', sicherheit: 'belegt', anzahl: faelle.length, produkte: new Set(faelle.map((f) => f.handle)).size, faelle });
  }
  return {
    geprueft: { produkte: produkte.length, kundenprodukte: kunden.length, archiviert: produkte.filter((p) => p.status === 'ARCHIVED').length, entwurf: produkte.filter((p) => p.status === 'DRAFT').length, mitGewicht: gewichte.size, zusatz: Boolean(zusatz), auslaufStand: auslauf?.geprueftAm ?? null },
    hinweise,
    regeln,
  };
}

/** Lesbare Zusammenfassung: je Regel Anzahl und die wichtigsten Faelle. */
export function zusammenfassung({ geprueft, regeln, hinweise = [] }, { top = 10 } = {}) {
  const z = [`Bestandspruefung: ${geprueft.produkte} Produkte, davon ${geprueft.kundenprodukte} Kundenprodukte (aktiv, ohne Muster/Hilfs-/Testprodukte), ${geprueft.archiviert} archiviert, ${geprueft.entwurf} Entwurf.${geprueft.mitGewicht ? ` Gewichtet nach ${geprueft.mitGewicht} Handles.` : ' Ohne Umsatzgewicht (Reihenfolge nach Sichtbarkeit).'}`];
  let gruppe = null;
  for (const r of regeln) {
    if (r.gruppe !== gruppe) { gruppe = r.gruppe; z.push('', `== ${gruppe}`); }
    if (r.anzahl == null) { z.push(`${r.regel}: nicht geprueft (${r.nichtGeprueft})`); continue; }
    z.push(`${r.regel} [${r.sicherheit}]: ${r.anzahl} Faelle in ${r.produkte} Produkten`);
    for (const f of r.faelle.slice(0, top)) z.push(`  ${f.handle}${f.gewicht ? ` (${Math.round(f.gewicht)})` : ''}  ${f.text}`);
  }
  if (hinweise.length) z.push('', '== Hinweise zur Pruefung', ...hinweise);
  return z.join('\n');
}

/** Eine Zeile je Produkt mit allen Luecken, nach Gewicht (Nachfrage). Ohne Gewicht keine Zeile: Die Liste soll kurz bleiben. */
export function arbeitsliste({ regeln }) {
  const m = new Map();
  for (const r of regeln) {
    for (const f of r.faelle) {
      if (!(f.gewicht > 0)) continue;
      if (!m.has(f.handle)) m.set(f.handle, { handle: f.handle, titel: f.titel, produktart: f.produktart, gewicht: f.gewicht, regeln: [], texte: [] });
      const z = m.get(f.handle);
      if (!z.regeln.includes(r.regel)) z.regeln.push(r.regel);
      z.texte.push(f.text);
    }
  }
  return [...m.values()].sort((a, b) => b.gewicht - a.gewicht || a.handle.localeCompare(b.handle));
}

/** CSV mit Semikolon; ein fuehrendes = + - @ wird entschaerft, damit die Tabelle es nicht als Formel ausfuehrt. */
export function arbeitslisteCsv(zeilen) {
  const feld = (v) => {
    const s = typeof v === 'number' ? String(v) : String(v ?? '').replace(/^(?=[=+\-@])/, "'");
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [['rang', 'gewicht', 'handle', 'titel', 'produktart', 'luecken', 'befunde'],
    ...zeilen.map((z, i) => [i + 1, z.gewicht, z.handle, z.titel, z.produktart, z.regeln.join(', '), z.texte.join(' | ')])]
    .map((z) => z.map(feld).join(';')).join('\n') + '\n';
}
