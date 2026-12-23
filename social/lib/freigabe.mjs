/**
 * Freigabe: nichts erscheint, was niemand gesehen hat.
 *
 * Der Freigabe-Agent sammelt zu jedem Entwurf, was ein Mensch wissen muss
 * (Hinweise), und verweigert die Freigabe, wo ein Risiko nicht geklaert ist
 * (Sperren). Automatische Freigabe (SOCIAL_AUTO_FREIGABE, Inhaberentscheidung
 * 01.10.2026: das System soll selbststaendig posten):
 *   1  Shop-Inhalte ohne Preisrisiko (Farben, Raumidee, Produkt der Woche, Neu im Shop)
 *   2  zusaetzlich Baustellen, Referenzen, Laden - nur mit Einwilligung und
 *      vollstaendig gesichteten Bildern (Datenschutz ok)
 * Reels laufen wie ihre Quelle mit (Inhaberentscheidung 02.10.2026: er schaut
 * nachtraeglich rein und korrigiert). Produkt-Reels (Standbild-Zoom mit Preis) laufen wie
 * "Produkt der Woche" mit, weil der Publisher den Preis im Video direkt vor dem Posten live
 * prueft - aber nur mit echtem Foto und bestandener Schaerfepruefung; ein KI-bearbeitetes oder
 * umgefaerbtes Raumbild sieht immer ein Mensch. Nie automatisch: Angebote und Raumpreise, alles
 * mit Sperre oder einem Hinweis, der einen Menschen braucht.
 */

import { BEITRAG_STATUS, INHALT_STATUS, PLATTFORMEN } from './status.mjs';
import { pruefeText } from './texte.mjs';

export class FreigabeFehler extends Error {}

/**
 * Was steht einer Veroeffentlichung entgegen?
 * `sperren` verhindern die Freigabe, `hinweise` muessen nur gelesen werden.
 */
export function pruefe({ beitrag, inhalt, medien }) {
  const sperren = []; const hinweise = [];
  const text = pruefeText(beitrag.text, { hashtags: String(beitrag.hashtags ?? '').split(/\s+/).filter(Boolean) });
  sperren.push(...text.fehler);
  hinweise.push(...text.hinweise);
  // Verworfenes Material sperrt auch die Freigabe, nicht nur den Publisher - sonst gab die
  // Automatik es beim naechsten Takt wieder frei (26.10.2026, Novaris und Aalborg).
  if (inhalt.status === INHALT_STATUS.VERWORFEN) sperren.push('Das Material wurde verworfen.');

  // Bedenken sperren immer - egal woher das Bild stammt.
  const bedenken = medien.filter(m => m.datenschutz === 'bedenken');
  if (bedenken.length) sperren.push(`Datenschutz-Bedenken bei ${bedenken.length} Bild(ern): ${bedenken.map(m => m.datenschutz_notiz).filter(Boolean).join('; ') || 'siehe Sichtung'}`);
  const ungeprueft = medien.filter(m => m.datenschutz === 'ungeprueft');
  if (inhalt.quelle === 'referenz' && ungeprueft.length) {
    hinweise.push(`${ungeprueft.length} Referenzbild(er) von der Website sind noch nicht auf Personen und Kennzeichen gesichtet.`);
  }
  if (inhalt.quelle === 'baustelle') {
    if (!inhalt.einwilligung) sperren.push('Keine Einwilligung des Kunden hinterlegt.');
    if (ungeprueft.length) sperren.push(`${ungeprueft.length} Bild(er) noch nicht auf Personen, Kennzeichen, Namen und Dokumente gesichtet.`);
    if (inhalt.daten?.ortVerworfen) hinweise.push('Der Monteur hatte eine Adresse angegeben – sie wurde nicht gespeichert, der Beitrag nennt keinen Ort.');
    else if (inhalt.ort && inhalt.daten?.ortBekannt === false) hinweise.push(`Ort „${inhalt.ort}“ ist nicht in der Ortsliste – bitte Schreibweise prüfen.`);
  }
  if (inhalt.typ === 'angebot') hinweise.push('Angebot mit Preis oder Rabatt – Angaben gegen den Shop prüfen (Preisangabenverordnung).');
  if (inhalt.typ === 'raumpreis') hinweise.push('Raumpreis – gerechnet wie das Lexware-Angebot (Zuschnitt mit Zugabe, Material und Grobreinigung, Verlege-Aktion); wird direkt vor dem Veröffentlichen neu gerechnet.');
  if (inhalt.typ === 'produkt_reel') {
    const d = inhalt.daten ?? {};
    if (d.pruefung?.ok !== true) sperren.push('Schärfeprüfung des Videos fehlt oder ist nicht bestanden.');
    if (d.liveFehler) sperren.push(`Preis oder Angaben im Video stimmen nicht mehr mit dem Shop überein (${d.liveFehler}) – Reel neu bauen.`);
    if (d.bild?.bearbeitet) hinweise.push(`Raumbild ist KI-bearbeitet oder umgefärbt – Abgleich mit dem Musterfoto laut Redaktion: „${d.bild.kiAbgleich ?? '–'}“. Bitte selbst vergleichen.`);
    if (d.bildrechtGeprueft === false) hinweise.push(`Eigenes Bild, nicht in der Bildrechte-Liste: „${d.bild?.lizenz ?? '–'}“.`);
    hinweise.push(`Preise im Video (Stand ${d.auftrag?.stand ?? d.stand ?? '?'}) – werden unmittelbar vor dem Veröffentlichen live gegen den Shop geprüft.`);
  }
  if (beitrag.format === 'reel') hinweise.push('Reel – bitte einmal ganz ansehen.');
  return { sperren, hinweise };
}

/**
 * Darf ein Entwurf ohne Menschen hinaus? Nur, wenn nichts Persoenliches und
 * kein Preis im Spiel ist und die Pruefung gar nichts anzumerken hatte.
 */
// Hinweise, die bei eigenen Fotos keinen Menschen brauchen: der Beitrag nennt dann einfach keinen Ort.
const HARMLOS = [/^Ort „/, /^Der Monteur hatte eine Adresse angegeben/, /^Reel – /];
// Produkt-Reels: der Preis im Video wird vor dem Veroeffentlichen live geprueft (ablauf.mjs) - das braucht keinen Menschen.
const HARMLOS_SHOP = [/^Reel – /, /^Preise im Video \(Stand /];

export function autoFreigabeMoeglich({ beitrag, inhalt, medien }, env = process.env) {
  const stufe = env.SOCIAL_AUTO_FREIGABE;
  if (stufe !== '1' && stufe !== '2') return false;
  if (inhalt.typ === 'angebot') return false;
  const { sperren, hinweise } = pruefe({ beitrag, inhalt, medien });
  if (sperren.length) return false;
  if (inhalt.quelle === 'shopify') {
    return ['produkt_farben', 'raumidee', 'produkt_woche', 'produkt_neu', 'produkt_reel'].includes(inhalt.typ) && hinweise.every(h => HARMLOS_SHOP.some(r => r.test(h)));
  }
  // Tipps aus dem Wissen (Muster, Kundenstimmen): ohne eigenes Foto und ohne Preis - laufen mit, wenn die Pruefung nichts anmerkt (Inhaber 22.10.2026).
  if (inhalt.quelle === 'wissen') return inhalt.typ === 'tipp' && !hinweise.length;
  if (stufe !== '2' || !['baustelle', 'referenz', 'laden'].includes(inhalt.quelle)) return false;
  // Eigene Fotos nur, wenn jedes verwendete Bild gesichtet ist - auch Referenzbilder der Website.
  if (!medien.length || medien.some(m => m.datenschutz !== 'ok')) return false;
  if (inhalt.quelle === 'baustelle' && !inhalt.einwilligung) return false;
  return hinweise.every(h => HARMLOS.some(r => r.test(h)));
}

/**
 * Gibt frei, was jetzt ohne Menschen hinaus darf. Gerechnet wird mit dem Stand
 * von jetzt, nicht dem beim Bauen des Entwurfs: eine spaeter bestaetigte
 * Einwilligung oder Sichtung zaehlt, ein spaeter gesperrtes Bild auch.
 */
export function freigebenAutomatisch(db, { env = process.env, jetzt = new Date() } = {}) {
  const frei = [];
  for (const b of db.beitraege({ status: BEITRAG_STATUS.FREIGABE })) {
    if (!b.geplant_am || new Date(b.geplant_am) <= jetzt) continue;
    const inhalt = db.inhalt(b.inhalt_id);
    // Was ein Mensch, der Shop-Abgleich oder der Publisher zurueckgeholt hat, gibt nur ein Mensch wieder frei.
    const darf = !db.zurueckgehalten(b.id) && autoFreigabeMoeglich({ beitrag: b, inhalt, medien: medienZuBeitrag(db, b) }, env);
    if (Boolean(b.auto_freigabe) !== darf) db.beitragAendern(b.id, { auto_freigabe: darf });
    if (!darf) continue;
    freigeben(db, b.id, { von: 'automatisch', jetzt });
    frei.push(b.id);
  }
  return frei;
}

/** Schreibt nur auf den gelesenen Stand: hat der Publisher den Beitrag inzwischen genommen, bleibt der in Arbeit. */
function aendernOderKonflikt(db, alt, felder) {
  if (!db.beitragAendernWennUnveraendert(alt.id, alt, felder)) {
    throw new FreigabeFehler(db.beitrag(alt.id)?.status === BEITRAG_STATUS.IN_ARBEIT
      ? 'Der Beitrag wird gerade veröffentlicht' : 'Der Beitrag wurde gerade geändert – bitte neu laden');
  }
  return db.beitrag(alt.id);
}

/**
 * `nurZukunft`: ein Mensch gibt frei (Zentrale, Kommandozeile) - ein abgelaufener Termin wird dann
 * abgelehnt statt sofort oder gar nicht zu posten. Die Automatik laesst vergangene Termine selbst aus.
 */
export function freigeben(db, id, { von = null, geplantAm = null, jetzt = new Date(), nurZukunft = false } = {}) {
  const beitrag = db.beitrag(id);
  if (!beitrag) throw new FreigabeFehler('Beitrag nicht gefunden');
  if (![BEITRAG_STATUS.FREIGABE, BEITRAG_STATUS.FEHLER].includes(beitrag.status)) throw new FreigabeFehler(`Beitrag ist im Status ${beitrag.status}`);
  const inhalt = db.inhalt(beitrag.inhalt_id);
  const { sperren } = pruefe({ beitrag, inhalt, medien: medienZuBeitrag(db, beitrag) });
  if (sperren.length) throw new FreigabeFehler(`Freigabe nicht möglich: ${sperren.join(' · ')}`);
  const termin = geplantAm ?? beitrag.geplant_am;
  if (!termin) throw new FreigabeFehler('Kein Termin – bitte Datum wählen');
  if (Number.isNaN(new Date(termin).getTime())) throw new FreigabeFehler('Termin ist kein gültiges Datum');
  if (nurZukunft && new Date(termin) <= jetzt) throw new FreigabeFehler('Termin liegt in der Vergangenheit – bitte über „Bearbeiten“ einen neuen Termin wählen');
  // Zusammen: ein dazwischen zurueckgeholter Beitrag verloere sonst durch das spaetere Ereignis seine Sperre.
  return db.transaktion(() => {
    const aus = aendernOderKonflikt(db, beitrag, {
      status: BEITRAG_STATUS.GEPLANT, geplant_am: new Date(termin).toISOString(),
      freigabe_von: von ?? 'Inhaber', freigabe_am: jetzt.toISOString(), fehler: null, versuche: 0,
    });
    db.ereignis(von, 'beitrag-freigegeben', `beitrag:${id}`, { geplantAm: aus.geplant_am });
    return aus;
  });
}

export function verwerfen(db, id, { von = null, grund = '' } = {}) {
  const beitrag = db.beitrag(id);
  if (!beitrag) throw new FreigabeFehler('Beitrag nicht gefunden');
  return db.transaktion(() => {
    const aus = aendernOderKonflikt(db, beitrag, { status: BEITRAG_STATUS.VERWORFEN, fehler: null });
    db.ereignis(von, 'beitrag-verworfen', `beitrag:${id}`, { grund: String(grund).slice(0, 300) });
    return aus;
  });
}

/**
 * Zurueck in die Freigabe - etwa um einen geplanten Beitrag noch einmal anzufassen. Die
 * automatische Freigabe gibt ihn danach nicht wieder frei (db.zurueckgehalten); das tut ein Mensch.
 */
export function zurueckholen(db, id, { von = null, grund = '' } = {}) {
  const alt = db.beitrag(id);
  if (!alt) throw new FreigabeFehler('Beitrag nicht gefunden');
  if (alt.status === BEITRAG_STATUS.IN_ARBEIT) throw new FreigabeFehler('Der Beitrag wird gerade veröffentlicht');
  const text = String(grund ?? '').trim().slice(0, 300);
  // Zusammen: saehe die Automatik den Status ohne das Ereignis, gaebe sie den Beitrag gleich wieder frei.
  return db.transaktion(() => {
    const aus = aendernOderKonflikt(db, alt, { status: BEITRAG_STATUS.FREIGABE, ...(text ? { fehler: text } : {}) });
    db.ereignis(von, 'beitrag-zurueckgeholt', `beitrag:${id}`, text ? { grund: text } : null);
    return aus;
  });
}

export function bearbeiten(db, id, { text, textFacebook, geplantAm, plattformen, hashtags } = {}, { von = null } = {}) {
  const beitrag = db.beitrag(id);
  if (!beitrag) throw new FreigabeFehler('Beitrag nicht gefunden');
  if ([BEITRAG_STATUS.VEROEFFENTLICHT, BEITRAG_STATUS.ARCHIV].includes(beitrag.status)) throw new FreigabeFehler('Veröffentlichte Beiträge lassen sich hier nicht mehr ändern');
  if (beitrag.status === BEITRAG_STATUS.IN_ARBEIT) throw new FreigabeFehler('Der Beitrag wird gerade veröffentlicht');
  const felder = {};
  if (typeof text === 'string') {
    const p = pruefeText(text);
    if (!p.ok) throw new FreigabeFehler(p.fehler.join(' · '));
    felder.text = text.trim();
  }
  if (typeof textFacebook === 'string') felder.text_facebook = textFacebook.trim() || null;
  if (typeof hashtags === 'string') felder.hashtags = hashtags.trim();
  if (geplantAm) {
    if (Number.isNaN(new Date(geplantAm).getTime())) throw new FreigabeFehler('Termin ist kein gültiges Datum');
    felder.geplant_am = new Date(geplantAm).toISOString();
  }
  if (Array.isArray(plattformen)) {
    const p = plattformen.filter(x => PLATTFORMEN.includes(x));
    if (!p.length) throw new FreigabeFehler('Mindestens eine Plattform wählen');
    felder.plattformen = p;
  }
  const aus = aendernOderKonflikt(db, beitrag, felder);
  db.ereignis(von, 'beitrag-bearbeitet', `beitrag:${id}`, { felder: Object.keys(felder) });
  return aus;
}

/**
 * Holt alle geplanten Beitraege eines Inhalts zurueck in die Freigabe - wenn
 * nachtraeglich ein Bild Bedenken bekommt oder das Material verworfen wird
 * (etwa weil ein Kunde seine Zustimmung zurueckzieht). Der Publisher prueft
 * zwar selbst noch einmal; hier geschieht es sofort und sichtbar.
 */
export function holeGeplanteZurueck(db, inhaltId, grund, { von = null } = {}) {
  const zurueck = [];
  for (const b of db.beitraegeZuInhalt(inhaltId)) {
    if (b.status !== BEITRAG_STATUS.GEPLANT) continue;
    const geholt = db.transaktion(() => {
      if (!db.beitragAendernWennUnveraendert(b.id, b, { status: BEITRAG_STATUS.FREIGABE, fehler: grund })) return false;
      db.ereignis(von, 'beitrag-zurueckgeholt', `beitrag:${b.id}`, { grund });
      return true;
    });
    if (geholt) zurueck.push(b.id);
  }
  return zurueck;
}

/** Die Quellmedien, aus denen ein Beitrag gebaut wurde (fuer die Datenschutzpruefung). */
export function medienZuBeitrag(db, beitrag) {
  const ids = new Set((beitrag.medien ?? []).flatMap(m => m.quellen ?? []));
  const alle = db.medien(beitrag.inhalt_id);
  return ids.size ? alle.filter(m => ids.has(m.id)) : alle.filter(m => m.pruefung === 'ok' || m.pruefung === 'unsicher');
}
