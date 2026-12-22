/**
 * Werkstatt: macht aus einem Inhalt einen fertigen Entwurf.
 *
 * Ein "Bauplan" beschreibt die Folien eines Beitrags (Vorlage + Daten). Er
 * kommt entweder von der Redaktion (die Bilder gesichtet und ausgewaehlt hat)
 * oder, wenn nichts vorgegeben ist, aus `standardBauplan` - damit auch ohne
 * Redaktion ein brauchbarer Vorschlag entsteht. Gerendert wird immer hier,
 * sodass jeder Beitrag dieselbe Designsprache traegt.
 */

import path from 'node:path';
import { bildSchluessel, mediumSchluessel, neueFarbeGezeigt, szenenSchluessel, zahlenAmBautag, zahlenImText } from './doppelungen.mjs';
import { medienDir, medienPfad, socialDir } from './pfade.mjs';
import { autoFreigabeMoeglich, pruefe } from './freigabe.mjs';
import { INHALT_STATUS, PLATTFORMEN } from './status.mjs';
import { grundtext, hashtags, pruefeText, shopLink } from './texte.mjs';
import { baueReel, clipsVon, reelReihenfolge, videoDauerMs } from './reel.mjs';
import { euroText } from './raumpreis.mjs';
import { RenderFehler } from './rendern.mjs';
import { baue, dezenterFilter } from './vorlagen.mjs';
import { BETRIEB } from './konfig.mjs';

export class WerkstattFehler extends Error {}

/** "Sentira Teppichboden 400cm 500cm" -> "Sentira Teppichboden": Breiten gehoeren nicht in die Ueberschrift. */
export function kurzTitel(titel) {
  return String(titel ?? '').replace(/\s+\d+\s?[x×]\s?\d+\s?cm\b/gi, '').replace(/\s+\d{2,3}\s?(cm|mm)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
}

/** Quadratmeterpreis als Text - oder nichts, wenn die Einheit keine Flaeche ist. */
export function preisText(preis) {
  if (!preis || !(preis.betrag > 0) || !/^m(2|²)$/i.test(String(preis.einheit))) return null;
  return `${preis.betrag.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/m²`;
}

/** "Salbeigrün (021)" -> "Salbeigrün": die Farbnummer gehoert in den Shop, nicht ins Bild. */
export function farbName(beschriftung) {
  return String(beschriftung ?? '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

function brauchbar(m) {
  return m.art === 'bild' && ['ok', 'unsicher'].includes(m.pruefung) && m.datenschutz !== 'bedenken';
}

const ref = (m, extra = {}) => ({ medium: m.id, ...extra });

const ROLLE_ZEILE = { vorher: 'Vorher', arbeit: 'Bei der Arbeit', detail: 'Im Detail', nachher: 'Fertig' };

function storyTitel(inhalt) {
  return [inhalt.bodenart || 'Neuer Boden', inhalt.raum ? `im ${inhalt.raum}` : null].filter(Boolean).join(' ');
}

/** Schlagzeile auf der Naht eines Vorher/Nachher-Bildes: nur, was angegeben ist. */
function vorherNachherTitel(inhalt) {
  return /Altbelag entfernt/.test(inhalt.taetigkeit ?? '') ? 'Alter Boden raus, neuer Boden rein' : storyTitel(inhalt);
}

/**
 * Reel mit Bewegtbild: vorher (Foto) -> Arbeit -> fertig (Clips) -> das Ergebnis als Foto. Die Clips sind
 * echte Aufnahmen von der Baustelle; das letzte Foto ist zugleich das Titelbild im Profil.
 */
function clipReelBauplan(inhalt, bilder, clips) {
  const fotos = rolle => reelReihenfolge(bilder.filter(m => m.rolle === rolle));
  const videos = rollen => reelReihenfolge(clips.filter(m => rollen.includes(m.rolle ?? 'arbeit')));
  const ort = inhalt.daten?.ortBekannt === false ? null : inhalt.ort;
  const zeile = [ort, inhalt.bodenart].filter(Boolean).join(' · ') || BETRIEB.shopKurz;
  const foto = (m, titel) => ({ vorlage: 'story_foto', daten: { bild: ref(m), titel } });
  const clip = (m, titel) => ({ vorlage: 'clip', daten: { clip: ref(m), titel, zeile } });
  const ergebnis = fotos('nachher').at(-1);
  return {
    format: 'reel',
    folien: [
      ...fotos('vorher').slice(0, 2).map(m => foto(m, 'Vorher')),
      ...videos(['arbeit']).slice(0, 2).map(m => clip(m, 'Bei der Arbeit')),
      ...videos(['nachher', 'detail']).slice(0, 3).map(m => clip(m, m.rolle === 'detail' ? 'Im Detail' : 'Fertig verlegt')),
      { vorlage: 'story_foto', daten: { bild: ref(ergebnis), marke: 'Von uns verlegt', markeRot: true, titel: storyTitel(inhalt), zeile: ort } },
    ],
  };
}

/**
 * Reel aus eigenen Fotos: Hochkant-Standbilder in der Reihenfolge vorher -> Arbeit -> nachher.
 * Das erste Bild traegt Titel und Ort, die folgenden nur ihre Rolle. Gibt es gesichtete Videos,
 * gehen sie vor (clipReelBauplan).
 */
export function reelBauplan(inhalt, medien) {
  if (inhalt.quelle === 'shopify') throw new WerkstattFehler('Reels entstehen nur aus eigenen Fotos (Baustelle, Referenz, Laden)');
  const clips = clipsVon(medien);
  if (clips.length >= 2 && medien.some(m => brauchbar(m) && m.rolle === 'nachher')) return clipReelBauplan(inhalt, medien.filter(brauchbar), clips);
  const bilder = reelReihenfolge(medien.filter(brauchbar)).slice(0, 8);
  if (bilder.length < 3) throw new WerkstattFehler('Ein Reel braucht mindestens drei taugliche Bilder');
  const ort = inhalt.daten?.ortBekannt === false ? null : inhalt.ort;
  return {
    format: 'reel',
    folien: bilder.map((m, i) => ({
      vorlage: 'story_foto',
      daten: i === 0 ? { bild: ref(m), marke: 'Von uns verlegt', markeRot: true, titel: storyTitel(inhalt), zeile: ort } : { bild: ref(m), titel: ROLLE_ZEILE[m.rolle] ?? '' },
    })),
  };
}

/**
 * Vorschlag fuer die Folien eines Beitrags, wenn die Redaktion nichts vorgibt.
 * @param zahlen Farb- und Designzahlen vom Tag des Entwurfs (doppelungen.zahlenAmBautag) - sie gehen
 *   den Zahlen vor, die der Shop-Scout beim Anlegen des Anlasses gemerkt hat ("72 Designs" am 12.10.,
 *   aktiv waren am 26.10. noch 68).
 */
export function standardBauplan(inhalt, medien, format = 'feed', zahlen = {}) {
  if (format === 'reel') return reelBauplan(inhalt, medien);
  const d = inhalt.daten ?? {};

  if (inhalt.quelle === 'shopify') {
    const bilder = d.bilder ?? [];
    if (!bilder.length) throw new WerkstattFehler('Kein taugliches Produktbild');
    const gruppe = d.gruppe || inhalt.bodenart || '';
    const name = d.serie ? d.familienName : kurzTitel(inhalt.produkt_titel || inhalt.titel);
    const kicker = { produkt_neu: d.serie ? 'Neue Serie im Shop' : 'Neu im Shop', produkt_woche: 'Produkt der Woche', raumidee: 'Wohnidee', angebot: 'Angebot' }[inhalt.typ] ?? '';
    const farbZahl = (d.serie ? zahlen.designs : zahlen.farben) || d.farbAnzahl;
    const designZahl = zahlen.designs || d.produkte?.length;
    const anzahl = d.farbAnzahl ? ` · ${farbZahl} ${d.serie ? 'Dekore' : 'Farben'}` : (d.serie && designZahl > 1 ? ` · ${designZahl} Designs` : '');
    // Neue Farbe: das Titelbild zeigt sie (Alvento #81 kuendigte Basalt an und zeigte Senf).
    const titelBild = d.neueFarben?.length && d.farbBilder?.length ? d.farbBilder[0] : bilder[0];
    const produkt = {
      vorlage: 'produkt',
      daten: {
        bild: { quelle: titelBild.src }, kicker, titel: name, zeile: `${gruppe}${anzahl}`,
        // Eine Wohnidee oder eine ganze Serie traegt kein Preisschild - der Preis steht im Shop.
        preis: ['angebot', 'produkt_woche', 'produkt_neu'].includes(inhalt.typ) && !d.serie ? preisText(d.preisJeEinheit) : null,
        abzeichen: inhalt.typ === 'angebot' && d.rabattProzent ? `−${d.rabattProzent} %` : null,
      },
    };
    if (format === 'story' || format === 'feed') return { format, folien: [produkt] };

    // Karussell
    const farben = (inhalt.typ === 'produkt_farben' ? d.farbBilder : d.serienBilder) ?? [];
    if (inhalt.typ === 'produkt_farben' && farben.length >= 2) {
      const titelbild = {
        vorlage: 'farben_titel',
        // Der Familienname genuegt als Ueberschrift - die Warengruppe steht in der Zeile darunter.
        daten: { bilder: farben.slice(0, 6).map(b => ({ quelle: b.src })), kicker: d.neueFarben ? 'Neue Farben' : 'Farbvorstellung', titel: d.familienName || name, zeile: `${gruppe} in ${(d.serie ? zahlen.designs : zahlen.farben) || d.farbAnzahl || farben.length} ${d.serie ? 'Dekoren' : 'Farben'}` },
      };
      const einzeln = farben.slice(0, 9).map((b, i, alle) => ({ vorlage: 'farbe', daten: { bild: { quelle: b.src }, name: farbName(b.beschriftung), zaehler: `${i + 1} / ${alle.length}` } }));
      return { format, folien: [titelbild, ...einzeln] };
    }
    const weitere = farben.length
      ? farben.slice(0, 9).map(b => ({ vorlage: 'farbe', daten: { bild: { quelle: b.src }, name: farbName(b.beschriftung) } }))
      : bilder.slice(1, 6).map(b => ({ vorlage: 'foto', daten: { bild: { quelle: b.src, ausschnitt: '50% 50%' }, ohneSignatur: true } }));
    return { format: weitere.length ? 'karussell' : 'feed', folien: [produkt, ...weitere] };
  }

  // Baustelle, Referenz, Laden
  const bilder = medien.filter(brauchbar);
  if (!bilder.length) throw new WerkstattFehler('Kein freigegebenes Bild vorhanden');
  const rang = { nachher: 0, detail: 2, arbeit: 3, vorher: 4 };
  const sortiert = [...bilder].sort((a, b) => (rang[a.rolle] ?? 1) - (rang[b.rolle] ?? 1) || a.reihenfolge - b.reihenfolge);
  const zeile = [inhalt.daten?.ortBekannt === false ? null : inhalt.ort, inhalt.bodenart].filter(Boolean).join(' · ') || null;

  if (format === 'story') {
    const titel = storyTitel(inhalt);
    const [davor, danach] = ['vorher', 'nachher'].map(rolle => sortiert.find(m => m.rolle === rolle));
    if (davor && danach) return { format, folien: [{ vorlage: 'vorher_nachher', daten: { vorher: ref(davor), nachher: ref(danach), titel: vorherNachherTitel(inhalt), zeile: inhalt.daten?.ortBekannt === false || !inhalt.ort ? `Von uns verlegt` : `Von uns verlegt in ${inhalt.ort}` } }] };
    return { format, folien: [{ vorlage: 'story_foto', daten: { bild: ref(sortiert[0]), marke: 'Von uns verlegt', markeRot: true, titel, zeile: inhalt.daten?.ortBekannt === false ? null : inhalt.ort } }] };
  }

  const folien = [];
  const vorher = bilder.find(m => m.rolle === 'vorher'); const nachher = bilder.find(m => m.rolle === 'nachher');
  if (vorher && nachher) folien.push({ vorlage: 'vorher_nachher', daten: { vorher: ref(vorher), nachher: ref(nachher), zeile } });
  for (const m of sortiert) {
    if (format === 'feed' && folien.length) break;
    if (folien.length >= 8) break;
    if (vorher && nachher && m.id === vorher.id) continue;
    folien.push({ vorlage: 'foto', daten: folien.length ? { bild: ref(m), ohneSignatur: true } : { bild: ref(m), zeile } });
  }
  return { format: folien.length > 1 ? 'karussell' : 'feed', folien };
}

/**
 * Ersetzt {medium: id} in den Foliendaten durch die echte Bildquelle und merkt sich, welche Medien
 * benutzt werden (`quellen`) und welche Quellbilder die Folie zeigt (`bilder`, fuer die Bildruhe im Planer).
 */
function loeseAuf(wert, medienNachId, inhalt, quellen, dir, bilder = new Set()) {
  if (Array.isArray(wert)) return wert.map(w => loeseAuf(w, medienNachId, inhalt, quellen, dir, bilder));
  if (!wert || typeof wert !== 'object') return wert;
  if ('medium' in wert) {
    const m = medienNachId.get(Number(wert.medium));
    if (!m) throw new WerkstattFehler(`Medium ${wert.medium} gehört nicht zu diesem Inhalt`);
    if (m.datenschutz === 'bedenken') throw new WerkstattFehler(`Medium ${m.id} hat Datenschutz-Bedenken und darf nicht verwendet werden`);
    quellen.add(m.id);
    bilder.add(mediumSchluessel(m));
    const { medium, quelle: _fremd, ...rest } = wert;   // die Datei kommt immer vom gesichteten Medium
    return {
      quelle: m.pfad ? medienPfad(m.pfad, dir) : m.url,
      // Korrektur nur fuer eigene Fotos und nur die Helligkeit - Herstellerbilder bleiben unberuehrt.
      // Eigene Handyfotos: Helligkeit angleichen, eine Spur mehr Kontrast. Mit KI bearbeitete
      // Bilder (bearbeitet/...) sind schon fertig ausgeleuchtet und bleiben unberuehrt.
      filter: m.pfad && inhalt.quelle === 'baustelle' && !m.pfad.startsWith('bearbeitet/') ? `${dezenterFilter(m.helligkeit)} contrast(1.04)`.replace(/^none /, '') : 'none',
      ...rest,
    };
  }
  if (typeof wert.quelle === 'string' && /^https?:\/\//.test(wert.quelle)) bilder.add(bildSchluessel(wert.quelle));
  return Object.fromEntries(Object.entries(wert).map(([k, v]) => [k, loeseAuf(v, medienNachId, inhalt, quellen, dir, bilder)]));
}

/**
 * Rendert die Folien und legt den Beitrag in der Freigabe an.
 * @param rendere   Renderfunktion (rendern.rendere) - als Argument, damit Tests ohne Browser laufen
 * @param schneide  setzt die Einzelbilder eines Reels zum Video zusammen (reel.baueReel, braucht ffmpeg)
 * @param szene     Bildadresse -> Grauwerte der oberen Haelfte (reel.szenenWerte) fuer die Motivsperre; ohne: aus
 */
export async function erstelleEntwurf(db, { inhaltId, format = null, folien = null, text = null, textFacebook = null, plattformen = PLATTFORMEN, von = 'system' }, { rendere, schneide = baueReel, szene = null, dir = socialDir(), env = process.env } = {}) {
  let inhalt = db.inhalt(inhaltId);
  if (!inhalt) throw new WerkstattFehler(`Inhalt ${inhaltId} gibt es nicht`);
  const medien = db.medien(inhaltId);
  // Zahlen vom Tag des Entwurfs (letzter Shop-Abgleich), nicht vom Tag, an dem der Anlass entstand.
  const zahlen = inhalt.quelle === 'shopify' ? zahlenAmBautag(db.produktStand(), inhalt) : {};
  if (inhalt.daten?.serie && zahlen.designs === 0) throw new WerkstattFehler('Kein Produkt dieser Serie ist mehr im Shop (letzter Shop-Abgleich) – Anlass verwerfen.');
  const plan = folien ? { format: format ?? (folien.length > 1 ? 'karussell' : 'feed'), folien } : standardBauplan(inhalt, medien, format ?? 'karussell', zahlen);
  if (!plan.folien.length) throw new WerkstattFehler('Bauplan ohne Folien');
  if (plan.format === 'karussell' && plan.folien.length < 2) plan.format = 'feed';
  if (plan.format === 'feed' || plan.format === 'story') plan.folien = plan.folien.slice(0, 1);
  const reel = plan.format === 'reel';
  if (reel && plan.folien.length < 3) throw new WerkstattFehler('Ein Reel braucht mindestens drei Bilder');

  const wechsel = db.beitraegeZuInhalt(inhaltId).length + inhaltId;
  const beitragText = (text ?? grundtext(inhalt, wechsel)).trim();
  const ortFuerTags = inhalt.quelle === 'shopify' ? null : (inhalt.daten?.ortBekannt === false ? null : inhalt.ort);
  const tags = plan.format === 'story' ? [] : hashtags({ ort: ortFuerTags, bodenart: inhalt.bodenart || inhalt.daten?.gruppe || '', typ: inhalt.typ });
  const textPruefung = pruefeText(beitragText, { hashtags: tags });
  if (!textPruefung.ok) throw new WerkstattFehler(`Text abgelehnt: ${textPruefung.fehler.join(' · ')}`);
  // "insgesamt in 11 Farben" stand in der Beschreibung, der Shop fuehrt 9 (Rapidia #117).
  const zahlFehler = zahlenImText([beitragText, textFacebook].filter(Boolean).join('\n'), { farben: zahlen.farben, designs: zahlen.designs });
  if (zahlFehler.length) throw new WerkstattFehler(`Text abgelehnt: ${zahlFehler.join(' · ')} (Shop-Abgleich vom ${new Date(zahlen.stand).toLocaleDateString('de-DE')}) – Zahl anpassen oder weglassen.`);

  const nummer = db.beitraegeZuInhalt(inhaltId).length + 1;
  const ordner = path.join(medienDir(dir), String(inhaltId), `beitrag-${nummer}`);
  const groesse = plan.format === 'story' || reel ? 'story' : 'feed';
  const medienNachId = new Map(medien.map(m => [m.id, m]));
  const auftraege = []; const eintraege = [];
  plan.folien.forEach((folie, i) => {
    const quellen = new Set(); const bilder = new Set();
    const daten = loeseAuf(folie.daten, medienNachId, inhalt, quellen, dir, bilder);
    // Die Einzelbilder eines Reels ('rahmen') werden nie selbst veroeffentlicht, nur geschnitten.
    const datei = path.join(ordner, `${reel ? 'rahmen-' : ''}${String(i + 1).padStart(2, '0')}.jpg`);
    // Clips gehen nur ueber ein gesichtetes Video dieses Inhalts in den Schnitt - nie ueber einen freien Pfad.
    let clip = null;
    if (folie.vorlage === 'clip' || folie.daten?.clip !== undefined) {
      if (!reel || folie.vorlage !== 'clip') throw new WerkstattFehler('Ein Videoclip geht nur im Reel und nur mit der Vorlage clip');
      const video = clipsVon(medien).find(m => m.id === Number(folie.daten?.clip?.medium));
      if (!video) throw new WerkstattFehler('Die Vorlage clip braucht ein gesichtetes Video des Inhalts (Datenschutz ok): "clip": {"medium": <id>}');
      clip = medienPfad(video.pfad, dir);
    }
    // Ein Gesamtpreis steht nur im Bild, wenn raumpreis.mjs ihn fuer genau diesen Inhalt gerechnet hat.
    if ((folie.vorlage === 'raumpreis' || daten?.raumpreis !== undefined) && (folie.vorlage !== 'raumpreis' || inhalt.typ !== 'raumpreis' || daten?.raumpreis !== euroText(inhalt.daten?.ergebnis?.preis ?? 0))) {
      throw new WerkstattFehler('Einen Raumpreis baut nur der Befehl raumpreis – nie von Hand in einen Bauplan schreiben');
    }
    auftraege.push({ ...baue(folie.vorlage, daten, groesse), datei, clip });
    // Nur das Titelbild vom Shop: dort kommt dasselbe Zimmer mit wechselndem Boden vor.
    const titelbild = i === 0 && szene && /^https:/.test(daten?.bild?.quelle ?? '') ? szenenSchluessel(szene(daten.bild.quelle)) : null;
    // bilder: Quellbilder fuer die Bildruhe des Planers; preis/preisAlt: was im Bild steht, damit der
    // Publisher es vor dem Posten gegen den Shop pruefen kann (live-pruefung.mjs).
    eintraege.push({
      pfad: path.relative(dir, datei), art: reel ? 'rahmen' : 'bild', vorlage: folie.vorlage, quellen: [...quellen], bilder: [...bilder],
      ...(titelbild ? { szene: titelbild } : {}), ...(typeof daten?.raumpreis === 'string' ? { raumpreis: daten.raumpreis } : {}),
      preis: typeof daten?.preis === 'string' ? daten.preis : null, ...(typeof daten?.preisAlt === 'string' ? { preisAlt: daten.preisAlt } : {}),
    });
  });
  const gezeigt = new Set(eintraege.flatMap(e => e.bilder));
  if (!neueFarbeGezeigt(inhalt, gezeigt, medien)) {
    throw new WerkstattFehler(`Der Beitrag kündigt ${inhalt.daten.neueFarben.join(', ')} an, zeigt aber kein Bild davon – ein Bild der neuen Farbe wählen (farbBilder) oder den Anlass verwerfen.`);
  }
  try {
    await rendere(auftraege);
  } catch (e) {
    // Der Shop tauscht Produktbilder aus; die gemerkten Adressen laufen dann ins Leere.
    // Den Anlass freigeben, damit der naechste Shop-Abgleich ihn mit frischen Bildern neu anlegt.
    if (e instanceof RenderFehler && inhalt.quelle === 'shopify' && inhalt.schluessel) {
      db.inhaltAendern(inhaltId, { status: INHALT_STATUS.VERWORFEN, schluessel: `${inhalt.schluessel}:veraltet:${Date.now()}`, notiz: 'Produktbilder im Shop wurden ausgetauscht – wird beim nächsten Shop-Abgleich neu vorgeschlagen.' });
      throw new WerkstattFehler('Produktbilder im Shop haben sich geändert – der Anlass wird beim nächsten Shop-Abgleich neu angelegt.');
    }
    throw e;
  }
  if (reel) {
    const video = path.join(ordner, 'reel.mp4');
    const mitClip = auftraege.some(a => a.clip);
    await schneide(auftraege.map(a => (a.clip ? { bild: a.datei, clip: a.clip } : a.datei)), video);
    // Clips sind verschieden lang: Titelbild ist die Mitte des letzten Standbilds, vom Ende her gemessen.
    const dauer = mitClip ? videoDauerMs(video) : null;
    eintraege.unshift({ pfad: path.relative(dir, video), art: 'video', vorlage: 'reel', ...(dauer > 1200 ? { titelbildMs: dauer - 1200 } : {}), quellen: [...new Set(eintraege.flatMap(e => e.quellen))], bilder: [...gezeigt] });
  }

  const ziel = inhalt.daten?.url ?? (inhalt.produkt_handle ? `${BETRIEB.shop}/products/${inhalt.produkt_handle}` : null);
  const id = db.beitragAnlegen({
    inhalt_id: inhaltId, format: plan.format, plattformen: plattformen.filter(p => PLATTFORMEN.includes(p)),
    vorlage: reel ? 'reel' : plan.folien[0].vorlage, text: beitragText, text_facebook: textFacebook,
    hashtags: tags.join(' '), medien: eintraege,
  });
  const link = ziel ? shopLink(ziel, { beitragId: id, plattform: 'facebook' }) : null;
  let beitrag = db.beitragAendern(id, { link });

  if (inhalt.status === INHALT_STATUS.NEU) inhalt = db.inhaltAendern(inhaltId, { status: INHALT_STATUS.IN_PRUEFUNG });
  if (inhalt.status === INHALT_STATUS.IN_PRUEFUNG) inhalt = db.inhaltAendern(inhaltId, { status: INHALT_STATUS.CONTENT_ERSTELLT });

  const benutzt = medien.filter(m => eintraege.some(e => e.quellen.includes(m.id)));
  const urteil = pruefe({ beitrag, inhalt, medien: benutzt });
  beitrag = db.beitragAendern(id, { hinweise: urteil, auto_freigabe: autoFreigabeMoeglich({ beitrag, inhalt, medien: benutzt }, env) });
  db.ereignis(von, 'entwurf-erstellt', `beitrag:${id}`, { inhalt: inhaltId, format: plan.format, folien: plan.folien.length });
  return beitrag;
}
