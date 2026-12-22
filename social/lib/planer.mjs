/**
 * Content-Planer: wann erscheint was?
 *
 * Ziel sind drei gute Beitraege und fuenf Storys je Woche in wechselnder
 * Mischung - nicht ein voller Kalender. Der Planer vergibt Termine schon fuer Entwuerfe
 * (die Freigabe zeigt "geplant fuer ..."), haelt aber nichts fest: erst die
 * Freigabe macht aus dem Vorschlag einen Termin.
 *
 * Reine Funktion, ohne Datenbank und ohne Uhr - beides kommt als Argument.
 */

import { BILD_RUHE_TAGE, gleichesBild, SZENEN_RUHE_TAGE } from './doppelungen.mjs';
import { RASTER } from './konfig.mjs';
import { TYPEN } from './status.mjs';

const STUNDE = 60 * 60 * 1000;
const TAG = 24 * STUNDE;

/**
 * Bildruhe: dasselbe Quellbild aus einem anderen Inhalt hoechstens einmal in 14 Tagen (Eichwald 29. und
 * 31.10., Zafira 28.10. und 05.11. mit demselben Raumbild). Story und Karussell desselben Inhalts duerfen
 * dasselbe Bild zeigen - das ist gewollt. Dieselbe Szene mit anderem Boden (szene:…) ruht 28 Tage.
 * @param termine [{zeit: Date, inhalt, bilder: string[]}]
 */
function bildFrei(b, zeit, termine) {
  if (!b.bilder?.length) return true;
  return !termine.some(t => {
    if (t.inhalt === b.inhalt || !t.bilder?.length) return false;
    const abstand = Math.abs(t.zeit.getTime() - zeit.getTime());
    return t.bilder.some(k => b.bilder.some(l => gleichesBild(k, l)
      && abstand < (k.startsWith('szene:') ? SZENEN_RUHE_TAGE : BILD_RUHE_TAGE) * TAG));
  });
}

/** Kalenderwoche als Schluessel "2026-W40" (ISO 8601). */
export function woche(datum) {
  const d = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
  const tag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - tag);
  const jahresanfang = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - jahresanfang) / TAG + 1) / 7)).padStart(2, '0')}`;
}

/** Montag 00:00 Ortszeit der Woche, in der `datum` liegt. */
function wochenMontag(datum) {
  return new Date(datum.getFullYear(), datum.getMonth(), datum.getDate() - ((datum.getDay() + 6) % 7));
}

/**
 * Was der Status ueber geplante Termine sagt - vollstaendig, nicht nur ein Ausschnitt.
 *
 * Eine abgeschnittene Liste (frueher LIMIT 20) sah aus wie ein leerer Kalender:
 * ein Redaktionslauf hielt Woche 2 fuer frei und baute neun ueberfluessige
 * Entwuerfe. Deshalb: alle Termine der naechsten `tage` Tage einzeln, den Rest
 * als Anzahl, und fuer den ganzen Plan die Zahl je Kalenderwoche.
 *
 * @param geplant {geplantAm, format, ...} - alle geplanten Beitraege, beliebig sortiert
 * @returns {naechste, weitere, weitereBis, gesamt, wochen: [{woche, kw, von, bis, beitraege, storys}]}
 */
export function planAnsicht(geplant = [], { jetzt = new Date(), tage = 14 } = {}) {
  const sortiert = geplant.filter(g => g.geplantAm).sort((a, b) => new Date(a.geplantAm) - new Date(b.geplantAm));
  const grenze = jetzt.getTime() + tage * TAG;
  const naechste = sortiert.filter(g => new Date(g.geplantAm).getTime() < grenze);
  const rest = sortiert.slice(naechste.length);
  const wochen = new Map();
  for (const g of sortiert) {
    const zeit = new Date(g.geplantAm);
    const w = woche(zeit);
    if (!wochen.has(w)) {
      const von = wochenMontag(zeit);
      wochen.set(w, { woche: w, kw: Number(w.slice(-2)), von, bis: new Date(von.getFullYear(), von.getMonth(), von.getDate() + 6), beitraege: 0, storys: 0 });
    }
    wochen.get(w)[g.format === 'story' ? 'storys' : 'beitraege'] += 1;
  }
  return {
    naechste,
    weitere: rest.length,
    weitereBis: rest.length ? rest[rest.length - 1].geplantAm : null,
    gesamt: sortiert.length,
    wochen: [...wochen.values()],
  };
}

function tagSchluessel(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Alle Termine des Rasters in den naechsten `tage` Tagen, fruehestens `vorlaufStunden` ab jetzt. */
export function termine(raster, jetzt, { tage = 28, vorlaufStunden = 3 } = {}) {
  const aus = [];
  const ab = jetzt.getTime() + vorlaufStunden * STUNDE;
  for (let i = 0; i <= tage; i += 1) {
    const d = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + i);
    for (const r of raster) {
      if (r.tag !== d.getDay()) continue;
      const [h, m] = r.zeit.split(':').map(Number);
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
      if (t.getTime() >= ab) aus.push({ zeit: t, fest: r.fest !== false });
    }
  }
  return aus.sort((a, b) => a.zeit - b.zeit);
}

const gruppeVon = (typ) => TYPEN[typ]?.gruppe ?? 'sonst';

/** Zaehlt Themen mit Wochengrenze (RASTER.jeWoche) - Beitrag und Story zum selben Inhalt gelten als eines. */
function wochenGrenzen(raster, belegt) {
  const gezaehlt = new Map();
  const thema = b => (b.vorlage === 'frage' ? 'frage' : b.typ);
  const inhalte = (b, zeit) => {
    const k = `${thema(b)}|${woche(zeit)}`;
    if (!gezaehlt.has(k)) gezaehlt.set(k, new Set());
    return gezaehlt.get(k);
  };
  const nummer = b => b.inhalt ?? b.id ?? b;
  const merke = (b, zeit) => inhalte(b, zeit).add(nummer(b));
  for (const b of belegt) if (b.geplantAm) merke(b, new Date(b.geplantAm));
  return {
    merke,
    frei: (b, zeit) => {
      const grenze = raster.jeWoche?.[thema(b)];
      return grenze === undefined || inhalte(b, zeit).has(nummer(b)) || inhalte(b, zeit).size < grenze;
    },
  };
}

/** Wie dringend ist ein Beitrag? Frisches von der Baustelle zuerst, Befristetes vor Zeitlosem. */
export function dringlichkeit(b, jetzt, lernstand = null) {
  let p = Number(b.punkte) || 0;
  const alter = (jetzt.getTime() - new Date(b.erstellt).getTime()) / TAG;
  if (b.quelle === 'baustelle') p += alter <= 7 ? 40 : 25;
  if (b.typ === 'angebot' || b.typ === 'raumpreis') p += 20;
  // Fremde sehen uns fast nur ueber Reels (22.12.2026: 204 fremde Konten gegen 1 bei Storys).
  if (b.format === 'reel') p += 20;
  if (b.typ === 'produkt_neu') p += 15;
  if (b.typ === 'vorher_nachher') p += 10;
  // Was nachweislich Anfragen und Shopbesuche bringt, rueckt nach vorn - aber
  // gedeckelt, damit die Mischung erhalten bleibt und nicht ein Typ alles belegt.
  const faktor = lernstand?.typ?.[b.typ]?.faktor;
  if (typeof faktor === 'number') p *= Math.min(1.25, Math.max(0.8, faktor));
  return p;
}

/**
 * @param offen   Beitraege ohne gueltigen Termin: {id, typ, quelle, format, punkte, erstellt, inhalt?, bilder?}
 * @param belegt  bereits feststehende Termine: {geplantAm, typ, format, inhalt?, bilder?}
 * @returns Map id -> Date
 */
export function plane({ offen = [], belegt = [], jetzt = new Date(), raster = RASTER, lernstand = null } = {}) {
  const plan = new Map();
  const istStory = b => b.format === 'story';
  const grenzen = wochenGrenzen(raster, belegt);
  // Alle Termine mit ihren Quellbildern - Feed und Storys zusammen, auch was dieser Lauf neu vergibt.
  const bildTermine = belegt.filter(b => b.geplantAm).map(b => ({ zeit: new Date(b.geplantAm), inhalt: b.inhalt, bilder: b.bilder ?? [] }));

  // --- Beitraege (Feed, Karussell, Reel) --------------------------------
  const beitraege = offen.filter(b => !istStory(b)).map(b => ({ ...b, prio: dringlichkeit(b, jetzt, lernstand) })).sort((a, b) => b.prio - a.prio || a.id - b.id);
  const kalender = belegt.filter(b => !istStory(b) && b.geplantAm).map(b => ({ zeit: new Date(b.geplantAm), typ: b.typ }));
  const tagBelegt = new Set(kalender.map(k => tagSchluessel(k.zeit)));
  const jeWoche = {};
  for (const k of kalender) jeWoche[woche(k.zeit)] = (jeWoche[woche(k.zeit)] ?? 0) + 1;
  const slots = termine(raster.beitrag, jetzt);
  const festeSlots = slots.filter(s => s.fest).length;

  for (const slot of slots) {
    if (!beitraege.length) break;
    const tag = tagSchluessel(slot.zeit); const w = woche(slot.zeit);
    if (tagBelegt.has(tag)) continue;
    if ((jeWoche[w] ?? 0) >= raster.maxBeitraegeJeWoche) continue;
    // Zusatztage nur oeffnen, wenn der Vorrat die festen Tage uebersteigt.
    if (!slot.fest && beitraege.length <= festeSlots / 2) continue;

    // Nachbarn: was erscheint direkt davor und danach?
    const davor = [...kalender].filter(k => k.zeit < slot.zeit).sort((a, b) => b.zeit - a.zeit)[0];
    const danach = [...kalender].filter(k => k.zeit > slot.zeit).sort((a, b) => a.zeit - b.zeit)[0];
    const nachbarn = new Set([davor, danach].filter(Boolean).map(k => gruppeVon(k.typ)));

    const erlaubt = b => grenzen.frei(b, slot.zeit) && bildFrei(b, slot.zeit, bildTermine);
    const kandidaten = beitraege.filter(erlaubt);
    if (!kandidaten.length) continue;
    // Nicht zweimal hintereinander dasselbe Thema - ausser es gibt nichts anderes.
    const wahl = kandidaten.find(b => !nachbarn.has(gruppeVon(b.typ))) ?? kandidaten[0];

    plan.set(wahl.id, slot.zeit);
    beitraege.splice(beitraege.indexOf(wahl), 1);
    kalender.push({ zeit: slot.zeit, typ: wahl.typ });
    bildTermine.push({ zeit: slot.zeit, inhalt: wahl.inhalt, bilder: wahl.bilder ?? [] });
    tagBelegt.add(tag);
    jeWoche[w] = (jeWoche[w] ?? 0) + 1;
    grenzen.merke(wahl, slot.zeit);
  }

  // --- Storys: haeufiger, eine je Termin ---------------------------------
  const storys = offen.filter(istStory).map(b => ({ ...b, prio: dringlichkeit(b, jetzt, lernstand) })).sort((a, b) => b.prio - a.prio || a.id - b.id);
  const storyKalender = belegt.filter(b => istStory(b) && b.geplantAm).map(b => ({ zeit: new Date(b.geplantAm), typ: b.typ }));
  const storyBelegt = new Set(storyKalender.map(k => k.zeit.getTime()));
  // Das Wochenziel ist die Zahl der Termine im Raster. Was noch zu alten Zeiten geplant ist, zaehlt mit.
  const storysJeWoche = new Map();
  for (const k of storyKalender) storysJeWoche.set(woche(k.zeit), (storysJeWoche.get(woche(k.zeit)) ?? 0) + 1);
  for (const slot of termine(raster.story, jetzt, { tage: 14, vorlaufStunden: 1 })) {
    if (!storys.length) break;
    const w = woche(slot.zeit);
    if (storyBelegt.has(slot.zeit.getTime()) || (storysJeWoche.get(w) ?? 0) >= raster.story.length) continue;
    const frei = storys.filter(s => grenzen.frei(s, slot.zeit) && bildFrei(s, slot.zeit, bildTermine));
    // Auch Storys wechseln das Thema: nicht zweimal hintereinander Produkt, solange es anderes gibt.
    const davor = storyKalender.filter(k => k.zeit < slot.zeit).sort((a, b) => b.zeit - a.zeit)[0];
    const danach = storyKalender.filter(k => k.zeit > slot.zeit).sort((a, b) => a.zeit - b.zeit)[0];
    const nachbarn = new Set([davor, danach].filter(Boolean).map(k => gruppeVon(k.typ)));
    const wahl = frei.find(s => !nachbarn.has(gruppeVon(s.typ))) ?? frei[0];
    if (!wahl) continue;
    storysJeWoche.set(w, (storysJeWoche.get(w) ?? 0) + 1);
    storyKalender.push({ zeit: slot.zeit, typ: wahl.typ });
    grenzen.merke(wahl, slot.zeit);
    storys.splice(storys.indexOf(wahl), 1);
    plan.set(wahl.id, slot.zeit);
    bildTermine.push({ zeit: slot.zeit, inhalt: wahl.inhalt, bilder: wahl.bilder ?? [] });
  }
  return plan;
}
