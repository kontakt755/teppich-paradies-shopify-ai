/**
 * Raumpreis-Beitraege bauen: Produkt und Farbe zum Raumbild finden, rechnen, Entwurf anlegen.
 *
 * Das Raumbild muss die berechnete Farbe zeigen - sonst steht unter einem sandfarbenen Zimmer der
 * Preis der cremefarbenen Variante. Die Farbe kommt deshalb vom Bild: Shopify-Zuordnung zur Variante
 * oder die Farbnummer bzw. der Farbname im Dateinamen. Passt nichts, wird kein Beitrag gebaut.
 */

import { produktLive } from './live-pruefung.mjs';
import { boedenAusProdukt, farbeVon, guenstigsterRaumpreis, ladeLexwarePreise, ladeServicePreise, raumpreisBild, RaumpreisFehler, raumpreisText, raumText, rollenbreite } from './raumpreis.mjs';
import { normalisiere } from './shop-quelle.mjs';
import { INHALT_STATUS } from './status.mjs';
import { erstelleEntwurf, farbName, kurzTitel } from './werkstatt.mjs';

const TYPEN_MIT_RAUMPREIS = ['Teppichboden', 'Vinyl von der Rolle'];
const wort = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/ß/g, 'ss').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Umlaute stehen in Dateinamen mal als "ue", mal als "u" - beide Schreibweisen gelten. */
const schreibweisen = s => [...new Set([wort(s), wort(String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'))])].filter(Boolean);

/**
 * Raumbilder eines Feed-Produkts samt den Varianten, deren Farbe sie zeigen.
 * @returns [{src, farbe, varianten: [Feed-Varianten]}]
 */
export function raumbilderMitFarbe(feed) {
  const p = normalisiere(feed);
  const farben = [...new Set((feed.variants ?? []).map(v => farbeVon(feed, v)))];
  const aus = [];
  for (const b of p.bilder.filter(x => x.rolle === 'raum' && x.tauglich)) {
    const datei = `-${wort(b.src.split('?')[0].split('/').pop().replace(/\.\w+$/, ''))}-`;
    let treffer = b.farbe ? [b.farbe] : farben.length === 1 ? farben : farben.filter(f => f && schreibweisen(farbName(f)).some(n => datei.includes(`-${n}-`)));
    // "Sand" steckt auch in "Sand Hell": der laengste passende Name gewinnt - ohne Farbnummer verglichen.
    const laenge = Math.max(...treffer.map(f => farbName(f).length));
    treffer = treffer.filter(f => farbName(f).length === laenge);
    // "Sand (1)" und "Sand (123)": nur die Farbnummer direkt am Farbnamen entscheidet (nicht "raumbild-1"), sonst kein Beitrag.
    if (treffer.length > 1) treffer = treffer.filter(f => {
      const nr = /\((\d+)\)\s*$/.exec(f)?.[1];
      return nr && schreibweisen(farbName(f)).some(n => datei.includes(`-${n}-${nr}-`) || datei.includes(`-${nr}-${n}-`));
    });
    if (treffer.length === 1) aus.push({ src: b.src, farbe: treffer[0], varianten: feed.variants.filter(v => farbeVon(feed, v) === treffer[0] && v.available) });
  }
  return aus;
}

/** Alle Rollenbreiten der gezeigten Farbe, in der Form fuer raumpreis.guenstigsterRaumpreis (Feed: Preise in Euro). */
const boedenAusFeed = (varianten, typ) => varianten.map(v => ({ id: String(v.id), typ, preisM2: Number(v.price), rollenbreiteM: rollenbreite(v), reduziert: Number(v.compare_at_price) > Number(v.price) }));

const quellenVon = ({ dir, jetzt, quellen }) => quellen ?? { lexware: ladeLexwarePreise({ dir, jetzt }), service: ladeServicePreise() };

/** Welche Boeden taugen fuer diesen Raum? Ohne Aktion und Auslauf, mit farbgenauem Raumbild, guenstigste zuerst. */
export function raumpreisKandidaten({ feed, raum, dir, jetzt = new Date(), quellen = null }) {
  const q = quellenVon({ dir, jetzt, quellen }); const aus = [];
  for (const f of feed) {
    if (!TYPEN_MIT_RAUMPREIS.includes(f.product_type) || normalisiere(f).auslauf) continue;
    for (const b of raumbilderMitFarbe(f)) {
      try {
        const { ergebnis, boden } = guenstigsterRaumpreis({ boeden: boedenAusFeed(b.varianten, f.product_type), raum, ...q, jetzt });
        aus.push({ handle: f.handle, titel: kurzTitel(f.title), typ: f.product_type, farbe: b.farbe, bild: b.src, preis: ergebnis.preis, preisM2: boden.preisM2, aufgefuelltM: ergebnis.aufgefuelltM });
        break;
      } catch (e) { if (!(e instanceof RaumpreisFehler)) throw e; }
    }
  }
  return aus.sort((a, b) => a.preis - b.preis || b.preisM2 - a.preisM2);
}

/**
 * Legt den Raumpreis-Entwurf an. Er wartet immer auf einen Menschen (freigabe.mjs) und wird direkt vor
 * dem Posten neu gerechnet (live-pruefung.mjs).
 */
export async function erstelleRaumpreis(db, { feed, raum, farbe = null, formate = ['story'], von = 'redaktion' }, { rendere, szene = null, dir, env, jetzt = new Date(), quellen = null, holen = globalThis.fetch } = {}) {
  const q = quellenVon({ dir, jetzt, quellen });
  const bilder = raumbilderMitFarbe(feed).filter(b => !farbe || schreibweisen(farbName(b.farbe)).includes(wort(farbe)) || b.farbe === farbe);
  if (!bilder.length) throw new RaumpreisFehler(`Kein Raumbild, das ${farbe ? `„${farbe}“` : 'eine bestellbare Farbe eindeutig'} zeigt`);
  // Der Produktfeed ist zwischengespeichert - gerechnet wird mit dem Preis der Produktseite von jetzt.
  const live = await produktLive(feed.handle, { holen });
  if (live.zustand !== 'aktiv') throw new RaumpreisFehler('Das Produkt ist nicht mehr im Shop');
  if ((live.produkt.tags ?? []).some(t => String(t).toLowerCase() === 'auslauf')) throw new RaumpreisFehler('Auslaufware wird nicht beworben');
  // Wie bei den Kandidaten: die erste Farbe mit Raumbild, fuer die sich ein Raumpreis rechnen laesst.
  let gewaehlt = null; let grund = null;
  for (const b of bilder) {
    try { gewaehlt = { bild: b, ...guenstigsterRaumpreis({ raum, boeden: boedenAusProdukt(live.produkt, b.farbe), ...q, jetzt }) }; break; } catch (e) {
      if (!(e instanceof RaumpreisFehler)) throw e;
      grund ??= e;
    }
  }
  if (!gewaehlt) throw grund;
  const { bild, boden, ergebnis } = gewaehlt;

  const p = normalisiere(feed);
  const titel = [kurzTitel(feed.title), farbName(bild.farbe)].filter(Boolean).join(', ');
  const { id } = db.inhaltAnlegen({
    quelle: 'shopify', typ: 'raumpreis', titel: `Raumpreis: ${titel}, ${raumText(raum)}`, einwilligung: true, eingereicht_von: von, punkte: 60,
    produkt_handle: feed.handle, produkt_titel: feed.title, bodenart: feed.product_type,
    schluessel: `raumpreis:${feed.handle}:${boden.id}:${raum.breiteM}x${raum.laengeM}:${jetzt.toISOString().slice(0, 10)}`,
    daten: { url: p.url, gruppe: feed.product_type, familie: p.familie, familienName: p.familienName, produkte: [feed.handle], raum, farbe: bild.farbe, preisM2: boden.preisM2, ergebnis },
  });
  if (db.inhalt(id).status === INHALT_STATUS.NEU) db.inhaltAendern(id, { status: INHALT_STATUS.IN_PRUEFUNG });
  const beitraege = [];
  for (const format of formate) {
    beitraege.push(await erstelleEntwurf(db, {
      inhaltId: id, format, von, text: raumpreisText({ raum, ergebnis, titel, preisM2: boden.preisM2 }),
      folien: [{ vorlage: 'raumpreis', daten: raumpreisBild({ raum, ergebnis, bild: { quelle: bild.src }, titel, typ: null, preisM2: boden.preisM2, jetzt }) }],
    }, { rendere, szene, dir, env }));
  }
  return { inhaltId: id, ergebnis, beitraege };
}
