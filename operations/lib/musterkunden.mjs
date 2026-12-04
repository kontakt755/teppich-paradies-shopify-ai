/**
 * Woechentliche Liste der Musterkunden zum persoenlichen Nachfassen (w-417, vorher die App-Aufgabe
 * "musterkunden-liste-montag"). Reine Regeln ohne Netz und Dateien. Das Ergebnis enthaelt
 * Personendaten und gehoert nur in den Privatordner - Telefonnummern werden gar nicht erst gelesen.
 */
import { istTestbestellung } from './testbestellung.mjs';

export const FENSTER_TAGE = 60;
export const LISTE_TAGE = 21;
const ZEITZONE = 'Europe/Berlin';

const tagFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZEITZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Kalendertag in Berlin als JJJJ-MM-TT. */
export const tag = zeit => tagFormat.format(new Date(zeit));
export const tageZwischen = (von, bis) => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);
export const tagMinus = (t, n) => new Date(Date.parse(`${t}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const kurz = t => `${t.slice(8, 10)}.${t.slice(5, 7)}.`;
const lang = t => `${kurz(t)}${t.slice(0, 4)}`;
const euro = n => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const zelle = s => String(s ?? '').replace(/[|\r\n]+/g, ' ').trim();
const nr = name => Number(String(name).replace(/\D/g, '')) || 0;

const istMusterposition = li => li?.product?.productType === 'Musterservice' || /^muster/i.test(String(li?.title || '').trim());
const betrag = o => Number(o?.totalPriceSet?.shopMoney?.amount || 0);

export function istMusterbestellung(o) {
  const positionen = o?.lineItems?.nodes || [];
  if (betrag(o) === 0) return true;
  return positionen.length > 0 && !o.lineItems.pageInfo?.hasNextPage && positionen.every(istMusterposition);
}

export const kurzTitel = titel => String(titel || '')
  .replace(/^muster\s*[:–-]?\s*/i, '')
  .replace(/(kettel)?teppich\s+nach\s+ma(ß|ss)/i, (_, kettel) => (kettel ? 'Kettel-TnM' : 'TnM'))
  .replace(/teppichboden/i, 'TB')
  .replace(/\s{2,}/g, ' ').trim();

function person(o) {
  const c = o.customer || {};
  const mail = String(o.email || c.email || '').trim();
  const name = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
  const voll = name.toLowerCase().replace(/\s+/g, ' ');
  return { schluessel: c.id || (mail && mail.toLowerCase()) || o.name, mail, name, vollerName: voll.includes(' ') ? voll : null };
}

/**
 * Fasst Bestellungen derselben Person zusammen: gleiche Kunden-ID, gleiche E-Mail oder gleicher voller
 * Name. Was nur ueber den Namen zusammenkommt, wird in `nurName` ausgewiesen (Namensvetter moeglich).
 * Setzt `wer` an jedem Eintrag.
 */
function personenZuordnen(eintraege) {
  const eltern = eintraege.map((_, i) => i);
  const wurzel = i => { while (eltern[i] !== i) i = eltern[i] = eltern[eltern[i]]; return i; };
  const verbinde = schluessel => {
    const erste = new Map(), betroffen = [];
    eintraege.forEach((e, i) => {
      for (const s of schluessel(e)) {
        if (!erste.has(s)) { erste.set(s, i); continue; }
        const a = wurzel(erste.get(s)), b = wurzel(i);
        if (a !== b) { eltern[b] = a; betroffen.push(erste.get(s), i); }
      }
    });
    return betroffen;
  };
  verbinde(e => [e.schluessel, e.mail && `mail:${e.mail.toLowerCase()}`].filter(Boolean));
  const ueberName = verbinde(e => (e.vollerName ? [e.vollerName] : []));
  eintraege.forEach((e, i) => { e.wer = wurzel(i); });
  return [...new Set(ueberName.map(i => eintraege[i].o.name))].sort((a, b) => nr(a) - nr(b));
}

export function statusVon({ kauf, versandAm, heute }) {
  if (kauf) return { art: 'gekauft', text: `hat gekauft (${kauf.name}, ${euro(kauf.betrag)})`, tage: versandAm ? tageZwischen(versandAm, heute) : null };
  if (!versandAm) return { art: 'offen', text: 'noch nicht versendet', tage: null };
  const tage = tageZwischen(versandAm, heute);
  if (tage < 4) return { art: 'frueh', text: 'zu früh', tage };
  if (tage <= 13) return { art: 'mail1', text: 'Mail 1 fällig', tage };
  if (tage <= 21) return { art: 'erinnerung', text: 'Erinnerung möglich', tage };
  return { art: 'spaet', text: 'Fenster vorbei', tage };
}

/**
 * @param {object} p
 * @param {object[]} p.orders  Bestellungen der letzten 60 Tage (Admin-API-Form).
 * @param {Date} [p.jetzt]
 */
export function einordnen({ orders, jetzt = new Date() }) {
  const heute = tag(jetzt);
  const ab = tagMinus(heute, FENSTER_TAGE);
  const listeAb = tagMinus(heute, LISTE_TAGE);
  const gueltig = orders
    .filter(o => !o.cancelledAt && !istTestbestellung(o) && tag(o.createdAt) >= ab)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map(o => ({ o, ...person(o), muster: istMusterbestellung(o) }));
  const nurName = personenZuordnen(gueltig);
  const muster = gueltig.filter(e => e.muster);
  const ware = gueltig.filter(e => !e.muster && betrag(e.o) > 0);

  const kaeufe = new Map();
  const zeilen = muster.map(m => {
    const danach = ware.filter(w => w.wer === m.wer && w.o.createdAt > m.o.createdAt);
    for (const w of danach) {
      const k = kaeufe.get(w.o.name) || { name: w.o.name, betrag: betrag(w.o), muster: [], personen: new Set() };
      k.muster.push(m.o.name); k.personen.add(m.wer); kaeufe.set(w.o.name, k);
    }
    const versand = (m.o.fulfillments || []).filter(f => f.status !== 'CANCELLED').map(f => f.createdAt).sort()[0] || null;
    const kauf = danach[0] ? { name: danach[0].o.name, betrag: betrag(danach[0].o) } : null;
    const weitere = muster.filter(x => x !== m && x.wer === m.wer).map(x => x.o.name);
    return {
      bestellnr: m.o.name, datum: tag(m.o.createdAt), name: m.name, mail: m.mail, weitere,
      produkte: [...new Set((m.o.lineItems?.nodes || []).filter(istMusterposition).map(li => kurzTitel(li.title)))].join(', ')
        || (m.o.lineItems?.nodes || []).map(li => kurzTitel(li.title)).join(', '),
      status: statusVon({ kauf, versandAm: versand ? tag(versand) : null, heute }),
    };
  }).sort((a, b) => nr(a.bestellnr) - nr(b.bestellnr));

  const personen = new Set(muster.map(m => m.wer));
  const kaeufer = new Set([...kaeufe.values()].flatMap(k => [...k.personen]));
  const liste = [...kaeufe.values()].sort((a, b) => nr(a.name) - nr(b.name));
  return {
    heute, ab, listeAb, bestellungen: gueltig.length,
    zeilen: zeilen.filter(z => z.datum >= listeAb),
    nachzuegler: zeilen.filter(z => z.datum < listeAb && ['mail1', 'erinnerung'].includes(z.status.art)),
    kennzahl: {
      musterbestellungen: muster.length, personen: personen.size, kaeufer: kaeufer.size,
      prozent: personen.size ? Math.round((kaeufer.size / personen.size) * 1000) / 10 : 0,
      umsatz: liste.reduce((s, k) => s + k.betrag, 0), kaeufe: liste,
    },
    nurName,
  };
}

export function zaehlen(modell) {
  const je = art => modell.zeilen.filter(z => z.status.art === art).length;
  return { mail1: je('mail1'), erinnerung: je('erinnerung'), gekauft: je('gekauft'), nachzuegler: modell.nachzuegler.length };
}

/** Bestellnummern, die in der vorigen Liste schon als "Mail 1 faellig" standen. */
export const faelligIn = text => new Set(String(text || '').split('\n').filter(z => z.includes('| Mail 1 fällig')).map(z => z.match(/^\|\s*(#\d+)/)?.[1]).filter(Boolean));

export function alsMarkdown(modell, { vorige = null } = {}) {
  const schon = vorige ? faelligIn(vorige.text) : new Set();
  const tabelle = zeilen => ['| Bestellnr | Datum | Name | E-Mail | Muster | Tage seit Versand | Status |', '|---|---|---|---|---|---|---|',
    ...zeilen.map(z => {
      const hinweise = [z.status.art === 'mail1' && schon.has(z.bestellnr) ? `stand schon am ${kurz(vorige.tag)} als fällig` : null,
        z.weitere.length ? `weitere Muster ${z.weitere.join(', ')}` : null].filter(Boolean);
      const status = `${z.status.text}${hinweise.length ? ` (${hinweise.join('; ')})` : ''}`;
      return `| ${[z.bestellnr, kurz(z.datum), z.name, z.mail, z.produkte, z.status.tage ?? '–', status].map(zelle).join(' | ')} |`;
    })].join('\n');
  const abschnitt = (titel, zeilen, zusatz) => `## ${titel} – ${zeilen.length} Bestellungen, ${new Set(zeilen.map(z => z.mail || z.name || z.bestellnr)).size} Personen\n\n${zusatz ? `${zusatz}\n\n` : ''}${zeilen.length ? tabelle(zeilen) : '_keine_'}\n`;
  const je = art => modell.zeilen.filter(z => z.status.art === art);
  const k = modell.kennzahl;
  return [
    `# Musterkunden zum Nachfassen – Stand ${lang(modell.heute)}\n`,
    '> **Persönliche Daten – nur lokal, nicht ins Repository, nicht teilen.**',
    '> Mail-Vorlagen: [muster-nachfassen-texte.md](../muster-nachfassen-texte.md) · Telefonnummern bewusst nicht aufgenommen (Anrufe nur bei gewünschtem Rückruf).\n',
    `Quelle: Shopify Admin API (nur gelesen), ${modell.bestellungen} Bestellungen ab ${lang(modell.ab)}, ohne stornierte und Test-Bestellungen.`,
    `Liste: Musterbestellungen ab ${lang(modell.listeAb)} (${LISTE_TAGE} Tage). Tage seit Versand = ${kurz(modell.heute)} minus erster Versand.\n`,
    abschnitt('Erinnerung möglich (14–21 Tage, kein Kauf)', je('erinnerung')),
    abschnitt('Mail 1 fällig (4–13 Tage, kein Kauf)', je('mail1')),
    abschnitt('Hat gekauft', je('gekauft')),
    abschnitt('Zu früh (unter 4 Tage seit Versand)', je('frueh')),
    abschnitt('Noch nicht versendet', je('offen')),
    abschnitt(`Zusätzlich: Bestellung älter als ${LISTE_TAGE} Tage, Versand aber erst vor 4–21 Tagen`, modell.nachzuegler,
      'Nicht in den Zahlen oben. Ohne diesen Abschnitt fiele das Nachfassen bei spätem Versand weg.'),
    'TB = Teppichboden, TnM = Teppich nach Maß.\n',
    `## Kennzahl (Musterbestellungen ${kurz(modell.ab)}–${lang(modell.heute)})\n`,
    `- **${k.musterbestellungen} Musterbestellungen** von **${k.personen} Personen**.`,
    `- **${k.kaeufer} davon haben danach Ware gekauft = ${k.prozent.toLocaleString('de-DE', { minimumFractionDigits: 1 })} %**, Umsatz dieser Käufe **${euro(k.umsatz)}**:`,
    ...k.kaeufe.map(x => `  - ${x.name} (${euro(x.betrag)}) nach Muster ${x.muster.join(', ')}`),
    vorige ? `- Vorige Liste: [${vorige.datei}](${vorige.datei})` : null,
    '',
    `Hinweise: Zuordnung über Shopify-Kunden-ID, sonst E-Mail${modell.nurName.length ? `; zusätzlich über gleichen vollen Namen: ${modell.nurName.join(', ')}` : ''}. Käufe im Laden oder unter fremder E-Mail sind nicht erfasst. Muster vor dem ${kurz(modell.ab)} fallen aus dem ${FENSTER_TAGE}-Tage-Fenster.`,
    '',
  ].filter(z => z !== null).join('\n');
}
