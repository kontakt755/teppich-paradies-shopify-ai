/**
 * Kunden, Reiter "Muster packen" (#1572): offene, bezahlte Musterbestellungen als Umschlaege je
 * Empfaenger und Bestelltag (29.10.2026: Bestellungen desselben Kunden von verschiedenen Tagen sind
 * eigene Umschlaege, die Kopfzeile nennt die weiteren) in Packreihenfolge. Standard ist "Alle offenen"
 * (Inhaber 26.10.2026): jede Musterbestellung steht sofort hier, wartende mit Anmerkung "bestellt am …";
 * dazu Packbereit · Zu klären · Wartet · Gepackt.
 * Darunter filtert "Umschlag:" nach noch vorbereiten · vorbereitet · Muster schon drin (Inhaber 28.10.);
 * "noch vorbereiten" druckt die gezeigten Umschlaege in einem Lauf.
 * Die Suche findet ein Muster auch ueber Hersteller, Herstellerprodukt und Farbnummer (offeneSuche) -
 * in beiden Ansichten und auch in Bestellungen ausserhalb der Packliste (mit Grund, ohne Aktion).
 * Schon gepackte und versandte Bestellungen zaehlen dabei nicht mit, ein Klick zeigt sie (29.10.).
 * Neu etikettieren: je Muster "Aufkleber drucken"; "Alle da – gepackt, verschicken…" hakt in einem
 * Schritt ab und packt. Sind Aufkleber und Adresse gedruckt, steht der Umschlag fuer alle Geraete als
 * "Umschlag vorbereitet" in der Liste (#1718) - er wartet dann nur noch auf die Muster.
 * Gepackt heisst verschickt (Benutzer 06.11.2026): der Klick traegt "An Kunden raus" ein und bucht in
 * Shopify mit Versandmail. Davor fragt die Karte selbst nach (versandFrageHtml), ohne Browser-Dialog.
 * Je Muster: Bild genau dieser Farbe, Partnerladen, was auf dem Lieferantenmuster steht (vorher,
 * Farbnummer gross) und welcher Aufkleber darauf kommt (nachher). Abhaken speichert zentral;
 * bleibt ein Muster offen, geht der Kunde mit "Fehlt etwas" nach "Zu klären", bis "Fehlendes ist da".
 * "Nach Partnerladen" (mp=laden): Wareneingang sortieren - je Laden alle noch nicht eingelegten
 * Muster mit Ziel-Umschlag, Aufkleber und Haken direkt in der Zeile.
 * Porto folgt, wenn der Versandweg entschieden ist.
 * Im Shop gesperrte Muster (w-210) kommen nicht: rot, Umschlag unter "Zu klaeren", dazu "Kunde
 * informieren…" (muster-gesperrt.mjs, sendet nichts) und "Ohne dieses Muster weiter packen".
 * Meldet der Lieferant, dass es eine Farbe nicht als Muster gibt: "Kein Muster – im Shop sperren…" am Muster
 * sperrt nur diese Farbe; die Bestellung bleibt offen (Vorfall 05.11., gemischte Bestellung).
 * Ampel (06.11.2026, Regeln lib/ampel.mjs, gerechnet im Server): je Muster und je Umschlag Plakette und linker
 * Rand, rot haelt den Kunden auf (kommt nicht, Zuordnung/Adresse fehlt, beim Lieferanten ab 14 Tagen, seit 7 Tagen
 * nicht bestellt wie das To-do auf Heute, nie als verschickt eingetragen), gelb ist zu tun (beim Lieferanten ab
 * 7 Tagen, nicht bestellt, alles unter "Zu klären"). Die Reiter
 * nennen die Zahl der roten Umschlaege.
 * In beiden Ansichten steht oben fuer den Packer, welche Herstelleretiketten abkommen (PACKER_INFO).
 * Das A4-Begleitblatt kommt beim Aufkleber-und-Adresse-Druck automatisch mit (ein PDF je Klick), der Knopf blattKnopf
 * bleibt fuer den Nachdruck; Direktversand bekommt keins.
 */
import { state } from '../../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, plural, toast } from '../../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../../kern/api.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { oeffneEtikettenDruck } from '../../bausteine/etiketten-druck.mjs';
import { musterwegText } from '../../lib/musterweg.mjs';
import { STAND_TEXT, fertigEingelegt, aufkleberFuer, aufkleberFuerMuster, frueherGepackt, gepacktNichtVerschickt, umschlagMusterIds, handTreffer, musterNachLaden, nachhakEntwurf, nachhakbar, LAGER_LANGE_TAGE, KUNDE_FRAGEN_TAGE, offeneSuche, ohneMusterMoeglich, reiterVon, sammelliste,schneideliste, umschlagKennung } from '../../lib/muster-packen.mjs';
import { parseRoute } from '../../kern/router.mjs';
import { suchVerweis, suchwert } from '../../lib/suchverweis.mjs';
import { versandRueckmeldung } from '../../lib/versand.mjs';
import { textDialog } from '../../bausteine/text-dialog.mjs';
import { musterKurz, nochGewuenschtEntwurf } from '../../lib/muster-nachfassen.mjs';
import { oeffneGrossbriefVorbereitung } from './muster-grossbrief.mjs';
import { euro, portoRegel, portoWahl } from '../../lib/muster-grossbrief.mjs';
import { GESPERRT_GRUND, GESPERRT_KURZ, gesperrteNamen, oeffneKundeInformieren, versandErstattungHtml } from './muster-gesperrt.mjs';
import { packRotZaehlung } from '../../lib/ampel.mjs';
import { ampelPlakette, ampelRand, ausgelaufenPlakette, lagerPlakette } from '../../bausteine/ampel.mjs';
import { oeffneVersandDialog } from '../einkauf/versand.mjs';
import { kunden } from './gemeinsam.mjs';

let packOffen = null;
let packFehler = null;
let packFehlerStand = null;
let blattMeldung = null;
let packSpeichert = false;
// Ergebnis von "Mehrere Muster auf einmal" (04.12.2026): { posten, umschlaege } vom Server, bis zur naechsten Eingabe.
let zuordnung = null;
/**
 * Offene Rueckfrage vor dem Verschicken, je Umschlag: { pk, art }. art = alle (alle offenen Muster abhaken),
 * gepackt (alles schon abgehakt), restumfang (teilweise erstattet) oder verschickt (Altfall unter "Gepackt").
 * In der Karte statt window.confirm: der haeufigste Klick des Tages, am Handy, Esc bricht ab.
 */
let versandFrage = null;
/**
 * Sammelbestaetigung (09.12.2026): fertig eingelegte Umschlaege gehen gemeinsam zur Post. Abgewaehlte
 * Umschlaege merkt sich die Seite (Standard: alle gewaehlt); die Rueckfrage steht in der Sammelleiste.
 */
const sammelAbwahl = new Set();
let sammelFrage = false;
let letztesPackZiel = null;
let letzterPackModus = null;
let packGebunden = false;
// Handwahl der Kurzanleitung (null = Standard: am Handy zu, sonst offen) - ueberlebt stille Neuzeichnungen.
let hierOffen = null;
function bindePackOffen() {
  if (packGebunden) return;
  document.addEventListener('toggle', e => {
    if (e.target.matches?.('details.mp-hier')) hierOffen = e.target.open;
    if (e.target.matches?.('details[data-mp-kunde]')) {
      if (e.target.open) packOffen = e.target.dataset.mpKunde;
      else if (packOffen === e.target.dataset.mpKunde) packOffen = null;
    }
  }, true);
  // Esc bricht die Rueckfrage ab; ein offener Dialog (Grossbrief, Aufkleber) gehoert die Taste selbst.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !(versandFrage || sammelFrage) || document.querySelector('#dialogRoot')?.children.length) return;
    versandFrage = null;
    sammelFrage = false;
    render();
  });
  packGebunden = true;
}

const ENDPOINT = '/api/kunden/muster-packen';

// Info fuer den Packer (Inhaber 26.10.2026): Herstelleretiketten kommen ab, nur Vorwerk und JAB behalten ihres.
// Leise Zeile statt blauem Kasten (06.12.2026): bleibt sichtbar, faellt aber nicht vor den Karten auf.
const PACKER_INFO = '<p class="mp-packer-info small"><strong>Wichtig beim Packen:</strong> Herstelleretiketten von den Mustern entfernen – außer bei Vorwerk und JAB. Dort bleibt das Herstelleretikett dran.</p>';

// "Gedruckt" (Umschlag vorbereitet) steht seit 26.10. gemeinsam auf dem Server (#1718). Vorher merkte
// es sich nur der Browser des druckenden Geraets - diese Vermerke werden beim ersten Laden uebernommen.
const ALT_GEDRUCKT_SCHLUESSEL = 'tp-mp-gedruckt';
/** Gerade gedruckt, vom Server noch nicht bestaetigt: der naechste Schritt leuchtet trotzdem schon. */
const gedrucktHier = new Set();
const istGedruckt = k => !!k.gedruckt || gedrucktHier.has(k.packSchluessel);
const gedrucktText = g => `gedruckt ${fmtDateTime(g.zeit)}${g.von ? ` · ${g.von}` : ''}`;

/**
 * Druckvermerk speichern - nach einem vollstaendigen Druck oder fuer alte Geraetevermerke (`seit`).
 * Ohne eigenen Schreibriegel: der Druckdialog ist offen, gezeichnet wird erst nach dem Schliessen.
 */
async function vermerkeGedruckt(pks, { seit = {} } = {}) {
  if (istNurLesend() || !pks.length) return 0;
  for (const pk of pks) gedrucktHier.add(pk);
  let ok = 0;
  for (const pk of pks) {
    try {
      await orgSchreiben(ENDPOINT, { packSchluessel: pk, aktion: 'gedruckt', gedruckt: true, ...(seit[pk] ? { seit: seit[pk] } : {}) });
      ok++;
    } catch (err) {
      gedrucktHier.delete(pk);
      toast(`Gedruckt, aber nicht als vorbereitet vermerkt: ${err.message} – „Schon gedruckt“ wählen.`, 'warn');
    }
  }
  try {
    const neu = await fetchEinkauf(ENDPOINT);
    if (neu?.verfuegbar && !neu.fehler) { kunden.musterPacken = neu; for (const pk of pks) gedrucktHier.delete(pk); }
  } catch { /* bisheriger Stand bleibt sichtbar */ }
  if (!document.querySelector?.('.etk-dialog')) render();
  return ok;
}

/** Einmal je Seite: alte Druckvermerke dieses Browsers fuer noch offene Umschlaege uebernehmen. */
let altUebernommen = false;
async function alteVermerkeUebernehmen(d) {
  if (altUebernommen || !d?.verfuegbar || istNurLesend()) return;
  altUebernommen = true;
  let alt = null;
  try { alt = JSON.parse(localStorage.getItem(ALT_GEDRUCKT_SCHLUESSEL) || 'null'); } catch { return; }
  if (!alt || typeof alt !== 'object') return;
  const offen = new Set(d.kunden.filter(k => !k.gepackt && !k.gedruckt && !k.direktversand).map(k => k.packSchluessel));
  const pks = Object.keys(alt).filter(pk => offen.has(pk) && Number.isFinite(Number(alt[pk])));
  const ok = await vermerkeGedruckt(pks, { seit: Object.fromEntries(pks.map(pk => [pk, new Date(Number(alt[pk])).toISOString()])) });
  if (ok === pks.length) { try { localStorage.removeItem(ALT_GEDRUCKT_SCHLUESSEL); } catch { /* bleibt bis zum naechsten Laden */ } }
  if (ok) toast(`${plural(ok, 'Umschlag', 'Umschläge')} von diesem Gerät als vorbereitet übernommen`);
}

/** Zuletzt im Reiter "Muster kommt an" eingelegt: Rueckmeldung, wohin es kam und was noch fehlt. */
let handMeldung = null;

// Die Suche oben (Palette) wartet auf denselben Abruf, damit beide Leisten denselben Stand durchsuchen.
let packAbruf = null;
export function ensureMusterPacken() {
  if (kunden.musterPacken) return Promise.resolve(kunden.musterPacken);
  if (kunden.loadingMusterPacken) return packAbruf;
  kunden.loadingMusterPacken = true;
  packAbruf = fetchEinkauf(ENDPOINT).then(d => {
    kunden.musterPacken = d; kunden.loadingMusterPacken = false; packAbruf = null;
    // Einkauf "Je Auftrag" rechnet "Muster verschicken" mit demselben Packstand (Packbereit).
    if (['kunden', 'heute', 'einkauf'].includes(state.route.view)) render();
    void alteVermerkeUebernehmen(d);
    return d;
  });
  return packAbruf;
}

/** Zahl am Reiter: alle offenen Umschlaege (packbereit, zu klaeren, wartend), ohne Gepacktes. */
export function musterPackenOffen() {
  const d = kunden.musterPacken;
  return d?.verfuegbar ? (d.offen ?? 0) : 0;
}

const gesperrtText = m => GESPERRT_KURZ[m.gesperrt.imShop ? 'imShop' : 'gemeldet'];

/**
 * "bestellt am 24.10. (automatisch)" - ohne belegtes Datum bleibt es beim Standtext. `mitPlakette`: die
 * Ampel-Plakette davor sagt schon "Kommt nicht" bzw. "Nicht bestellt", der Text nur noch die Einzelheit.
 */
const datumKurz = iso => fmtDate(iso).slice(0, 6);
/** Versandweg hinter "beim Lieferanten bestellt": belegt, ungeklaert - und "bestellt" getrennt von "vom Hersteller verschickt". */
function wegSuffix(m) {
  if (m.weg === 'hersteller_kunde') return ` · ${musterwegText({ weg: m.weg, wort: m.wegWort, versand: m.herstellerVersand, verschicktAm: m.herstellerVerschicktAm }, datumKurz)}`;
  if (m.weg === 'hersteller_uns') return ' · kommt zu uns – wir verschicken';
  if (m.weg === 'ungeklaert') return ' · Versandweg ungeklärt';
  return '';
}

/** Noch nicht bestellt: wohin es gehen soll (Stamm-Lieferziel des Lieferanten) - ein Plan, kein Beleg. */
function planText(m) {
  const wer = m.lieferant || 'Der Lieferant';
  if (m.wegVorschlag === 'hersteller_kunde') return `${wer} schickt direkt an den Kunden`;
  if (m.wegVorschlag === 'hersteller_uns') return `bei ${m.lieferant || 'dem Lieferanten'} bestellen, kommt zu uns`;
  return '';
}

/** "✂ Von der Rolle schneiden" - die eine Kennzeichnung fuer Restposten-Muster, in jeder Ansicht gleich. */
const rolleText = rolle => `✂ Von der Rolle schneiden${rolle ? ` · Rolle ${rolle}` : ''}`;
const rolleStempel = rolle => `<span class="mp-stempel mp-stempel-rolle">${esc(rolleText(rolle))}</span>`;
const schneidbar = m => m.stand === 'zuschneiden' && !m.abgehakt && !m.gesperrt;

function standText(m, { mitPlakette = false } = {}) {
  if (m.gesperrt) return mitPlakette ? GESPERRT_GRUND[m.gesperrt.imShop ? 'imShop' : 'gemeldet'] : gesperrtText(m);
  // Die Kennzeichnung "Von der Rolle schneiden" steht gross am Muster - hier kein zweiter Satz.
  if (m.stand === 'zuschneiden') return m.abgehakt ? 'von der Rolle geschnitten' : 'Restposten – hängt bei uns im Laden';
  const plan = m.stand === 'offen' ? planText(m) : '';
  if (m.stand === 'offen' && mitPlakette) return [plan, m.automatikGrund].filter(Boolean).join(' · ');
  if (m.automatikGrund) return `${STAND_TEXT.offen}: ${[plan, m.automatikGrund].filter(Boolean).join(' · ')}`;
  if (plan) return `${STAND_TEXT.offen} – ${plan}`;
  // Lagermuster: Ort gleich dazu, damit der Packer weiss, wo er greift.
  if (m.stand === 'lager') return `${STAND_TEXT.lager}${m.lagerOrt ? ` – Fach ${m.lagerOrt}` : ''}`;
  if (m.stand !== 'bestellt' || !m.bestelltAm) return STAND_TEXT[m.stand] || '';
  return `beim Lieferanten bestellt am ${datumKurz(m.bestelltAm)}${m.automatisch ? ' (automatisch)' : ''}${wegSuffix(m)}`;
}

/**
 * Kopfzeile der zugeklappten Karte: " · davon 1 Nachbestellung am 05.11." (Wunsch 06.11.) - nachtraeglich
 * hinzugefuegte Muster kommen spaeter als der Rest, das soll man sehen, ohne die Karte zu oeffnen.
 */
function nachbestelltKopf(k) {
  const daten = [...new Set(k.muster.filter(m => m.nachbestelltAm).map(m => datumKurz(m.nachbestelltAm)))];
  const anzahl = k.muster.filter(m => m.nachbestelltAm).length;
  if (!anzahl) return '';
  return ` · <strong class="mp-nachbestellt">davon ${anzahl === 1 ? '1 Nachbestellung' : `${anzahl} Nachbestellungen`} am ${esc(daten.join(', '))}</strong>`;
}

/** "Di., 20.10." - mit Wochentag und in Berlin, wie die Wartetage (#1754). */
const tagDatum = iso => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
const gueltig = iso => !!iso && !Number.isNaN(new Date(iso).getTime());

/** Muster, die noch nicht im Haus sind, und die belegten Daten ihrer Bestellung beim Lieferanten. */
function nochNichtDa(k) {
  const nichtDa = k.muster.filter(m => !m.abgehakt && !['da', 'lager', 'zuschneiden'].includes(m.stand));
  const bestellt = nichtDa.filter(m => m.stand === 'bestellt');
  return { nichtDa, bestellt, isos: bestellt.map(m => m.bestelltAm).filter(gueltig).sort() };
}

/** " am 24.10." oder " zwischen 22.10. und 24.10." - leer ohne belegtes Datum. */
function wannText(isos, format) {
  if (!isos.length) return '';
  const erst = format(isos[0]), letzt = format(isos.at(-1));
  return erst === letzt ? ` am ${erst}` : ` zwischen ${erst} und ${letzt}`;
}

/** Anmerkung fuer einen wartenden Umschlag: was fehlt noch, seit wann bestellt, wie geht es weiter. */
function warteAnmerkung(k) {
  const { nichtDa, bestellt, isos } = nochNichtDa(k);
  if (!nichtDa.length) return '';
  // Ruhiger Umschlag (Ampel ohne Befund): nur Auskunft, kein Bernstein - die Farbe gehoert der Ampel.
  const ton = k.ampel && !k.ampel.stufe ? 'notice' : 'notice warn';
  const wann = wannText(isos, datumKurz);
  const auto = bestellt.filter(m => m.automatisch).length;
  const wie = !bestellt.length ? '' : auto === bestellt.length ? ', automatisch per Mail' : auto ? ', teils automatisch per Mail' : '';
  const ohne = nichtDa.length - bestellt.length;
  return `<p class="${ton} mp-anmerkung"><strong>Noch nicht da:</strong> ${nichtDa.length} von ${plural(k.muster.length, 'Muster', 'Mustern')}.`
    + `${bestellt.length ? ` Beim Lieferanten bestellt${wann}${wie}.` : ''}`
    + `${ohne ? ` ${plural(ohne, 'Muster ist', 'Muster sind')} noch nicht bestellt – unter „Bestellen“ prüfen.` : ''}`
    + ' Kommt ein Muster an: abhaken. Sind alle abgehakt, ist der Umschlag packbereit.</p>';
}

/**
 * Kopfzeile rechts, ohne Aufklappen (Inhaber 28.10.: "an welchem Datum bestellt wurde"): Bestelldatum
 * samt Wartezeit, bei mehreren Bestellungen die erste. Dazu auf jeder Karte, wann beim Lieferanten
 * bestellt wurde, sobald das belegt ist - auch wenn die Muster schon da sind (29.10.: "steht nicht ueberall").
 */
/**
 * Kopfzeile, ohne Aufklappen (Inhaber 29.10.: "wichtig ist immer zu sehen, ob wir es schon hier haben oder
 * ob es bestellt wurde"): was schon im Haus ist - im Umschlag oder angekommen. Das Musterlager sagt der
 * Stempel darueber (lagerStempel).
 * Was beim Lieferanten bestellt ist, steht in der Zeile darunter.
 */
function hierHtml(k) {
  if (k.bereich === 'gepackt') return '';
  const drin = k.muster.filter(m => m.abgehakt).length;
  const da = k.muster.filter(m => !m.abgehakt && m.stand === 'da').length;
  const offeneMuster = k.muster.filter(m => !m.abgehakt && m.stand === 'offen' && !m.gesperrt);
  const offen = offeneMuster.length;
  const gruende = [...new Set(offeneMuster.map(m => m.automatikGrund).filter(Boolean))];
  const teile = [
    drin ? `${drin} im Umschlag` : '',
    da ? `${da} angekommen` : '',
  ].filter(Boolean);
  // "n Muster kommen nicht" steht auf der Plakette darueber (Ampel); die Farbe traegt nur sie.
  // Liegt nur etwas im Umschlag, sagt das schon die Plakette links ("5 von 6 Mustern schon im Umschlag").
  const nurUmschlag = drin && teile.length === 1;
  return `${teile.length && !nurUmschlag ? `<span class="small mp-hier-da">${esc(`Liegt hier: ${teile.join(' · ')}`)}</span>` : ''}`
    + `${offen ? `<span class="small mp-hier-offen">${esc(`${plural(offen, 'Muster', 'Muster')} noch nicht bestellt${gruende.length ? `: ${gruende.join('; ')}` : ''}`)}</span>` : ''}`;
}

/** Kopfzeile (26.11.): welche Muster noch kommen muessen, ohne Aufklappen. Lager und Gesperrtes sagen Stempel bzw. Plakette. */
function fehltHtml(k) {
  if (k.bereich === 'gepackt') return '';
  const offen = k.muster.filter(m => !m.abgehakt && !m.gesperrt && !m.lagerMoeglich && ['bestellt', 'offen'].includes(m.stand));
  // Was der Hersteller bestaetigt direkt an den Kunden verschickt hat, fehlt nicht.
  const unterwegs = m => m.direkt && m.herstellerVersand === 'verschickt';
  const name = m => `${(m.etikett?.serie ? `${m.etikett.serie} ${m.etikett.farbe || ''}` : `${kurzName(m.bestellt.titel).replace(/^Muster:?\s+/, '')} ${m.bestellt.farbe || ''}`).trim()}`;
  const zeile = (wort, liste) => {
    if (!liste.length) return '';
    const rest = liste.length > 3 ? ` · +${liste.length - 3} weitere` : '';
    // Je Lieferant einmal nennen, nicht hinter jedem Muster.
    const je = new Map();
    for (const m of liste.slice(0, 3)) je.set(m.lieferant || '', [...(je.get(m.lieferant || '') || []), name(m)]);
    const text = [...je].map(([lieferant, namen]) => `${namen.join(' · ')}${lieferant ? ` – ${lieferant}` : ''}`).join('; ');
    return `<span class="small mp-fehlt-liste">${esc(`${wort}: ${text}${rest}`)}</span>`;
  };
  // Seit mehr als 7 Tagen ohne Versandmeldung (Ampel 'versandmeldung', 07.12.2026): die Zeile sagt, was zu tun ist.
  const nachfragen = k.direktversand && offen.some(m => m.ampel?.grund === 'versandmeldung');
  return zeile(k.direktversand ? (nachfragen ? 'Beim Hersteller nachfragen' : 'Versand noch nicht bestätigt') : 'Fehlt', offen.filter(m => !unterwegs(m)))
    + zeile('Vom Hersteller verschickt', offen.filter(unterwegs));
}

/** Entwurf an den Kunden: nennt, was bei uns liegt und was noch fehlt; Lieferanten kommen nicht vor. */
function oeffneKundeFragen(k) {
  const offen = k.muster.filter(m => !m.abgehakt && !m.gesperrt);
  const da = offen.filter(m => m.stand === 'lager' || m.stand === 'da' || m.lagerMoeglich);
  const namen = liste => musterKurz(liste.map(m => ({ istMuster: true, titel: m.bestellt.titel, farbe: m.bestellt.farbe })));
  const entwurf = nochGewuenschtEntwurf({
    kundenname: k.name, absender: state.session?.benutzer?.name || null, bestellnummern: k.bestellungen.map(b => b.orderName), seit: k.seit,
    daVorhanden: namen(da), fehlend: namen(offen.filter(m => !da.includes(m))),
  });
  textDialog({
    titel: `Kunde fragen · ${k.name}`, an: k.email || '', betreff: entwurf.betreff, text: entwurf.text, bearbeitbar: true,
    nachher: `<p class="small muted">Das Muster im Lager bleibt, wo es liegt, bis der Kunde antwortet. Antwortet er nicht, entscheidet das Team, ob die Bestellung geschlossen wird.${k.gefragt ? ` Zuletzt gefragt: ${esc(gueltig(k.gefragt.zeit) ? tagKurz(k.gefragt.zeit) : '?')}${k.gefragt.von ? `, ${esc(k.gefragt.von)}` : ''}.` : ''}</p>
      <p><button type="button" class="btn btn-primary" data-mp-gefragt-ja>Kunde ist gefragt – vermerken</button> <span class="small muted">Erst klicken, wenn die Mail wirklich weg ist.</span></p>`,
  });
  document.querySelector('#dialogRoot [data-mp-gefragt-ja]')?.addEventListener('click', ev => {
    ev.currentTarget.disabled = true;
    document.getElementById('dialogRoot').innerHTML = '';
    schreiben({ packSchluessel: k.packSchluessel, aktion: 'gefragt', gefragt: true }, 'Vermerkt: Kunde gefragt');
  });
}

/** Je Lieferant mit zu lange offenen Mustern ein Knopf: oeffnet den Mail-Entwurf, gesendet wird von Hand. */
function nachhakKnoepfe(k, lesend) {
  if (lesend || k.bereich === 'gepackt') return '';
  const je = new Map(k.muster.filter(nachhakbar).map(m => [m.lieferantId, m.lieferant || `Lieferant ${m.lieferantId}`]));
  return [...je].map(([id, name]) => `<button type="button" class="btn btn-sm" data-mp-nachhaken="${esc(id)}">${esc(`Bei ${name} nachhaken…`)}</button>`).join('');
}

/**
 * "Kunde fragen, ob er die Muster noch moechte": bei sehr alten Bestellungen (21 Tage; mit Muster im Lager schon
 * ab 14). Oeffnet nur den Entwurf - ohne E-Mail-Adresse bleibt Kopieren.
 */
const kundeFragenMoeglich = k => k.bereich !== 'gepackt' && (k.wartetTage >= KUNDE_FRAGEN_TAGE || (k.wartetTage >= LAGER_LANGE_TAGE && imLagerOffen(k).length > 0));
function kundeFragenKnopf(k, lesend) {
  if (lesend || !kundeFragenMoeglich(k)) return '';
  const pk = esc(k.packSchluessel);
  return `<button type="button" class="btn btn-sm${k.gefragt ? ' btn-ghost' : ''}" data-mp-kundefragen="${pk}" title="Öffnet nur einen Textvorschlag – gesendet wird hier nichts">${k.gefragt ? 'Kunde nochmals fragen…' : 'Kunde fragen, ob er die Muster noch möchte…'}</button>`
    + (k.gefragt ? `<button type="button" class="btn btn-sm btn-ghost" data-mp-gefragt-weg="${pk}">Vermerk „Kunde gefragt“ zurücknehmen</button>` : '');
}

/** Plaketten-Gruende, deren Wort schon eine Tageszahl traegt ("Überfällig · 17 Tage beim Lieferanten", "Hängt · 3 Werktage"). */
const PLAKETTE_MIT_TAGEN = new Set(['ueberfaellig', 'nachhaken', 'haengt', 'liegt', 'versandmeldung']);
const tagKurz = iso => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });

/**
 * Datum und Wartezeit des Kunden, neutral: ob das Warten ein Problem ist, sagt die Ampel des Umschlags
 * (beim Lieferanten 7/14 Tage, lib/ampel.mjs). Die eigene Bernstein-Schwelle ab 2 Tagen (#1572) faerbte am
 * 06.11. 16 von 18 Umschlaegen - Farbe sagte dort nichts mehr.
 * Eine Tageszahl je Karte (#1996, 06.11.2026): zaehlt die Plakette schon Tage (beim Lieferanten), steht hier
 * nur das Datum "Kunde bestellt 19.10." - vorher stand "Überfällig · 17 Tage" neben "wartet seit 18 Tagen".
 */
function datumHtml(k) {
  const tage = k.wartetTage;
  const mehrere = k.bestellungen.length > 1;
  const zeile = gueltig(k.seit) && PLAKETTE_MIT_TAGEN.has(k.ampel?.grund)
    ? `Kunde bestellt ${tagKurz(k.seit)}${mehrere ? ` (erste von ${k.bestellungen.length})` : ''}`
    : [gueltig(k.seit) ? `${mehrere ? 'erste Bestellung' : 'bestellt'} am ${tagDatum(k.seit)}` : '',
      tage === null ? '' : tage === 0 ? 'seit heute' : `wartet seit ${plural(tage, 'Tag', 'Tagen')}`].filter(Boolean).join(' · ');
  const beimLieferanten = k.muster.map(m => m.bestelltAm).filter(gueltig).sort();
  return `${zeile ? `<span class="small muted">${esc(zeile)}</span>` : ''}`
    + hierHtml(k)
    + fehltHtml(k)
    + `${beimLieferanten.length ?`<span class="small muted">${esc(`beim Lieferanten bestellt${wannText(beimLieferanten, tagDatum)}`)}</span>` : ''}`;
}

/** Aufgeklappt bei mehreren Bestellungen in einem Umschlag: das Datum jeder einzelnen. */
function bestelldatenHtml(k) {
  if (k.bestellungen.length < 2 || !k.bestellungen.some(b => gueltig(b.datum))) return '';
  return `<p class="small muted mp-bestelldaten">${k.bestellungen.map(b => esc(`${b.orderName} bestellt am ${gueltig(b.datum) ? tagDatum(b.datum) : 'unbekannt'}`)).join(' · ')}</p>`;
}

const adresseText = a => [a?.strasse, [a?.plz, a?.ort].filter(Boolean).join(' ')].filter(v => v && v !== '–').join(', ');

const BEREICH_TEXT = Object.freeze({ schneiden: 'von der Rolle schneiden', packen: 'packbereit', warten: 'wartet auf Ware', klaeren: 'zu klären', direkt: 'kommt vom Hersteller', gepackt: 'gepackt' });

/**
 * Weitere Umschlaege desselben Empfaengers (andere Bestelltage, Rueckmeldung 29.10.): ohne
 * Aufklappen sichtbar, mit Bestelldatum und Stand - damit niemand die Bestellungen verwechselt und sieht,
 * ob der andere Umschlag gleich mitgehen kann.
 */
function weitereHtml(k) {
  const weitere = k.weitere || [];
  if (!weitere.length) return '';
  const eintrag = w => `<a href="#/kunden?tab=muster&amp;umschlag=${encodeURIComponent(w.packSchluessel)}">${esc(w.bestellungen.join(' / '))}</a>`
    + ` (${[gueltig(w.seit) ? `bestellt am ${tagDatum(w.seit)}` : '', BEREICH_TEXT[w.bereich] || ''].filter(Boolean).map(esc).join(', ')})`;
  return `<div class="small mp-weitere">${weitere.length === 1 ? 'Weiterer Umschlag für diesen Empfänger' : `${weitere.length} weitere Umschläge für diesen Empfänger`}: ${weitere.map(eintrag).join(' · ')}</div>`;
}

/**
 * Rote Umschlaege im Reiter, als Plakette unter der Zahl: "Wartet auf Ware 13 · × 2 überfällig". Nicht bei
 * "Alle offenen" (die Summe stuende sonst zweimal da) und "Erledigt". Sind alle rot (Gepackt: immer),
 * steht nur das Wort - die Zahl steht schon daneben.
 */
function rotImReiter(liste, bereich) {
  if (!['schneiden', 'packen', 'klaeren', 'warten', 'direkt', 'gepackt'].includes(bereich)) return '';
  const imReiter = liste.filter(k => reiterVon(k) === bereich);
  const { n, wort } = packRotZaehlung(imReiter);
  return n ? `<span class="mp-filterampel">${ampelPlakette('rot', n === imReiter.length ? wort : `${n} ${wort}`)}</span>` : '';
}

/** Ein Umschlag, in dem schon Muster liegen: angefangene Arbeit, die nicht untergehen darf (Inhaber 26.10.). */
const angefangen = k => k.bereich !== 'gepackt' && k.muster.some(m => m.abgehakt);

/**
 * Muster eines Umschlags, die noch ins Kuvert muessen und im eigenen Musterlager liegen: von dort zugeteilt
 * oder beim Lieferanten bestellt, aber frei im Lager. Gesperrte zaehlen nicht (die Zeile zeigt "kommt nicht").
 */
const imLagerOffen = k => k.bereich === 'gepackt' ? [] : k.muster.filter(m => !m.abgehakt && !m.gesperrt && (m.stand === 'lager' || m.lagerMoeglich));

/** Stempel in der Kopfzeile (26.11.): ohne Aufklappen sehen, was nicht mehr vom Lieferanten kommen muss. */
function lagerStempel(k) {
  const lager = imLagerOffen(k);
  if (!lager.length) return '';
  const n = k.muster.length;
  const orte = [...new Set(lager.map(m => (m.stand === 'lager' ? m.lagerOrt : m.lagerMoeglich.ort)).filter(Boolean))];
  const was = lager.length < n ? `${lager.length} von ${n} Mustern bereits im Lager` : n === 1 ? 'Muster bereits im Lager' : `Alle ${n} Muster bereits im Lager`;
  return `<span class="mp-stempel mp-stempel-lager">✓ ${esc(`${was}${orte.length ? ` – Fach ${orte.join(', ')}` : ''}`)}</span>`;
}

const GRUPPEN_TITEL = { packen: 'Packbereit', lager: 'Muster schon im Lager', rest: 'Wartet auf Ware oder Klärung' };
const gruppeAnzeige = g => (g === 'packen' || g === 'lager' ? g : 'rest');

/** Gruppen der Gesamtliste in der gezeigten Reihenfolge mit Anzahl; null, wenn nur eine Gruppe vorkommt. */
function gruppenListe(liste, gruppeVon) {
  const zahl = new Map();
  for (const k of liste) { const g = gruppeAnzeige(gruppeVon(k)); zahl.set(g, (zahl.get(g) || 0) + 1); }
  return zahl.size > 1 ? { gruppeVon, zahl } : null;
}

/** Ueberschrift vor dem ersten Umschlag einer neuen Gruppe. */
function gruppenKopf(k, i, liste, gruppen) {
  if (!gruppen) return '';
  const g = gruppeAnzeige(gruppen.gruppeVon(k));
  if (i > 0 && gruppeAnzeige(gruppen.gruppeVon(liste[i - 1])) === g) return '';
  return `<h3 class="mp-gruppe mp-gruppe-${g}">${esc(GRUPPEN_TITEL[g])} <span class="mp-gruppenzahl">${gruppen.zahl.get(g)}</span></h3>`;
}

/** Antwort-Frist nach "Kunde gefragt": danach sagt die Kopfzeile, dass es Zeit ist zu entscheiden. */
export const ANTWORT_TAGE = 7;
function gefragtStempel(k) {
  if (!k.gefragt || k.bereich === 'gepackt') return '';
  const tage = gueltig(k.gefragt.zeit) ? Math.floor((Date.now() - Date.parse(k.gefragt.zeit)) / 86400000) : 0;
  const wer = k.gefragt.von ? `, ${k.gefragt.von}` : '';
  const stand = tage >= ANTWORT_TAGE ? ` – seit ${plural(tage, 'Tag', 'Tagen')} keine Antwort` : ' – wartet auf Antwort';
  return `<span class="mp-stempel mp-stempel-gefragt${tage >= ANTWORT_TAGE ? ' mp-stempel-lange' : ''}">${esc(`Kunde gefragt am ${gueltig(k.gefragt.zeit) ? tagKurz(k.gefragt.zeit) : '?'}${wer}${stand}`)}</span>`;
}

/**
 * Liegt schon ein Muster im Lager, der Kunde wartet aber seit mehr als 14 Tagen (Inhaber 15.12.2026: so alte
 * Bestellungen wollen die Kunden oft nicht mehr): die Zeile sagt, was zu tun ist - verschicken, was da ist,
 * und fuer den Rest dem Kunden Bescheid geben (Ablauf 30.11.: gepackte Muster buchen, fehlendes schliessen + Mail).
 */
function lagerLangeHinweis(k) {
  if (!imLagerOffen(k).length || !(k.wartetTage >= LAGER_LANGE_TAGE)) return '';
  const fehlt = k.muster.length > imLagerOffen(k).length;
  return `<span class="mp-stempel mp-stempel-lange">${esc(`Kunde wartet seit ${plural(k.wartetTage, 'Tag', 'Tagen')}: Muster aus dem Lager jetzt verschicken${fehlt ? ', beim Rest dem Kunden Bescheid geben' : ''}`)}</span>`;
}

/**
 * Filter "Umschlag:" (Inhaber 28.10.). "Noch vorbereiten" sind genau die Karten, bei denen Schritt 1
 * "Bestellung drucken" leuchtet - ein Haken zaehlt dort schon als gedruckt. Die Chips schliessen sich
 * nicht aus: ein vorbereiteter Umschlag kann auch schon Muster enthalten.
 */
const UMSCHLAG = [['', 'alle'], ['vorbereiten', 'noch vorbereiten'], ['vorbereitet', 'vorbereitet'], ['drin', 'Muster schon drin'], ['lager', 'bereits im Lager']];
const UMSCHLAG_PASST = { vorbereiten: k => !k.direktversand && !istGedruckt(k) && !angefangen(k), vorbereitet: istGedruckt, drin: angefangen, lager: k => imLagerOffen(k).length > 0 };
const UMSCHLAG_LEER = {
  vorbereiten: 'Alle Umschläge in dieser Liste sind vorbereitet.',
  vorbereitet: 'In dieser Liste ist noch kein Umschlag vorbereitet.',
  drin: 'In dieser Liste liegen noch in keinem Umschlag Muster.',
  lager: 'Für diese Liste liegt kein Muster im Musterlager.',
};

/**
 * Was zu einem Umschlag schon auf dem Packtisch liegt: der vorbereitete Umschlag (Aufkleber gedruckt) und
 * Muster, die schon drin sind. Steht in der Kopfzeile, also ohne Aufklappen sichtbar; Muster im Umschlag
 * sind offene Arbeit (Bernstein), der vorbereitete Umschlag nur ein Stand (neutral, aber kraeftig).
 */
function stempelHtml(k) {
  if (k.bereich === 'gepackt') return '';
  const drin = k.muster.filter(m => m.abgehakt).length, n = k.muster.length;
  const schnitt = k.muster.filter(schneidbar);
  const rollen = [...new Set(schnitt.map(m => m.rolle).filter(Boolean))].join(', ');
  const teile = [
    schnitt.length ? `<span class="mp-stempel mp-stempel-rolle">${esc(`✂ ${schnitt.length < n || n > 1 ? `${schnitt.length} von ${n} Mustern` : 'Muster'} von der Rolle schneiden${rollen ? ` · ${rollen}` : ''}`)}</span>` : '',
    lagerStempel(k),
    lagerLangeHinweis(k),
    gefragtStempel(k),
    k.gedruckt ? `<span class="mp-stempel">Umschlag vorbereitet · ${esc(datumKurz(k.gedruckt.zeit))}</span>` : '',
    drin ? `<span class="mp-stempel mp-stempel-drin${drin < n ? ' mp-stempel-teil' : ''}">${drin < n ? `${drin} von ${n} Mustern schon im Umschlag` : n === 1 ? 'Muster liegt im Umschlag' : `Alle ${n} Muster im Umschlag`}</span>` : '',
  ].filter(Boolean);
  return teile.length ? `<div class="mp-stempelzeile">${teile.join('')}</div>` : '';
}

/** Farbnummer vom Lieferantenmuster; widersprechen sich die Lexikonangaben, deutlich "pruefen" statt raten. */
function farbNrHtml(v) {
  if (v.farbnummer) return `<span class="mp-farbnr">Farbnr. ${esc(v.farbnummer)}</span>`;
  return v.unklar ? '<span class="mp-achtung">Farbnummer unklar – prüfen</span>' : '<span class="small muted">keine Farbnummer hinterlegt</span>';
}

/** Kurzname fuer Listen: "Teppichboden Tempra 400cm Sprint 027" -> "Tempra Sprint 027" (Breite und Warengruppe sagen am Packtisch nichts). */
const kurzName = n => String(n ?? '').replace(/^Teppichboden\s+/i, '').replace(/\s*\b\d{3}\s?cm\b/gi, '').replace(/\s+/g, ' ').trim();

function bildHtml(m, { gross = false } = {}) {
  return m.bild
    ? `<img class="mp-bild${gross ? ' mp-bild-gross' : ''}" src="${esc(`${m.bild}${m.bild.includes('?') ? '&' : '?'}width=${gross ? 320 : 160}`)}" alt="" loading="lazy" width="${gross ? 140 : 72}" height="${gross ? 140 : 72}">`
    : '<span class="mp-bild mp-bild-leer small">kein Farbbild</span>';
}

/** Ausgelaufen nach der Bestellung: ohne Aufkleber braucht das Muster die Farbe von Hand, sonst erkennt der Kunde es nicht. */
const ohneAufkleberHtml = m => `<span class="mp-ohne-aufkleber">Keiner – von Hand aufs Muster schreiben: <strong>${esc(m.bestellt.farbe || m.bestellt.titel)}</strong></span>`;

/** Nur dieses Muster neu etikettieren - druckt nichts ohne den Druckdialog und schreibt nichts. */
function druckEinzelnHtml(m, { nachdrucken = false } = {}) {
  if (m.fehlt.length || m.ohneAufkleber) return '';
  return `<button type="button" class="btn btn-sm${nachdrucken ? ' btn-ghost' : ''} mp-druck1" data-mp-drucken-muster="${esc(m.lineItemId)}">${nachdrucken ? 'Nur diesen nachdrucken' : 'Aufkleber drucken'}${m.anzahl > 1 ? ` (${m.anzahl})` : ''}</button>`;
}

function hakenHtml(m, lesend) {
  const e = m.etikett || {};
  const name = m.vorher?.produktname || m.vorher?.kollektion || m.bestellt.titel;
  return `<label class="mp-haken"><input type="checkbox" data-mp-haken="${esc(m.lineItemId)}"${m.abgehakt ? ' checked' : ''}${lesend ? ' disabled' : ''}><span class="visually-hidden">${esc(`${e.serie || name} ${e.farbe || ''} überklebt und eingelegt`)}</span></label>`;
}

/** Nur was noch kommen soll: ein Muster, das hier liegt oder schon gesperrt ist, braucht keine Sperre. Ohne Zuordnung fehlt die Artikelnummer. */
const sperrbar = m => !m.gesperrt && !m.abgehakt && !m.fehlt.length && !['da', 'lager'].includes(m.stand);

function zeileHtml(m, mehrereBestellungen, { lesend, fehltHervor = false, treffer = false, ohneMoeglich = false, direktUmschlag = false } = {}) {
  const e = m.etikett || {};
  const v = m.vorher || {};
  // Der Produktname steht so auf dem Lieferantenetikett; die Kollektion nur, wenn er fehlt.
  const name = v.produktname || v.kollektion || m.bestellt.titel;
  // Als fehlend gemeldet, laut Bestand aber da: nicht "fehlt · angekommen" (Widerspruch), sondern
  // sagen, was zu tun ist (Rundgang 26.10.).
  const imRegal = fehltHervor && m.stand === 'da';
  // Ampel je Muster (lib/ampel.mjs, packMusterAmpel): Plakette vorn in der Standzeile, Rand links an der Zeile.
  // Ohne `ampel` (aelterer Datenstand) bleibt es bei den bisherigen Textfarben.
  const ampel = m.ampel?.stufe ? m.ampel : null;
  const plakette = ampel ? `${ampelPlakette(ampel.stufe, ampel.wort, { titel: ampel.titel })} ` : '';
  const stand = imRegal ? 'laut Bestand da – im Regal suchen' : standText(m, { mitPlakette: !!ampel });
  const link = v.url ? ` · <a href="${esc(v.url)}" target="_blank" rel="noopener">Lieferantenseite</a>` : '';
  const haken = !!m.abgehakt;
  const insLagerKnopf = lesend ? '' : `<button type="button" class="btn btn-sm btn-ghost mp-druck1" data-mp-inslager="${esc(m.lineItemId)}" title="Ein Muster ist übrig: mit Stückzahl ins Musterlager aufnehmen">Ins Lager aufnehmen…</button>`;
  // Liegt schon im Haus: gross am Muster, nicht nur klein im Kopf des Umschlags (Benutzer 12.11.).
  const lagerStand = m.stand === 'lager' && !m.gesperrt;
  const imLager = lagerStand ? { ort: m.lagerOrt || '' } : !m.gesperrt && !m.abgehakt && m.lagerMoeglich ? { ort: m.lagerMoeglich.ort || '', zusatz: m.stand === 'zuschneiden' ? 'nicht neu schneiden' : 'nicht auf den Lieferanten warten' } : null;
  const schnitt = schneidbar(m) && !m.lagerMoeglich;
  return `<li class="mp-zeile${haken ? ' mp-ab' : ''}${fehltHervor ? ' mp-fehlend' : ''}${treffer ? ' mp-treffer' : ''}${ampelRand(ampel?.stufe)}">
    ${direktUmschlag ? '<span aria-hidden="true"></span>' : hakenHtml(m, lesend)}
    ${bildHtml(m)}
    <div class="mp-vorher">
      ${schnitt ? rolleStempel(m.rolle) : ''}
      <span class="mp-etikett">${m.restposten ? 'An der Rolle' : `Auf dem Muster${m.lieferant ? ` · <span class="mp-laden">${esc(m.lieferant)}</span>` : ''}`}${treffer ? ' · <strong class="mp-treffertext">passt zur Suche</strong>' : ''}</span>
      <span>${esc(name)}</span>
      ${m.restposten && m.bestellt.farbe && !name.includes(m.bestellt.farbe) ? `<span>${esc(m.bestellt.farbe)}</span>` : ''}
      ${m.restposten && !v.farbnummer ? '' : farbNrHtml(v)}
      ${m.ausgelaufen ? `<span>${ausgelaufenPlakette()} <span class="small">nicht mehr im Shop, deshalb kein Aufkleber</span></span>` : ''}
      ${m.verwechselbar ? '<span class="mp-achtung">Ähnliches Muster im selben Umschlag – Farbnummer prüfen</span>' : ''}
    </div>
    <div class="mp-pfeil" aria-hidden="true">→</div>
    <div class="mp-nachher">${direktUmschlag ? '<span class="mp-etikett">Bei uns</span><span>Nichts zu packen – der Hersteller verschickt</span>' : `<span class="mp-etikett">Unser Aufkleber</span>${m.fehlt.length
      ? `<span class="${ampel ? 'mp-ohne-aufkleber' : 'mp-fehlt'}">${ampel ? 'Kein eindeutiger Aufkleber für' : 'Zuordnung fehlt:'} ${esc(m.bestellt.titel)}${m.bestellt.farbe ? ` – ${esc(m.bestellt.farbe)}` : ''}</span>`
      : m.ohneAufkleber ? `${ohneAufkleberHtml(m)}${insLagerKnopf}`
      : `<span><strong>${esc(e.serie)}</strong> · ${esc(e.farbe)}</span><span class="mp-sku">${esc(e.sku)}</span>${druckEinzelnHtml(m, { nachdrucken: true })}${insLagerKnopf}`}`}</div>
    <div class="mp-stand small">${imLager && !haken ? lagerPlakette(imLager.ort, imLager.zusatz) : ''}${fehltHervor && !m.gesperrt ? `<strong class="mp-fehlt">${imRegal ? 'nicht eingelegt' : 'fehlt'}</strong> · ` : ''}${mehrereBestellungen ? `${esc(m.orderName)} · ` : ''}${m.nachbestelltAm ? `<strong class="mp-nachbestellt">Nachbestellung am ${esc(datumKurz(m.nachbestelltAm))}</strong> · ` : ''}${m.anzahl > 1 ? `${m.anzahl} Stück · ` : ''}${plakette}${stand && !(lagerStand && !haken) ? `<span class="${m.ampel || !(m.gesperrt || m.stand === 'offen') ? 'muted' : m.gesperrt ? 'mp-gesperrt' : 'wait-warn'}">${esc(stand)}</span>` : ''}${link}${m.lagerMoeglich && !lesend ? ` <button type="button" class="btn btn-sm mp-ohne" data-mp-auslager="${esc(m.lineItemId)}" title="Liegt im Musterlager${m.lagerMoeglich.ort ? ` (${esc(m.lagerMoeglich.ort)})` : ''}: wer es von dort nimmt, klickt hier – das Lager zählt sofort 1 ab">Aus dem Lager genommen${m.lagerMoeglich.ort ? ` (${esc(m.lagerMoeglich.ort)})` : ''}</button>` : ''}${m.gesperrt && ohneMoeglich && !lesend ? ` <button type="button" class="btn btn-sm mp-ohne" data-mp-ohne="${esc(m.lineItemId)}">Ohne dieses Muster weiter packen</button>` : ''}${!lesend && sperrbar(m) ? ` <button type="button" class="btn btn-sm btn-ghost mp-ohne" data-mp-sperren="${esc(m.lineItemId)}" title="Der Lieferant hat für diese Farbe kein Muster: nur diese Farbe im Shop sperren, die Bestellung bleibt offen">Kein Muster – im Shop sperren…</button>` : ''}${!lesend && m.stand === 'bestellt' && m.weg !== 'hersteller_kunde' && !m.abgehakt ? ` <button type="button" class="btn btn-sm btn-ghost mp-ohne" data-mp-direkt="${esc(m.lineItemId)}" title="Der Hersteller schickt dieses Muster direkt an den Kunden – bei uns kommt nichts an">Kommt direkt zum Kunden…</button>` : ''}${!lesend && m.stand === 'bestellt' && m.weg !== 'hersteller_uns' && !m.abgehakt ? ` <button type="button" class="btn btn-sm btn-ghost mp-ohne" data-mp-zuuns="${esc(m.lineItemId)}" title="Das Muster wurde zu uns in den Laden bestellt – wir verschicken es">Kommt zu uns…</button>` : ''}${!lesend && m.stand === 'bestellt' && m.weg === 'hersteller_kunde' ? ` <button type="button" class="btn btn-sm btn-ghost mp-ohne" data-mp-hv="${esc(m.lineItemId)}" data-mp-hv-an="${m.herstellerVersand === 'verschickt' ? 'nein' : 'ja'}">${m.herstellerVersand === 'verschickt' ? 'Versand zurücknehmen…' : 'Hersteller hat verschickt…'}</button>` : ''}</div>
  </li>`;
}

const blattNummern = liste => liste.filter(k => !k.direktversand).map(k => String(k.bestellungen[0]?.orderName || '').replace(/^#/, '')).filter(Boolean).join(',');

// Immer an derselben Stelle direkt unter dem Kopf: unter "Mehr ..." hat ihn beim Packen niemand gefunden (Benutzer 04.11.).
function blattKnopf(k, klasse = 'btn btn-sm') {
  const nummern = blattNummern([k]);
  return nummern ? `<button type="button" class="${klasse}" data-mp-blatt="${esc(nummern)}">Begleitblatt drucken</button>` : '';
}

function blaetterKnopf(liste) {
  const nummern = blattNummern(liste);
  return nummern ? `<button type="button" class="btn btn-sm" data-mp-blatt="${esc(nummern)}">Begleitblätter drucken (${nummern.split(',').length})</button>` : '';
}

/**
 * Unter "Gepackt" steht nur noch, was gepackt und nie als verschickt eingetragen wurde. Der Knopf sitzt im
 * Kopf des Umschlags: eintragen ist ein Klick, kein Weg (musterPackenKlick nimmt preventDefault, nichts
 * klappt auf). Die Rueckfrage steht danach oben im aufgeklappten Umschlag.
 */
function gepacktKopfHtml(k, { hauptknopf = false } = {}) {
  if (k.bereich !== 'gepackt' || istNurLesend() || (versandFrage?.pk === k.packSchluessel && versandFrage.art === 'verschickt')) return '';
  const pk = esc(k.packSchluessel);
  const frueher = frueherGepackt(k) ? k.bestellungen.map(b => `<button type="button" class="btn btn-sm btn-ghost" data-mp-frueher="${esc(b.orderId)}" data-mp-k="${pk}" title="Versanddialog mit ausgeschalteter Versandmail, nur für einen Umschlag, der schon vor Tagen zur Post ging">${k.bestellungen.length > 1 ? `${esc(b.orderName)}: war ` : 'War '}schon früher raus…</button>`).join('') : '';
  return `<div class="mp-kopfknoepfe"><button type="button" class="btn btn-sm${hauptknopf ? ' btn-primary' : ''}" data-mp-versand-frage="${pk}" data-mp-art="verschickt">Verschickt – Kunde informieren…</button>${frueher}</div>`;
}

/**
 * Rueckfrage in der Karte, bevor "Gepackt" bzw. "Verschickt" bucht. Danach ist die Versandmail beim Kunden,
 * und eine Sendung nimmt das Control Center nie zurueck (Architektur, Abschnitt 24) - deshalb steht hier
 * genau, was passiert. Was frueher zwei Browser-Dialoge fragten (Muster laut Bestellstand nicht da,
 * Restumfang), steht mit in derselben Frage.
 */
export function versandFrageHtml(k, art) {
  const pk = esc(k.packSchluessel);
  const nichtDa = art === 'alle' ? k.muster.filter(m => !m.abgehakt && !['da', 'lager', 'zuschneiden'].includes(m.stand)).length : 0;
  const zuSchneiden = art === 'alle' ? k.muster.filter(m => !m.abgehakt && m.stand === 'zuschneiden').length : 0;
  // Persoenlich vorbeigebracht bucht der Server ohne Mail (versandMailFuer) - nur wenn das fuer alle gilt.
  const ohneMail = k.muster.length > 0 && k.muster.every(m => m.persoenlich);
  const was = ohneMail ? 'Persönlich übergeben: Eingetragen wird „An Kunden raus“, ohne Versandmail.'
    : `Eingetragen wird „An Kunden raus“ und in Shopify versendet – ${esc(k.name)} bekommt sofort die Versandmail.`;
  const zusatz = [
    art === 'alle' ? `Alle ${k.muster.length} Muster werden abgehakt.` : '',
    zuSchneiden ? `<strong>${zuSchneiden === 1 ? '1 Muster ist' : `${zuSchneiden} Muster sind`} von der Rolle zu schneiden.</strong> Nur bestätigen, wenn geschnitten, überklebt und eingelegt.` : '',
    nichtDa ? `<strong>Laut Bestellstand ${nichtDa === 1 ? 'ist 1 Muster' : `sind ${nichtDa} Muster`} noch nicht angekommen.</strong> Nur bestätigen, wenn trotzdem alle überklebt im Umschlag liegen.` : '',
    art === 'restumfang' ? 'Teilweise erstattet: nur bestätigen, wenn du den Musterumfang mit der Bestellung abgeglichen und nur die noch benötigten Muster eingelegt hast.' : '',
  ].filter(Boolean).map(t => `<p>${t}</p>`).join('');
  const titel = art === 'verschickt' ? `Umschlag ${esc(umschlagKennung(k))} ist bei der Post?` : 'Gepackt heißt verschickt.';
  const ja = ohneMail ? 'Ja, als übergeben eintragen' : art === 'verschickt' ? 'Ja, verschickt – Kunde informieren' : 'Ja, gepackt und verschickt';
  return `<div class="notice warn mp-versandfrage" role="group" aria-label="Verschicken bestätigen">
    <p><strong>${titel}</strong> ${was} Zurücknehmen geht danach nicht mehr.</p>${zusatz}
    <div class="mp-aktionen"><button type="button" class="btn btn-sm" data-mp-frage-weg>Abbrechen</button><button type="button" class="btn btn-sm btn-primary" id="mpVersandJa" data-focus-erhalten data-mp-versand-ja="${pk}" data-mp-art="${esc(art)}">${ja}</button></div>
  </div>`;
}

/**
 * Welche Marke auf den Umschlag gehoert: aus Gewicht und Massen des fertigen Umschlags (Dialog "Wiegen und
 * messen"), sonst die Faustregel des Tages. Nie aus der Musteranzahl geschaetzt. Tarife: lib/muster-grossbrief.mjs.
 */
export function markeText(k) {
  const w = portoWahl(k.grossbrief?.messung);
  if (!w.gemessen) return `Marke: ${portoRegel()}`;
  if (!w.produkt) return 'Passt nicht als Brief – als Päckchen verschicken';
  return `Marke: ${w.produkt.name} ${euro(w.produkt.cent)}${w.produkt.id === 'warensendung' ? ' – „Warensendung“ über die Adresse schreiben' : ''}`;
}

/**
 * Sammelleiste ueber der Liste: alle fertig eingelegten Umschlaege waehlen, Adressaufkleber in einem Durchgang
 * drucken und danach mit EINER Rueckfrage als verschickt bestaetigen. Haken und Druck beweisen keinen Versand -
 * gebucht wird erst mit dem Ja, je Umschlag ueber denselben Serverweg wie der Einzelknopf (Abschnitt 32).
 */
export function sammelHtml(liste) {
  const fertig = liste.filter(fertigEingelegt);
  for (const pk of sammelAbwahl) if (!fertig.some(k => k.packSchluessel === pk)) sammelAbwahl.delete(pk);
  if (!fertig.length) { sammelFrage = false; return ''; }
  if (istNurLesend()) return '';
  const wahl = fertig.filter(k => !sammelAbwahl.has(k.packSchluessel));
  const n = wahl.length;
  const umschlaege = z => (z === 1 ? '1 Umschlag' : `${z} Umschläge`);
  const ohneAufkleber = wahl.filter(k => !istGedruckt(k)).length;
  const zeilen = fertig.map(k => `<li><label><input type="checkbox" data-mp-sammel-wahl="${esc(k.packSchluessel)}"${sammelAbwahl.has(k.packSchluessel) ? '' : ' checked'}${sammelFrage ? ' disabled' : ''}> <span class="mp-pos">${esc(umschlagKennung(k))}</span>${esc(k.name)}</label><span class="small muted">${plural(k.muster.length, 'Muster', 'Muster')} · ${esc(markeText(k))}</span></li>`).join('');
  const mails = wahl.filter(k => !k.muster.every(m => m.persoenlich)).length;
  const unten = sammelFrage && n
    ? `<div class="notice warn mp-versandfrage" role="group" aria-label="Sammelversand bestätigen">
        <p><strong>${n === 1 ? 'Dieser Umschlag ist' : `Diese ${n} Umschläge sind`} bei der Post?</strong> Je Bestellung wird „An Kunden raus“ eingetragen und in Shopify versendet – ${mails === 1 ? '1 Kunde bekommt' : `${mails} Kunden bekommen`} sofort die Versandmail. Zurücknehmen geht danach nicht mehr.</p>
        <p>${wahl.map(k => `${esc(umschlagKennung(k))} ${esc(k.name)}`).join(' · ')}</p>
        <div class="mp-aktionen"><button type="button" class="btn btn-sm" data-mp-sammel-weg>Abbrechen</button><button type="button" class="btn btn-sm btn-primary" id="mpVersandJa" data-focus-erhalten data-mp-sammel-ja>Ja, ${umschlaege(n)} verschickt – Kunden informieren</button></div>
      </div>`
    : `<div class="mp-aktionen"><button type="button" class="btn btn-sm" data-mp-sammel-druck${n ? '' : ' disabled'}>Adressaufkleber drucken (${n})</button><button type="button" class="btn btn-sm btn-primary" data-mp-sammel-frage${n ? '' : ' disabled'}>${n === 1 ? 'Dieser Umschlag ist' : `Diese ${n} Umschläge sind`} verschickt…</button></div>`;
  return `<section class="mp-sammel" aria-labelledby="mpSammelTitel">
    <h2 class="mp-titel" id="mpSammelTitel">Fertig eingelegt · ${umschlaege(fertig.length)}</h2>
    <p class="small muted">Alle Muster liegen drin. Adressaufkleber in einem Durchgang drucken, zukleben, Marke drauf. Erst wenn die Umschläge zur Post gehen, gemeinsam als verschickt bestätigen.${ohneAufkleber ? ` Noch ohne Adressaufkleber: ${ohneAufkleber}.` : ''}</p>
    <ul class="mp-sammelliste">${zeilen}</ul>
    ${unten}
  </section>`;
}

function kundeHtml(k, nr, { offenBeiSuche = false, treffer = new Set(), hauptknopf = false } = {}) {
  const lesend = istNurLesend();
  const mehrere = k.bestellungen.length > 1;
  const nummern = k.bestellungen.map(b => b.orderName).join(' · ');
  const druckbar = !k.fehlt.length;
  const offen = k.muster.filter(m => !m.abgehakt).length;
  const fehlend = new Set(k.klaeren?.fehlt || []);
  // In "Zu klären" stehen die fehlenden Muster oben.
  const muster = k.bereich === 'klaeren' ? [...k.muster].sort((a, b) => fehlend.has(b.lineItemId) - fehlend.has(a.lineItemId)) : k.muster;
  const pk = esc(k.packSchluessel);
  // Die Rueckfrage gilt nur, solange der Umschlag noch dort steht, wo sie gestellt wurde.
  const frage = versandFrage?.pk === k.packSchluessel && (versandFrage.art === 'verschickt') === (k.bereich === 'gepackt') ? versandFrage.art : null;
  const gesperrte = k.muster.filter(m => m.gesperrt);
  // Bleibt nichts im Umschlag, gibt es nichts weiter zu packen: dann schliesst "Kunde informieren…" die Bestellung ab.
  // Ausnahme Bestellung mit Ware: die bleibt offen, das Muster geht einzeln weg (ohneMusterMoeglich).
  const andereBleiben = gesperrte.length > 0 && gesperrte.length < k.muster.length;
  const rueckLaden = state.route.params.get('laden');
  const rueckweg = rueckLaden ? `<a class="btn btn-sm btn-ghost" href="#/kunden?tab=muster&amp;mp=laden&amp;laden=${encodeURIComponent(rueckLaden)}">Zurück zu „Muster kommt an“</a>` : '';
  const bestellLink = (b, klasse = 'btn btn-sm btn-ghost') => `<a class="${klasse}" href="#/einkauf?auftrag=${encodeURIComponent(b.orderId)}">${esc(b.orderName)} – Bestellstand prüfen</a>`;
  const erneutDrucken = druckbar ? `<button type="button" class="btn btn-sm" data-mp-drucken="${pk}" data-mp-alle-aufkleber="1">Alle Aufkleber erneut drucken (${k.aufkleber})</button>` : '';
  // Je Umschlag leuchtet genau ein Knopf: der naechste Schritt. Alles Seltene steht unter "Mehr …".
  let schritte = '', unten = '', mehr = [];
  // Wer schon gedruckt hat, ohne dass es vermerkt wurde (anderes Geraet, Druck vor #1718), traegt es nach:
  // in Schritt 1 direkt am Schritt, sonst (zu klaeren, schon ein Muster drin) unter "Mehr …".
  const druckvermerk = lesend || k.bereich === 'gepackt' || k.direktversand ? ''
    : k.gedruckt ? `<button type="button" class="btn btn-sm btn-ghost" data-mp-gedruckt-weg="${pk}">Druckvermerk zurücknehmen</button>`
      : k.bereich === 'klaeren' || angefangen(k) ? `<button type="button" class="btn btn-sm" data-mp-gedruckt="${pk}">Schon gedruckt – Umschlag vorbereitet</button>` : '';
  if (k.bereich === 'gepackt') {
    // Seit 06.11. ist "gepackt" sofort verschickt; hier steht nur, was nie eingetragen wurde (Altfall oder
    // gescheiterter Eintrag). Eingetragen wird mit "Verschickt – Kunde informieren…" im Kopf (gepacktKopfHtml).
    unten = `<button type="button" class="btn btn-sm" data-mp-grossbrief="${pk}">Wiegen und messen…</button><span class="small muted">Gepackt ${esc(fmtDateTime(k.gepackt.zeit))}${k.gepackt.von ? ` · ${esc(k.gepackt.von)}` : ''}</span>`;
    mehr = [erneutDrucken, lesend ? '' : `<button type="button" class="btn btn-sm btn-ghost" data-mp-aktion="gepackt" data-mp-k="${pk}" data-mp-wert="0">Zurücknehmen</button>`,
      ...k.bestellungen.map(b => `<a class="btn btn-sm" href="#/einkauf?auftrag=${encodeURIComponent(b.orderId)}">${esc(b.orderName)} – Versand prüfen…</a>`)];
  } else if (k.bereich === 'klaeren') {
    // Was zuerst geklaert werden muss, wird der Hauptknopf; der Rest wandert unter "Mehr …".
    const moeglich = [
      gesperrte.length ? kl => `<button type="button" class="${kl}" data-mp-informieren="${pk}">Kunde informieren…</button>` : null,
      !lesend && k.klaeren ? kl => `<button type="button" class="${kl}" data-mp-aktion="klaeren" data-mp-k="${pk}" data-mp-wert="0">Fehlendes ist da – weiter packen</button>` : null,
      (k.adressFehlt || []).length ? kl => k.bestellungen.map(b => `<a class="${kl}" href="#/kunden?tab=bestellungen&amp;bfilter=alle&amp;bq=${encodeURIComponent(b.orderName || '')}">${esc(b.orderName)} – Lieferadresse prüfen</a>`).join('') : null,
      (k.zuordnungFehlt || []).length ? kl => `<a class="${kl}" href="#/lexikon">Musterzuordnung prüfen</a>` : null,
      !lesend && k.restumfangPruefen && !offen && !k.fehlt.length && !k.klaeren ? kl => `<button type="button" class="${kl}" data-mp-aktion="gepackt" data-mp-k="${pk}" data-mp-wert="1" data-mp-restumfang="1">Restumfang geprüft – gepackt, verschicken…</button>` : null,
    ].filter(Boolean);
    unten = moeglich.length ? moeglich[0]('btn btn-sm btn-primary') : bestellLink(k.bestellungen[0], 'btn btn-sm btn-primary');
    mehr = [...moeglich.slice(1).map(f => f('btn btn-sm')), druckbar && !k.direktversand ? `<button type="button" class="btn btn-sm" data-mp-drucken="${pk}">Aufkleber und Adresse drucken (${aufkleberFuer(k, { nurOffen: true }).length})</button>` : '',
      druckvermerk,
      ...(moeglich.length ? k.bestellungen : k.bestellungen.slice(1)).map(b => bestellLink(b))];
  } else {
    // Ablauf am Packtisch (Inhaber 26.10.): Bestellung samt Adresse drucken, schauen was da ist und
    // was fehlt, zukleben. "Gedruckt" gilt fuer alle Geraete (#1718); ein Haken zaehlt auch als gedruckt.
    const da = k.muster.length - offen;
    const schritt = !(istGedruckt(k) || da) ? 1 : offen ? 2 : 3;
    const namen = liste => liste.map(m => `${kurzName(m.vorher?.produktname) || m.etikett?.serie || m.bestellt.titel}${m.vorher?.farbnummer ? ` (Farbnr. ${m.vorher.farbnummer})` : ''}`).join(', ');
    const zuSchneiden = k.muster.filter(schneidbar), fehlen = k.muster.filter(m => !m.abgehakt && !schneidbar(m));
    // Zu schneiden: die Serie des Aufklebers sagt an der Rolle nichts ("Teppichboden") - Ware, Farbe, Rolle.
    const schnittNamen = liste => liste.map(m => {
      const titel = kurzName(m.bestellt.titel).replace(/^Muster:?\s+/, '').replace(/\s*[–-]\s*Restposten\b.*$/i, '').trim();
      const farbe = m.bestellt.farbe && !titel.includes(m.bestellt.farbe) ? ` ${m.bestellt.farbe}` : '';
      return `${titel}${farbe}${m.rolle ? ` (Rolle ${m.rolle})` : ''}`;
    }).join(', ');
    const zustand = n => (schritt === n ? 'mp-jetzt' : schritt > n ? 'mp-erledigt' : 'mp-spaeter');
    schritte = `<ol class="mp-schritte" aria-label="Schritte für diesen Umschlag">
      <li class="${zustand(1)}"><span class="mp-schritt-titel">1 · Bestellung drucken</span>${schritt === 1
        ? `<span class="mp-schritt-tun"><button type="button" class="btn btn-primary" data-mp-drucken="${pk}"${druckbar ? '' : ' disabled'}>Aufkleber und Adresse drucken (${aufkleberFuer(k, { nurOffen: true }).length})</button>${lesend ? '' : `<button type="button" class="btn btn-sm btn-ghost" data-mp-gedruckt="${pk}">Schon gedruckt – weiter</button>`}</span>`
        : `<span class="small muted">${k.gedruckt ? esc(gedrucktText(k.gedruckt)) : 'erledigt'}</span>`}</li>
      <li class="${zustand(2)}"><span class="mp-schritt-titel">2 · Was ist da?</span><span class="mp-bilanz"><strong>Da: ${da} von ${k.muster.length}</strong>${zuSchneiden.length ? ` · Noch schneiden: ${esc(schnittNamen(zuSchneiden))}` : ''}${fehlen.length ? ` · Fehlt: ${esc(namen(fehlen))}` : ''}</span>${schritt === 2 ? '<span class="small muted">Häkchen bei jedem Muster, das überklebt im Umschlag liegt.</span>' : ''}</li>
      <li class="${zustand(3)}"><span class="mp-schritt-titel">3 · Zukleben und verschicken</span>${schritt === 3 ? '<span class="small muted">Alles da – Begleitblatt einlegen, Umschlag zukleben. „Gepackt“ trägt ihn als verschickt ein, der Kunde bekommt sofort die Versandmail.</span>' : ''}${schritt === 3 ? `<span class="small mp-marke">${esc(markeText(k))}</span>` : ''}</li>
    </ol>`;
    unten = lesend ? '' : schritt === 2
      ? `<button type="button" class="btn btn-sm" data-mp-aktion="klaeren" data-mp-k="${pk}" data-mp-wert="1">Fehlt noch – zurücklegen (${offen})</button>
         <button type="button" class="btn btn-sm" data-mp-alle-eingelegt="${pk}">Alle ${k.muster.length} da – gepackt, verschicken…</button>`
      // Einzeln ueber "Muster kommt an" gefuellt: dann fehlt noch der Adressaufkleber (nurOffen = nur Adresse).
      : schritt === 3 ? `${k.grossbrief ? `<button type="button" class="btn btn-sm" data-mp-grossbrief="${pk}">Wiegen und messen…</button>` : ''}${!istGedruckt(k) && druckbar ? `<button type="button" class="btn btn-sm" data-mp-drucken="${pk}">Adressaufkleber drucken</button>` : ''}<button type="button" class="btn btn-sm btn-primary" data-mp-aktion="gepackt" data-mp-k="${pk}" data-mp-wert="1">Umschlag gepackt – verschicken…</button>` : '';
    mehr = [schritt > 1 ? erneutDrucken : '', druckvermerk,
      !lesend && offen ? `<input type="text" class="mp-notiz" data-mp-notiz="${pk}" maxlength="300" placeholder="Notiz zu „Fehlt noch“ (optional)" aria-label="Notiz zu fehlenden Mustern">` : '',
      !lesend && schritt === 1 && offen ? `<button type="button" class="btn btn-sm" data-mp-alle-eingelegt="${pk}">Alle ${k.muster.length} da – gepackt, verschicken…</button>` : ''];
  }
  // Die Rueckfrage ersetzt die Knoepfe, mit denen sie gestellt wurde; "Verschickt" (Kopf) fragt oben im Umschlag.
  if (frage && frage !== 'verschickt' && !lesend) unten = versandFrageHtml(k, frage);
  mehr = [...mehr, ...(k.bereich === 'klaeren' ? [] : k.bestellungen.map(b => bestellLink(b))), rueckweg].filter(Boolean);
  const mehrHtml = mehr.length ? `<details class="mp-mehr"><summary>Mehr …</summary><div class="mp-aktionen">${mehr.join('')}</div></details>` : '';
  // Ampel des Umschlags (packUmschlagAmpel): der einzige farbige Rand links, dazu die Plakette oben rechts.
  const ampel = k.ampel?.stufe ? k.ampel : null;
  return `<details class="mp-kunde mp-${k.bereich}${angefangen(k) ? ' mp-angefangen' : ''}${ampelRand(ampel?.stufe, 'karte')}" name="mp-umschlag" data-mp-kunde="${pk}" aria-labelledby="mp-k${nr}"${offenBeiSuche || frage || (packOffen ?? state.route.params.get('umschlag')) === k.packSchluessel ? ' open' : ''}>
    <summary class="mp-kopf">
      <div class="mp-wer">
        <h3 id="mp-k${nr}"><span class="mp-pos">${esc(umschlagKennung(k))}</span>${esc(k.name)}</h3>
        ${stempelHtml(k)}
        <div class="small muted">${esc(adresseText(k.adresse))}</div>
        ${weitereHtml(k)}
      </div>
      <div class="mp-meta">
        ${ampel ? ampelPlakette(ampel.stufe, ampel.wort, { titel: ampel.titel }) : ''}
        <span class="small muted">${k.muster.length} Muster${nachbestelltKopf(k)} · ${BEREICH_TEXT[reiterVon(k)] || 'gepackt'}</span>
        ${datumHtml(k)}
        ${gepacktKopfHtml(k, { hauptknopf })}
      </div>
    </summary>
    ${frage === 'verschickt' && !lesend ? versandFrageHtml(k, frage) : ''}
    ${blattKnopf(k) || nachhakKnoepfe(k, lesend) || kundeFragenKnopf(k, lesend) ? `<div class="mp-aktionen mp-blatt-zeile">${blattKnopf(k)}${kundeFragenKnopf(k, lesend)}${nachhakKnoepfe(k, lesend)}</div>` : ''}
    ${bestelldatenHtml(k)}
    ${gesperrte.length ? `<p class="notice crit">${esc(gesperrte.length === 1 ? 'Dieses Muster kommt nicht' : `Diese ${gesperrte.length} Muster kommen nicht`)} – ${esc(gesperrteNamen(gesperrte).join('; '))}. Der Kunde erfährt das nicht von selbst, bitte informieren.${andereBleiben ? ` Die übrigen Muster können danach ohne ${gesperrte.length === 1 ? 'dieses' : 'diese'} raus.` : gesperrte.some(m => ohneMusterMoeglich(k, m)) ? ` Danach „Ohne dieses Muster weiter packen“ wählen; ${k.bestellungen.some(b => b.mitWare) ? 'die Ware der Bestellung bleibt' : 'die anderen Muster der Bestellung bleiben'} davon unberührt.` : ''}</p>` : ''}
    ${versandErstattungHtml(k)}
    ${k.klaeren ? `<p class="notice warn">Fehlt: ${plural(fehlend.size, 'Muster', 'Muster')}${k.klaeren.notiz ? ` – „${esc(k.klaeren.notiz)}“` : ''}<span class="small muted"> · ${esc(fmtDateTime(k.klaeren.zeit))}${k.klaeren.von ? `, ${esc(k.klaeren.von)}` : ''}</span></p>` : ''}
    ${k.altvermerk && !k.klaeren ? `<p class="small muted">${esc(k.altvermerk)}</p>` : ''}
    ${k.gedruckt && k.bereich === 'klaeren' ? `<p class="small mp-vorbereitet">Umschlag vorbereitet: Aufkleber und Adresse ${esc(gedrucktText(k.gedruckt))}. Er wartet auf die fehlenden Muster.</p>` : ''}
    ${(k.hinweise || []).map(h => `<p class="notice warn">${esc(h)}</p>`).join('')}
    ${(k.adressFehlt || []).length ? `<p class="notice crit">Lieferadresse unvollständig: ${esc(k.adressFehlt.join(', '))}. Bitte die Lieferadresse in der Bestellung prüfen.</p>` : ''}
    ${(k.zuordnungFehlt || []).length ? `<p class="notice crit">Musterzuordnung unvollständig: ${esc(k.zuordnungFehlt.join('; '))}. Bitte im Lexikon prüfen.</p>` : ''}
    ${schritte}
    <ul class="mp-liste">${muster.map(m => zeileHtml(m, mehrere, { lesend: lesend || k.bereich === 'gepackt', fehltHervor: fehlend.has(m.lineItemId), treffer: treffer.has(m.lineItemId), ohneMoeglich: ohneMusterMoeglich(k, m), direktUmschlag: k.direktversand })).join('')}</ul>
    ${k.bereich === 'warten' ? warteAnmerkung(k) : ''}
    ${unten ? `<div class="mp-aktionen">${unten}</div>` : ''}${mehrHtml}
  </details>`;
}

export function viewKundenMusterPacken() {
  bindePackOffen();
  // Ein neuer Direktlink waehlt seinen Umschlag; stille Neuzeichnungen erhalten die Handwahl.
  const ziel = state.route.params.get('umschlag');
  const packModus = state.route.params.get('mp') === 'laden' ? 'laden' : 'kunde';
  if (ziel !== letztesPackZiel || (ziel && packModus === 'kunde' && letzterPackModus === 'laden')) {
    packOffen = ziel;
    letztesPackZiel = ziel;
  }
  letzterPackModus = packModus;
  ensureMusterPacken();
  const d = kunden.musterPacken;
  if (!d) return '<p class="muted" role="status">Lade offene Musterbestellungen …</p>';
  if (d.fehler) return stoerungState(d, 'Die Musterbestellungen');
  if (!d.verfuegbar) return emptyState('Keine Bestelldaten.', d.hinweis || 'Bitte „Jetzt aktualisieren“.');
  const suche = suchwert(state.route.params, 'mpq').trim();
  // Gesucht wird in beiden Ansichten; Treffer zeigt immer die Umschlagansicht.
  const modus = !suche && ['laden', 'sammel'].includes(state.route.params.get('mp')) ? state.route.params.get('mp') : 'kunde';
  // Links statt Parameterknoepfe: der Wechsel hebt auch eine laufende Suche auf.
  const modusLink = m => {
    const p = new URLSearchParams(state.route.params);
    for (const k of ['mp', 'mpq', 'mh', 'laden', 'umschlag', 'mpfertig']) p.delete(k);
    p.set('tab', 'muster'); if (m !== 'kunde') p.set('mp', m);
    return `#/kunden?${p}`;
  };
  const umschalter = `<nav class="chips-zeile mp-modus no-print" aria-label="Ansicht">
      <a class="mp-reiter${modus === 'kunde' ? ' mp-reiter-aktiv' : ''}" href="${esc(modusLink('kunde'))}"${modus === 'kunde' ? ' aria-current="page"' : ''}>Bestellung packen</a>
      <a class="mp-reiter${modus === 'laden' ? ' mp-reiter-aktiv' : ''}" href="${esc(modusLink('laden'))}"${modus === 'laden' ? ' aria-current="page"' : ''}>Muster kommt an</a>
      <a class="mp-reiter${modus === 'sammel' ? ' mp-reiter-aktiv' : ''}" href="${esc(modusLink('sammel'))}"${modus === 'sammel' ? ' aria-current="page"' : ''}>Sammelliste</a>
    </nav>`;
  // Suche und Werkzeuge (Aufkleber, Druck) teilen eine umbrechende Zeile (06.12.2026).
  const suchfeld = (knopf = '', druck = '') => `<div class="toolbar mp-suche"><input type="search" data-param="mpq" value="${esc(suchwert(state.route.params, 'mpq'))}" placeholder="Muster oder Kunde" aria-label="Packstation durchsuchen, auch nach Hersteller, Produkt und Farbnummer">${knopf}${druck}</div>`;
  const fehlerHinweis = packFehlerHtml(d);
  if (modus === 'laden') return umschalter + fehlerHinweis + PACKER_INFO + viewMusterKommtAn(d);
  if (modus === 'sammel') return umschalter + fehlerHinweis + viewSammelliste(d);
  const kopf = `${fehlerHinweis}<details class="mp-hier"${hierOffen ? ' open' : ''}><summary>So packst du – kurz erklärt</summary><p class="sub">Hier packst du je Bestellung: Umschlag öffnen, Aufkleber samt Adresse drucken, abhaken was da ist, zukleben. Gepackt heißt verschickt: „Umschlag gepackt“ trägt ihn als verschickt ein, der Kunde bekommt sofort die Versandmail – danach geht er zur Post. Bestellt ein Kunde an mehreren Tagen, hat jeder Tag seinen eigenen Umschlag – nur Bestellungen vom selben Tag kommen zusammen.</p></details>${PACKER_INFO}`;
  const ausserhalb = (d.ausschluesse?.zahlungOffen || 0) + (d.ausschluesse?.geschlossen || 0);
  const ausschlussHinweis = ausserhalb ? `<p class="notice warn">${plural(ausserhalb, 'weitere Musterbestellung ist', 'weitere Musterbestellungen sind')} nicht in der Packliste: ${d.ausschluesse.zahlungOffen || 0} mit offener Zahlungsfrage, ${d.ausschluesse.geschlossen || 0} geschlossen trotz offener Muster. <a href="#/kunden?tab=bestellungen&amp;bfilter=muster">Diese Bestellungen prüfen →</a></p>` : '';
  const zielKunde = d.kunden.find(k => k.packSchluessel === ziel);
  // "Alle offenen" zuerst und als Standard: jede Musterbestellung steht sofort in der Packstation.
  const bereiche = [['offen', 'Alle offenen'], ['schneiden', '✂ Von der Rolle'], ['packen', 'Packbereit'], ['klaeren', 'Zu klären'], ['warten', 'Wartet auf Ware'], ['direkt', 'Vom Hersteller'], ['gepackt', 'Gepackt'], ['erledigt', 'Erledigt']];
  const erledigt = erledigteBestellungen(d.ausserhalb);
  const angefordert = state.route.params.get('mpbereich');
  const aktiv = suche ? 'alle' : (zielKunde && reiterVon(zielKunde)) || (bereiche.some(([b]) => b === angefordert) || angefordert === 'alle' ? angefordert : 'offen');
  const linkFuer = bereich => {
    const p = new URLSearchParams(state.route.params);
    p.set('tab', 'muster'); p.set('mpbereich', bereich);
    p.delete('umschlag'); p.delete('mpq'); p.delete('mp');
    return `#/kunden?${p}`;
  };
  // "Von der Rolle" und "Vom Hersteller" erscheinen nur, wenn dort etwas steht.
  const reiter = bereiche.filter(([b]) => !['direkt', 'schneiden'].includes(b) || aktiv === b || d.kunden.some(k => reiterVon(k) === b));
  const filter = `<nav class="chips-zeile mp-arbeitsfilter" aria-label="Packstation Arbeitsliste">${reiter.map(([b, label]) => {
    const n = b === 'erledigt' ? erledigt.length : d.kunden.filter(k => (b === 'offen' ? k.bereich !== 'gepackt' : reiterVon(k) === b)).length;
    // 0 tritt zurueck (grau), damit die Listen mit Arbeit hervorstechen.
    return `<a class="btn${aktiv === b ? ' btn-primary' : n ? '' : ' mp-null'}" href="${esc(linkFuer(b))}"${aktiv === b ? ' aria-current="page"' : ''}>${label} <span class="mp-filterzahl">${n}</span>${rotImReiter(d.kunden, b)}</a>`;
  }).join('')}</nav>`;
  // "Trotzdem zeigen" gilt nur fuer genau diese Suche (mpfertig = Suchtext) - jede neue Suche startet ohne Fertige.
  // In den Reitern Gepackt und Erledigt sucht man gerade das Fertige - dort ist es immer mit drin.
  const mitFertigen = Boolean(suche) && (['gepackt', 'erledigt'].includes(angefordert) || suchwert(state.route.params, 'mpfertig') === suche);
  const gefunden = suche ? offeneSuche(d.kunden, suche, d.ausserhalb || [], { mitFertigen }) : null;
  const treffer = new Map((gefunden?.treffer || []).map(t => [t.packSchluessel, new Set(t.muster)]));
  // Offene Arbeit nach Dringlichkeit: erst Packbereites, dann alles mit Muster im Lager (Inhaber 15.12.2026:
  // "sowas muss immer oben stehen" - vorher lag es je nach Reiter ganz unten und musste gesucht werden),
  // dann zu Schneidendes, zu Klaerendes, Wartendes; in jeder Gruppe zuerst die Umschlaege, in denen schon Muster liegen.
  const RANG = { packen: 0, lager: 1, schneiden: 2, klaeren: 3, warten: 4, direkt: 5 };
  const gruppeVon = k => (reiterVon(k) === 'packen' ? 'packen' : imLagerOffen(k).length ? 'lager' : reiterVon(k));
  // Innerhalb der Gruppe zuerst, was den Kunden aufhaelt (Ampel rot), dann angefangene Umschlaege (#1720).
  const rot = k => k.ampel?.stufe === 'rot';
  const reihe = (x, y) => (RANG[gruppeVon(x)] ?? 6) - (RANG[gruppeVon(y)] ?? 6) || rot(y) - rot(x) || angefangen(y) - angefangen(x);
  const imReiter = gefunden ? d.kunden.filter(k => treffer.has(k.packSchluessel))
    : aktiv === 'offen' ? d.kunden.filter(k => k.bereich !== 'gepackt').sort(reihe)
      : aktiv === 'alle' ? d.kunden : d.kunden.filter(k => reiterVon(k) === aktiv).sort(reihe);
  // Bei Suche, Direktlink und Gepacktem gilt der Umschlagfilter nicht - dort soll nichts verschwinden.
  const umschlagGilt = !gefunden && !zielKunde && !['gepackt', 'erledigt'].includes(aktiv);
  // Object.hasOwn: "constructor" aus der Adresszeile ist kein Filter (TypeError beim Seitentitel, Review 29.10.).
  const umschlag = umschlagGilt && Object.hasOwn(UMSCHLAG_PASST, state.route.params.get('mpumschlag') ?? '') ? state.route.params.get('mpumschlag') : '';
  const sichtbar = umschlag ? imReiter.filter(UMSCHLAG_PASST[umschlag]) : imReiter;
  // Wie die Reiter als Links; beide bleiben beim Wechsel des anderen erhalten.
  const umschlagLink = wert => {
    const p = new URLSearchParams(state.route.params);
    p.set('tab', 'muster');
    if (wert) p.set('mpumschlag', wert); else p.delete('mpumschlag');
    p.delete('umschlag'); p.delete('mpq'); p.delete('mp');
    return `#/kunden?${p}`;
  };
  // Zeigt jeder Filter alles oder nichts, unterscheidet die Zeile nichts und kostet nur Hoehe (Handy).
  // Ausnahme "noch vorbereiten": nur dieser Chip fuehrt zum Sammelknopf "Diese n Umschlaege vorbereiten".
  const umschlagUnterscheidet = umschlag || imReiter.some(UMSCHLAG_PASST.vorbereiten)
    || UMSCHLAG.some(([w]) => w && ![0, imReiter.length].includes(imReiter.filter(UMSCHLAG_PASST[w]).length));
  // Eingeklappt (06.12.2026): die Chips kosten sonst eine Zeile vor der ersten Karte; ein aktiver Filter klappt sie auf.
  const umschlagFilter = umschlagGilt && umschlagUnterscheidet ? `<details class="mp-umschlagwahl"${umschlag ? ' open' : ''}><summary>Umschlag filtern${umschlag ? ` · ${esc(UMSCHLAG.find(([w]) => w === umschlag)[1])}` : ''}</summary><nav class="chips chips-zeile mp-umschlagfilter" aria-label="Nach Umschlag filtern">${UMSCHLAG.map(([w, label]) =>
    `<a class="chip" href="${esc(umschlagLink(w))}"${umschlag === w ? ' aria-current="page"' : ''}>${label}<span class="c">${w ? imReiter.filter(UMSCHLAG_PASST[w]).length : imReiter.length}</span></a>`).join('')}</nav></details>` : '';
  // Wenige Treffer gleich aufklappen und das passende Muster markieren.
  const aufklappen = gefunden && sichtbar.length <= 3;
  const packen = d.kunden.filter(k => k.bereich === 'packen');
  const druckbar = packen.filter(k => !k.fehlt.length);
  const aufkleber = druckbar.reduce((summe, k) => summe + aufkleberFuer(k, { nurOffen: true }).length, 0);
  // "Noch vorbereiten" druckt genau die gezeigten Umschlaege, in dieser Reihenfolge; ohne vollstaendige
  // Musterzuordnung gibt es keinen Aufkleber.
  const vorbereiten = umschlag === 'vorbereiten' ? sichtbar.filter(k => !k.fehlt.length) : [];
  const vorbereitenAufkleber = vorbereiten.reduce((summe, k) => summe + aufkleberFuer(k, { nurOffen: true }).length, 0);
  const ohneZuordnung = umschlag === 'vorbereiten' ? sichtbar.length - vorbereiten.length : 0;
  // Kein Hauptknopf: in der Liste leuchtet erst der Schritt im geoeffneten Umschlag.
  const druckTeile = vorbereitenAufkleber || ohneZuordnung
    ? `${vorbereitenAufkleber ? `<button type="button" class="btn btn-sm" data-mp-vorbereiten="${esc(vorbereiten.map(k => k.packSchluessel).join(' '))}">${vorbereiten.length === 1 ? 'Diesen Umschlag' : `Diese ${vorbereiten.length} Umschläge`} vorbereiten (${plural(vorbereitenAufkleber, 'Aufkleber', 'Aufkleber')})</button>` : ''}${ohneZuordnung ? `<span class="small muted">${plural(ohneZuordnung, 'Umschlag', 'Umschläge')} ohne vollständige Musterzuordnung – erst im Lexikon klären.</span>` : ''}`
    : !umschlag && ['packen', 'offen'].includes(aktiv) && aufkleber ? `<button type="button" class="btn btn-sm" data-mp-alle>Alle Packbereiten drucken (${plural(aufkleber, 'Aufkleber', 'Aufkleber')})</button>` : '';
  // Auch fuer Umschlaege, die noch auf Ware warten: das Blatt liegt dann schon bereit, wenn die Muster kommen.
  // Die Druckknoepfe sitzen in der Zeile der Suche (display: contents): am Handy rueckt die erste Bestellung nach oben.
  const blaetter = blaetterKnopf(sichtbar.filter(k => !k.gepackt));
  const druck = druckTeile || blaetter ? `<div class="mp-summe mp-drucken">${druckTeile}${blaetter}</div>` : '';
  const leerText = suche ? (gefunden.ausserhalb.length ? 'Kein offener Umschlag passt – siehe unten.' : gefunden.fertig ? 'Kein offener Umschlag passt – nur schon gepackte oder versandte Bestellungen.' : 'Nichts gefunden – weder in der Packliste noch in anderen Musterbestellungen. Weniger Wörter versuchen, z. B. nur die Farbnummer.') : imReiter.length && umschlag ? UMSCHLAG_LEER[umschlag] : aktiv === 'offen' ? 'Gerade keine offene Musterbestellung.' : aktiv === 'packen' ? 'Gerade kein Umschlag packbereit.' : aktiv === 'klaeren' ? 'Keine offenen Klärungen.' : aktiv === 'warten' ? 'Kein Umschlag wartet auf Ware.' : aktiv === 'direkt' ? 'Gerade kommt nichts direkt vom Hersteller.' : aktiv === 'schneiden' ? 'Gerade ist nichts von den Rollen zu schneiden.' : 'Nichts offen: jeder gepackte Umschlag ist als verschickt eingetragen.';
  const leer = `<div class="mp-arbeitsleer"><p>${leerText}</p>${imReiter.length && umschlag ? `<p><a href="${esc(umschlagLink(''))}">Alle ${plural(imReiter.length, 'Umschlag', 'Umschläge')} dieser Liste zeigen</a></p>`
    : ['packen', 'offen'].includes(aktiv) && !suche ? `<p>Eingetroffene Muster legst du unter <a href="#/kunden?tab=muster&amp;mp=laden">Muster kommt an</a> ein, oder öffne <a href="${esc(linkFuer('klaeren'))}">Zu klären</a>.</p>` : ''}</div>`;
  // Ueberschriften nur in der Gesamtliste und im Reiter Packbereit/Lager-Mischung, ohne Suche und Filter, und nur
  // wenn es mindestens zwei Gruppen gibt - bei einer einzigen Gruppe waere die Zeile nur Hoehe.
  const gruppen = aktiv === 'offen' && !gefunden && !umschlag ? gruppenListe(sichtbar, gruppeVon) : null;
  const titel = (aktiv === 'alle' ? (suche ? 'Suchergebnisse aus allen Arbeitslisten' : 'Alle Umschläge') : bereiche.find(([b]) => b === aktiv)?.[1])
    + (umschlag ? ` · Umschlag ${UMSCHLAG.find(([w]) => w === umschlag)[1]}` : '');
  // Packbereit zeigt nur vollstaendige Umschlaege: Lagermuster in den uebrigen nicht uebersehen (26.11.).
  const lagerDaneben = aktiv === 'packen' && !gefunden ? d.kunden.filter(k => k.bereich !== 'packen' && imLagerOffen(k).length).length : 0;
  const lagerHinweis = lagerDaneben ? `<p class="notice"><a href="${esc(`${linkFuer('offen')}&mpumschlag=lager`)}">${lagerDaneben === 1 ? '1 weiterer Umschlag hat Muster bereits im Lager' : `${lagerDaneben} weitere Umschläge haben Muster bereits im Lager`}</a></p>` : '';
  if (aktiv === 'erledigt') return `${umschalter}${kopf}${filter}${ausschlussHinweis}${suchfeld()}${erledigtHtml(erledigt)}`;
  return `${umschalter}${kopf}${filter}${umschlagFilter}${ausschlussHinweis}
    ${suchfeld(`<button type="button" class="btn btn-sm btn-ghost" data-mp-eigene>Eigene Aufkleber…</button>`, druck)}
    ${suche ? `<p class="small muted">Die Suche berücksichtigt alle offenen Umschläge und auch Musterbestellungen außerhalb der Packliste – auch Hersteller, Herstellerprodukt, Kollektion, Farb- und Artikelnummer. Alle Kunden und Produkte findest du über die Suche oben.${(sichtbar.length || gefunden.ausserhalb.length) && gefunden.fehlen.length ? ` Nicht gefunden: ${gefunden.fehlen.map(w => `„${esc(w)}“`).join(', ')} – gezeigt ${!sichtbar.length ? 'sind die Bestellungen, die' : sichtbar.length === 1 ? 'ist der Umschlag, der' : 'sind die Umschläge, die'} zu den übrigen Wörtern am besten ${sichtbar.length === 1 ? 'passt' : 'passen'}.` : ''} <button type="button" class="btn btn-sm btn-ghost" data-param="mpq" data-value="">Suche aufheben</button></p>${fertigHinweis(gefunden.fertig, mitFertigen, suche, gefunden.fertigGenauer)}` : ''}
    ${!suche && !umschlag && ['offen', 'packen'].includes(aktiv) ? sammelHtml(d.kunden) : ''}
    <section class="mp-arbeitsliste" aria-label="${esc(titel)}">${aktiv === 'gepackt' && !gefunden ? gepacktBereich(sichtbar, leer) : `<h2 class="mp-titel">${esc(titel)}</h2>${lagerHinweis}
    ${sichtbar.length ? `<div class="mp-kunden">${sichtbar.map((k, i) => gruppenKopf(k, i, sichtbar, gruppen) + kundeHtml(k, i + 1, { offenBeiSuche: aufklappen, treffer: treffer.get(k.packSchluessel) })).join('')}</div>` : leer}`}</section>
    ${gefunden?.ausserhalb.length ? ausserhalbHtml(d.ausserhalb || [], gefunden.ausserhalb) : ''}
    <p class="small muted">Fehlt eine Bestellung? <a href="#/kunden?tab=bestellungen&amp;bfilter=muster">Bestellungen – Muster →</a>.</p>`;
}

/**
 * Reiter "Gepackt" (seit 06.11.2026): gepackt heisst verschickt, hier steht nur, was nie eingetragen wurde.
 * Keine Sammelaktion: ob so ein Umschlag raus ist, weiss nur, wer im Regal nachsieht.
 */
function gepacktBereich(sichtbar, leer) {
  if (!sichtbar.length) return `<h2 class="mp-titel">Gepackt, nicht verschickt</h2>${leer}`;
  const liste = gepacktNichtVerschickt(sichtbar);
  const bestellungen = liste.reduce((n, k) => n + k.bestellungen.length, 0);
  return `<p class="notice mp-gepackt-regel"><strong>Gepackt heißt verschickt.</strong> Hier steht nur, was gepackt, aber nie als verschickt eingetragen wurde – aus der Zeit vor dieser Regel oder weil das Eintragen nicht geklappt hat. Älteste Bestellung zuerst. Nachsehen, ob der Umschlag noch im Regal liegt: Liegt er noch da, zur Post und „Verschickt – Kunde informieren…“. War er schon früher raus: „War schon früher raus…“, dort ist die Versandmail vorab aus.</p>
    <h2 class="mp-titel">Gepackt, nicht verschickt · ${plural(liste.length, 'Umschlag', 'Umschläge')}${bestellungen !== liste.length ? ` (${bestellungen} Bestellungen)` : ''}</h2>
    <div class="mp-kunden">${liste.map((k, i) => kundeHtml(k, i + 1, { hauptknopf: liste.length === 1 })).join('')}</div>`;
}

/** Reiter "Erledigt": versandte oder erledigte Musterbestellungen der letzten Tage, zum Nachsehen und Begleitblatt-Nachdruck. */
export const ERLEDIGT_TAGE = 14;
export function erledigteBestellungen(ausserhalb = [], jetzt = Date.now()) {
  const ab = jetzt - ERLEDIGT_TAGE * 24 * 60 * 60 * 1000;
  // Die Frist laeuft ab dem Versand: nach "Verschickt" steht auch eine alte Bestellung hier, wie der Dialog
  // verspricht. Ohne Vermerk im Auftragsfluss (in Shopify gebucht) zaehlt das Bestelldatum. Eine teilweise
  // erledigte Bestellung steht noch in der Packliste und zaehlt erst, wenn alles fertig ist (Review 29.10.).
  const wann = b => (gueltig(b.erledigtAm) ? b.erledigtAm : b.datum);
  return (ausserhalb || []).filter(b => b.grund === 'erledigt' && !b.teilweise && gueltig(wann(b)) && new Date(wann(b)).getTime() >= ab)
    .sort((x, y) => new Date(wann(y)) - new Date(wann(x)));
}

function erledigtHtml(liste) {
  const zeilen = liste.map(b => `<li class="mp-aussen"><div><strong>${esc(b.orderName)}</strong> · ${esc(b.name)} · ${plural(b.muster.length, 'Muster', 'Muster')}</div>`
    + `<div class="small muted">bestellt am ${esc(fmtDate(b.datum))} · verschickt oder erledigt${gueltig(b.erledigtAm) ? ` am ${esc(fmtDate(b.erledigtAm))}` : ''} · <a href="#/einkauf?auftrag=${encodeURIComponent(b.orderId)}">Bestellung ansehen</a></div>`
    // Vergessen beim Packen (Benutzer 09.11.): gemeinsam gepackte Bestellungen kommen auf ein Blatt.
    + `<div class="mp-aktionen"><button type="button" class="btn btn-sm" data-mp-blatt="${esc(String(b.orderName).replace(/^#/, ''))}">Begleitblatt nachdrucken</button></div></li>`).join('');
  return `<section class="mp-arbeitsliste" aria-label="Erledigt"><h2 class="mp-titel">Erledigt – Musterbestellungen der letzten ${ERLEDIGT_TAGE} Tage</h2>
    ${zeilen ? `<ul class="mp-liste">${zeilen}</ul>` : `<div class="mp-arbeitsleer"><p>In den letzten ${ERLEDIGT_TAGE} Tagen ist keine Musterbestellung erledigt worden.</p></div>`}</section>`;
}

/**
 * Fertige Treffer (schon gepackt oder versandt) blendet die Suche aus (Mitarbeiter 29.10.); ein Klick
 * zeigt sie trotzdem (mpfertig verweist auf den Suchtext, gilt nur fuer diese Suche), etwa um nachzusehen, wohin ein
 * Muster schon gegangen ist. Offene Treffer stehen dann weiter zuerst.
 */
function fertigHinweis(anzahl, mitFertigen, suchtext, genauer = false) {
  const p = new URLSearchParams(state.route.params);
  p.set('tab', 'muster');
  if (mitFertigen) p.delete('mpfertig'); else p.set('mpfertig', suchVerweis(suchtext));
  const link = `<a href="${esc(`#/kunden?${p}`)}">${mitFertigen ? 'Fertige wieder ausblenden' : 'Trotzdem zeigen'}</a>`;
  if (mitFertigen) return `<p class="small muted mp-fertig">Schon gepackte und versandte Bestellungen sind mit drin. ${link}</p>`;
  if (!anzahl) return '';
  if (genauer) return `<p class="notice warn mp-fertig">${plural(anzahl, 'fertige Bestellung passt', 'fertige Bestellungen passen')} genauer als die Umschläge hier – schon gepackt oder versandt, deshalb nicht gezeigt. ${link}</p>`;
  return `<p class="small muted mp-fertig">${plural(anzahl, 'fertige Bestellung passt', 'fertige Bestellungen passen')} auch – schon gepackt oder versandt, deshalb nicht gezeigt. ${link}</p>`;
}

const GRUND_TEXT = Object.freeze({
  zahlungOffen: 'Zahlung offen – erst klären, nicht packen',
  geschlossen: 'Bestellung geschlossen, Muster noch offen – Bestellung prüfen',
  storniert: 'storniert – nicht verschicken',
  erledigt: 'schon versandt oder erledigt',
});

/** Suchtreffer ausserhalb der Packliste: nur zeigen, wohin das Muster gehoert haette - keine Aktion. */
function ausserhalbHtml(alle, treffer) {
  const je = new Map(alle.map(b => [b.orderId, b]));
  const zeilen = treffer.map(t => {
    const b = je.get(t.orderId);
    if (!b) return '';
    const muster = (t.muster.length ? b.muster.filter(m => t.muster.includes(m.lineItemId)) : b.muster).map(m => {
      const v = m.vorher || {}, e = m.etikett || {};
      return `<li><span>${esc(v.produktname || v.kollektion || m.bestellt.titel)}</span>${v.farbnummer ? ` <strong>Farbnr. ${esc(v.farbnummer)}</strong>` : ''}${e.serie ? ` <span class="muted">→ ${esc(e.serie)}${e.farbe ? ` · ${esc(e.farbe)}` : ''}</span>` : ''}</li>`;
    }).join('');
    return `<li class="mp-aussen">
      <div><strong>${esc(b.orderName)}</strong> · ${esc(b.name)}${b.datum ? ` <span class="small muted">· bestellt ${esc(fmtDate(b.datum))}</span>` : ''}</div>
      <div class="mp-fehlt">${esc(GRUND_TEXT[b.grund] || b.grund)}${b.grund === 'erledigt' && gueltig(b.erledigtAm) ? ` · am ${esc(fmtDate(b.erledigtAm))}` : ''}</div>
      <ul class="small">${muster}</ul>
      <a class="btn btn-sm btn-ghost" href="#/kunden?tab=bestellungen&amp;bfilter=alle&amp;bq=${encodeURIComponent(b.orderName || '')}">${esc(b.orderName)} – Bestellung ansehen</a>
    </li>`;
  }).join('');
  return `<section class="mp-arbeitsliste" aria-label="Außerhalb der Packliste"><h2 class="mp-titel">Außerhalb der Packliste</h2>
    <p class="small muted">Diese Musterbestellungen passen auch zur Suche, werden hier aber nicht gepackt.</p>
    <ul class="mp-aussenliste">${zeilen}</ul></section>`;
}

/**
 * Reiter "Muster kommt an": Muster in die Hand nehmen, eintippen was darauf steht, und die Karte sagt,
 * in welchen Umschlag es gehoert - mit "Aufkleber drucken" und "Eingelegt". Ohne Eingabe darunter der
 * Wareneingang je Partnerladen.
 */
function viewMusterKommtAn(d) {
  const q = (state.route.params.get('mh') || '').trim();
  const lesend = istNurLesend();
  const feld = `<div class="mp-hand">
      <label class="mp-hand-label" for="mpHandFeld">Was steht auf dem Muster?</label>
      <input id="mpHandFeld" type="search" class="mp-hand-feld" data-param="mh" value="${esc(state.route.params.get('mh') || '')}" placeholder="z. B. Modena 3N55" autocomplete="off" aria-describedby="mpHandHilfe">
      <p id="mpHandHilfe" class="small muted">Hersteller, Produkt oder Farbnummer eintippen – oder Kunde, Bestellnummer.</p>
    </div>`;
  const meldung = handMeldungHtml(d);
  if (!q) return feld + zuordnenHtml(d, lesend) + meldung + viewNachLaden(d);
  const mitFertigen = suchwert(state.route.params, 'mpfertig') === q;
  const t = handTreffer(d.kunden, q, d.ausserhalb || [], { mitFertigen });
  const karten = t.karten.length ? `<h2 class="mp-titel mp-ohne-pfeil">${t.karten.length === 1 ? (t.karten[0].muster.direkt ? 'Kommt direkt vom Hersteller' : 'Gehört in') : `${t.karten.length} offene Muster passen – ältere Bestellung zuerst`}</h2>
    <div class="mp-karten">${t.karten.map((x, i) => karteHtml(x, { erste: i === 0 && t.karten.length > 1 && !x.muster.direkt, lesend })).join('')}</div>` : '';
  const mehr = t.mehr ? `<p class="small muted">Noch ${plural(t.mehr, 'weiterer Treffer', 'weitere Treffer')} – genauer eintippen, z. B. mit Farbnummer.</p>` : '';
  const fehlen = t.fehlen.length && (t.karten.length || t.eingelegt.length || t.ausserhalb.length) ? `<p class="small muted">Nicht gefunden: ${t.fehlen.map(w => `„${esc(w)}“`).join(', ')} – gezeigt ist, was zu den übrigen Wörtern passt.</p>` : '';
  const schon = t.eingelegt.length ? `<section class="mp-arbeitsliste" aria-label="Schon eingelegt"><h2 class="mp-titel mp-ohne-pfeil">Schon eingelegt</h2><ul class="mp-aussenliste">${t.eingelegt.map(({ kunde: k, muster: m }) =>
    `<li class="mp-aussen"><div><strong>${esc(umschlagKennung(k))}</strong> · ${esc(k.name)} · ${esc(m.vorher?.produktname || m.bestellt.titel)}${m.vorher?.farbnummer ? ` <strong>Farbnr. ${esc(m.vorher.farbnummer)}</strong>` : ''}</div><div class="small muted">${k.bereich === 'gepackt' ? 'Umschlag ist schon gepackt' : 'liegt schon im Umschlag'}</div></li>`).join('')}</ul></section>` : '';
  const nichts = !t.karten.length && !t.eingelegt.length && !t.ausserhalb.length
    ? `<div class="mp-arbeitsleer"><p>${t.fertig ? 'Kein offener Umschlag braucht dieses Muster – es passt nur zu schon gepackten oder versandten Bestellungen.' : 'Nichts gefunden. Weniger Wörter versuchen, z. B. nur die Farbnummer.'}</p></div>` : '';
  return `${feld}${meldung}${fehlen}${fertigHinweis(t.fertig, mitFertigen, q, t.fertigGenauer)}${karten}${mehr}${schon}${t.ausserhalb.length ? ausserhalbHtml(d.ausserhalb || [], t.ausserhalb) : ''}${nichts}`;
}

const ZUORDNEN_STATUS = { treffer: 'abgehakt', mehrdeutig: 'mehrdeutig – bitte einzeln zuordnen', eingelegt: 'liegt schon im Umschlag', 'ohne-umschlag': 'kein offener Umschlag – ins Musterlager legen', unklar: '' };

/**
 * Mehrere Muster auf einmal (04.12.2026): ein Feld fuer ein ganzes Lieferantenpaket ("Princessa 3S57, 3S58,
 * Astro 764"). Der Server hakt nur eindeutige Treffer ab; je Umschlag steht danach "vollstaendig" oder was
 * fehlt. Gedruckt wird mit einem Klick fuer alle vollstaendigen Umschlaege; "Gepackt" bleibt der eigene Klick.
 */
function zuordnenHtml(d, lesend) {
  if (lesend) return '';
  const feld = `<div class="mp-hand mp-zuordnen">
      <label class="mp-hand-label" for="mpZuordnenFeld">Ganzes Paket auf einmal</label>
      <textarea id="mpZuordnenFeld" class="mp-hand-feld" rows="2" placeholder="z. B. Princessa 3S57, 3S58, Astro 764, Damos 83" aria-describedby="mpZuordnenHilfe"></textarea>
      <p id="mpZuordnenHilfe" class="small muted">Produktname und Farbnummer, mit Komma getrennt – auch diktiert. Eindeutige Muster werden abgehakt, nichts wird verschickt.</p>
      <button type="button" class="btn btn-primary" data-mp-zuordnen="1">Zuordnen und abhaken</button>
    </div>`;
  if (!zuordnung) return feld;
  const je = new Map(d.kunden.map(k => [k.packSchluessel, k]));
  const posten = `<ul class="mp-aussenliste">${zuordnung.posten.map(p => `<li class="mp-aussen"><div><strong>${esc(p.text || [p.name, p.nummer].filter(Boolean).join(' '))}</strong>${p.umschlag ? ` → ${esc(p.umschlag)} · ${esc(p.kunde)}` : ''}</div>
      <div class="small${p.status === 'treffer' ? '' : ' mp-fehlt'}">${esc(p.status === 'unklar' ? `unklar: ${p.grund}` : ZUORDNEN_STATUS[p.status])}${p.kandidaten ? `: ${p.kandidaten.map(c => `${esc(c.umschlag)} ${esc(c.kunde)}`).join(', ')}` : ''}</div></li>`).join('')}</ul>`;
  const umschlaege = zuordnung.umschlaege.map(u => `<li class="mp-aussen"><div><strong>${esc(u.umschlag)}</strong> · ${esc(u.kunde)} – ${u.vollstaendig ? '<strong>vollständig</strong>' : 'noch nicht vollständig'}</div>
      ${u.fehlt.length ? `<div class="small muted">Fehlt noch: ${u.fehlt.map(f => esc([f.name, f.farbnummer].filter(Boolean).join(' '))).join(', ')}</div>` : ''}</li>`).join('');
  const fertig = zuordnung.umschlaege.filter(u => u.vollstaendig && je.get(u.packSchluessel)?.bereich !== 'gepackt' && !je.get(u.packSchluessel)?.fehlt?.length).map(u => u.packSchluessel);
  const druck = fertig.length ? `<p><button type="button" class="btn btn-primary" data-mp-zuordnen-druck="${esc(fertig.join(' '))}">Alles drucken: Aufkleber, Adresse, Begleitblatt (${plural(fertig.length, 'Umschlag', 'Umschläge')})</button></p>
      <p class="small muted">Danach zukleben und im Umschlag „Gepackt“ klicken – erst das verschickt und informiert den Kunden.</p>` : '';
  return `${feld}<section class="mp-arbeitsliste" aria-label="Ergebnis der Zuordnung" role="status"><h2 class="mp-titel mp-ohne-pfeil">Ergebnis</h2>${posten}
    ${umschlaege ? `<h2 class="mp-titel mp-ohne-pfeil">Umschläge</h2><ul class="mp-aussenliste">${umschlaege}</ul>` : ''}${druck}
    <button type="button" class="btn btn-sm btn-ghost" data-mp-zuordnen-weg="1">Ergebnis ausblenden</button></section>`;
}

async function zuordnenSenden(knopf) {
  const text = document.getElementById('mpZuordnenFeld')?.value.trim() || '';
  if (!text) { toast('Bitte eintippen, welche Muster im Paket sind.', 'warn'); return; }
  if (packSpeichert) { toast('Bitte warten, der vorige Packstand wird noch gespeichert.', 'warn'); return; }
  packSpeichert = true;
  knopf.disabled = true;
  try {
    zuordnung = await orgSchreiben(ENDPOINT, { aktion: 'zuordnen', text });
    const n = zuordnung.posten.filter(p => p.status === 'treffer').length;
    toast(`${plural(n, 'Muster', 'Muster')} abgehakt`);
  } catch (err) {
    toast(`Nicht zugeordnet: ${err.message}`, 'crit');
  } finally {
    packSpeichert = false;
  }
  await packlisteErneutLaden();
}

/** Eine grosse Karte je passendem Muster: was draufsteht, wohin es gehoert, zwei Knoepfe. */
function karteHtml({ kunde: k, muster: m }, { erste = false, lesend = false } = {}) {
  const v = m.vorher || {}, e = m.etikett || {};
  const rest = k.muster.filter(x => !x.abgehakt && x.lineItemId !== m.lineItemId).length;
  return `<article class="mp-karte${erste ? ' mp-karte-erste' : ''}">
    ${bildHtml(m, { gross: true })}
    <div class="mp-vorher">
      ${schneidbar(m) ? rolleStempel(m.rolle) : ''}
      ${m.direkt ? '<span class="mp-achtung">Der Hersteller schickt direkt an den Kunden – hier nichts einlegen</span>' : ''}
      <span class="mp-etikett">${m.restposten ? 'An der Rolle' : `Auf dem Muster${m.lieferant ? ` · <span class="mp-laden">${esc(m.lieferant)}</span>` : ''}`}</span>
      <span class="mp-karte-name">${esc(v.produktname || v.kollektion || m.bestellt.titel)}</span>
      ${farbNrHtml(v)}
      ${m.ausgelaufen ? `<span>${ausgelaufenPlakette()} <span class="small">nicht mehr im Shop, deshalb kein Aufkleber</span></span>` : ''}
      ${m.verwechselbar ? '<span class="mp-achtung">Ähnliches Muster im selben Umschlag – Farbnummer prüfen</span>' : ''}
    </div>
    <div class="mp-karte-ziel">
      <span class="mp-etikett">${m.direkt ? 'Bestellung' : `Gehört in${erste ? ' · wartet am längsten' : ''}`}</span>
      <span class="mp-umschlag">${esc(umschlagKennung(k))}</span>
      <strong>${esc(k.name)}</strong>
      ${stempelHtml(k)}
      ${weitereHtml(k)}
      <span class="small muted">${m.direkt ? `${m.herstellerVersand === 'verschickt' ? 'Vom Hersteller verschickt' : 'Versand noch nicht bestätigt'} – bei uns nichts zu tun` : rest ? `danach noch ${plural(rest, 'Muster', 'Muster')} offen` : 'letztes offenes Muster – danach komplett'}</span>
      ${m.gesperrt ? `<span class="mp-gesperrt">${esc(gesperrtText(m))}</span>` : ''}
      ${k.bereich === 'klaeren' && !k.nurDirekt ? '<span class="mp-fehlt">Umschlag ist zu klären</span>' : ''}
      ${m.direkt ? '' : m.fehlt.length ? '<span class="mp-fehlt">Aufkleber-Zuordnung fehlt – im Lexikon prüfen</span>' : m.ohneAufkleber ? ohneAufkleberHtml(m) : `<span class="small">Unser Aufkleber: <strong>${esc(e.serie)}</strong> · ${esc(e.farbe)}</span>`}
    </div>
    <div class="mp-karte-aktionen">
      ${m.fehlt.length || m.ohneAufkleber || m.direkt ? '' : `<button type="button" class="btn mp-gross" data-mp-drucken-muster="${esc(m.lineItemId)}">Aufkleber drucken${m.anzahl > 1 ? ` (${m.anzahl})` : ''}</button>`}
      ${lesend || m.direkt ? '' : `<button type="button" class="btn btn-primary mp-gross" data-mp-eingelegt="${esc(m.lineItemId)}">Eingelegt ✓</button>`}
    </div>
  </article>`;
}

function handMeldungHtml(d) {
  const k = handMeldung && d.kunden.find(x => x.packSchluessel === handMeldung);
  if (!k) return '';
  const rest = k.muster.filter(m => !m.abgehakt).length;
  if (rest) return `<p class="notice mp-meldung" role="status"><strong>✓ Eingelegt in ${esc(umschlagKennung(k))}</strong> · ${esc(k.name)} – noch ${plural(rest, 'Muster', 'Muster')} offen in diesem Umschlag. Nächstes Muster eintippen.</p>`;
  return `<p class="notice mp-meldung mp-komplett" role="status"><strong>✓ ${esc(umschlagKennung(k))} · ${esc(k.name)} ist komplett.</strong> Adresse drucken und zukleben.
    <a class="btn btn-sm btn-primary" href="#/kunden?tab=muster&amp;umschlag=${encodeURIComponent(k.packSchluessel)}">Zum Umschlag</a></p>`;
}

/** Sammelliste (09.11.): ein Gang durchs Lager fuer alle packbereiten Umschlaege, druckbar per Browser (A4). */
function viewSammelliste(d) {
  const zeilen = sammelliste(d.kunden);
  const schnitt = schneideliste(d.kunden);
  if (!zeilen.length && !schnitt.length) return emptyState('Nichts zu holen.', 'Gerade ist kein Umschlag packbereit, nichts zu schneiden, oder alles ist schon eingelegt.');
  const kopfKnopf = `<div class="mp-summe no-print"><button type="button" class="btn" data-drucken>Sammelliste drucken</button></div>`;
  const schnittTeil = schnitt.length ? `<h2 class="mp-titel">✂ Von den Rollen schneiden · ${plural(schnitt.reduce((n, z) => n + z.anzahl, 0), 'Muster', 'Muster')}</h2>
    <div class="table-scroll mp-sammel-scroll"><table class="tasks mp-sammel">
      <thead><tr><th>Rolle</th><th>Muster</th><th>Anzahl</th><th>Bestellungen</th><th aria-label="Abhaken"></th></tr></thead>
      <tbody>${schnitt.map(z => `<tr><td>${z.rolle ? `<strong>${esc(z.rolle)}</strong>` : '<span class="muted">ohne Nummer</span>'}</td><td>${esc(z.titel)}${z.farbe && !z.titel.includes(z.farbe) ? ` · ${esc(z.farbe)}` : ''}</td><td>${z.anzahl}</td><td>${esc(z.auftraege.join(', '))}</td><td class="mp-sammel-haken" aria-hidden="true">☐</td></tr>`).join('')}</tbody>
    </table></div>` : '';
  if (!zeilen.length) return `<p class="sub mp-hier no-print">Diese Muster hängen bei uns: von der Rolle schneiden, überkleben, einlegen und im Umschlag abhaken.</p>${kopfKnopf}${schnittTeil}`;
  const umschlaege = d.kunden.filter(k => k.bereich === 'packen').length;
  const muster = zeilen.reduce((n, z) => n + z.anzahl, 0);
  const wo = z => (z.fach ? `<strong>${esc(z.fach)}</strong>` : `<span class="muted">${z.stand === 'lager' ? 'Musterlager, ohne Fach' : 'angekommen'}</span>`);
  return `<p class="sub mp-hier no-print">Einmal durchs Lager: alle Muster der packbereiten Umschläge, nach Fach sortiert. Darunter stehen Lagermuster ohne Fach und angekommene Muster vom Lieferanten. Ein Fach fehlt? Im Musterlager unter „Ohne Fach“ eintragen.</p>
    ${kopfKnopf}${schnittTeil}
    <h2 class="mp-titel">Sammelliste · ${plural(muster, 'Muster', 'Muster')} für ${plural(umschlaege, 'Umschlag', 'Umschläge')} <span class="small muted">· ${esc(fmtDateTime(new Date().toISOString()))}</span></h2>
    <div class="table-scroll mp-sammel-scroll"><table class="tasks mp-sammel">
      <thead><tr><th>Fach</th><th>Muster</th><th>Anzahl</th><th>Bestellungen</th><th aria-label="Abhaken"></th></tr></thead>
      <tbody>${zeilen.map(z => `<tr><td>${wo(z)}</td><td>${esc(z.titel)}${z.farbe ? ` · ${esc(z.farbe)}` : ''}</td><td>${z.anzahl}</td><td>${esc(z.auftraege.join(', '))}</td><td class="mp-sammel-haken" aria-hidden="true">☐</td></tr>`).join('')}</tbody>
    </table></div>`;
}

/** "Muster kommt an": ein Paket eines Lieferanten auf die richtigen Umschlaege verteilen. */
function viewNachLaden(d) {
  const laeden = musterNachLaden(d.kunden);
  if (!laeden.length) return emptyState('Nichts zu sortieren.', 'Gerade wird kein Paket erwartet: was noch fehlt, schicken die Hersteller direkt oder wird von den Rollen im Laden geschnitten (Sammelliste).');
  const gewaehlt = laeden.find(l => l.laden === state.route.params.get('laden')) || laeden[0];
  const lesend = istNurLesend();
  const chips = laeden.map(l => `<button type="button" class="btn btn-sm${l === gewaehlt ? ' btn-primary' : ''}" data-param="laden" data-value="${esc(l.laden)}" aria-pressed="${l === gewaehlt}">${esc(l.laden)} <span class="${l === gewaehlt ? '' : 'muted'}">(${l.eintraege.length})</span></button>`).join('');
  const zeilen = gewaehlt.eintraege.map(e => {
    const m = e.muster, v = m.vorher || {};
    return `<li class="mp-sortzeile">
      ${hakenHtml(m, lesend)}
      ${bildHtml(m)}
      <div class="mp-vorher"><span>${esc(v.produktname || m.bestellt.titel)}</span>${farbNrHtml(v)}${m.gesperrt ? `<span class="small mp-gesperrt">${esc(gesperrtText(m))}</span>` : ''}</div>
      <div class="mp-pfeil" aria-hidden="true">→</div>
      <div class="mp-ziel"><a class="mp-umschlag" href="#/kunden?tab=muster&amp;umschlag=${encodeURIComponent(e.packSchluessel)}&amp;laden=${encodeURIComponent(gewaehlt.laden)}">${esc(e.umschlag)}</a>
        <span><strong>${esc(e.kunde)}</strong></span><span class="small muted">${esc(e.bestellung)}</span>${druckEinzelnHtml(m)}</div>
    </li>`;
  }).join('');
  return `<p class="sub mp-hier">Oder ein ganzes Paket eines Lieferanten abarbeiten: Muster an Bild und Farbnummer erkennen, Aufkleber drucken, aufkleben, auf den Stapel mit der Bestellnummer legen und abhaken – abgehakte Muster verschwinden aus der Liste.</p>
    <div class="mp-laeden">${chips}</div>
    <h2 class="mp-titel">${esc(gewaehlt.laden)} <span class="muted">· ${plural(gewaehlt.eintraege.length, 'Muster', 'Muster')}</span></h2>
    <ul class="mp-sortliste">${zeilen}</ul>`;
}

/**
 * Druck je Bestellung. Ist der Lauf vollstaendig beim Drucker, gilt der Umschlag fuer alle Geraete als
 * vorbereitet (#1718); ein abgebrochener Druck vermerkt nichts - dann "Schon gedruckt" waehlen.
 */
function drucken(liste, titel, { nurOffen = false, blatt = false } = {}) {
  const etiketten = liste.flatMap(k => aufkleberFuer(k, { nurOffen }));
  if (!etiketten.length) return;
  // Begleitblatt im selben Klick mit (sonst sperrt der Browser den Tab), alle Umschlaege in einem PDF;
  // vergessen am 09.11. bei #1114/#1115. Direktversand filtert blattNummern heraus.
  const nummern = blatt ? blattNummern(liste) : '';
  if (nummern) void blattOeffnen(nummern);
  // Der erste Druck zaehlt; Gepacktes wird nur neu etikettiert.
  const vorbereiten = liste.filter(k => !k.gepackt && !k.gedruckt).map(k => k.packSchluessel);
  // Anzahl je Motiv nur bei einer Bestellung: im Sammeldruck wuerden gleiche Motive mehrerer Kunden
  // an einer Stelle zusammengezogen und die Packreihenfolge der Rolle stimmte nicht mehr.
  oeffneEtikettenDruck({ etiketten, titel, allowEditing: false, mehrfach: liste.length === 1,
    hinweis: 'Je Kunde erst die Muster, zuletzt die Adresse – so kommt die Rolle in Packreihenfolge heraus. Nach dem Druck steht der Umschlag als „vorbereitet“ in der Packstation; versandt oder gebucht wird nichts.',
    druckFertig: () => { void vermerkeGedruckt(vorbereiten); },
    beiSchliessen: ({ versucht } = {}) => { if (versucht) render(); return true; } });
}

function packFehlerHtml(d) {
  if (packFehler && d?.verfuegbar && !d.fehler && d !== packFehlerStand) {
    packFehler = null; packFehlerStand = null;
  }
  // Steht auf dem Server: fuer alle Geraete, auch wenn der Packende die Seite schon verlassen hat.
  const probleme = d?.versandProbleme || [];
  const versand = probleme.length ? `<div class="notice crit" role="alert"><p><strong>Gepackt, aber nicht sauber als verschickt eingetragen.</strong> Bestellung öffnen und prüfen. Fehlt der Versand in Shopify, dort „In Shopify buchen“ (mit Mail-Wahl). Steht der Umschlag noch unter „Gepackt“, dort „Verschickt – Kunde informieren…“.</p>
      <ul>${probleme.map(v => `<li>${(v.orderIds || []).map((id, i) => `<a href="#/einkauf?auftrag=${encodeURIComponent(id)}">${esc(v.bestellungen?.[i] || 'Bestellung')}</a>`).join(', ')}: ${esc(v.meldung || 'Ergebnis unbekannt')}</li>`).join('')}</ul>
      <button type="button" class="btn btn-sm" data-mp-versand-ok="${esc(probleme.map(v => v.packSchluessel).join(' '))}">Verstanden</button></div>` : '';
  const sperren = d?.sperrenFehler ? `<p class="notice crit" role="alert">Gesperrte Muster nicht lesbar – ein gesperrtes Muster kann gerade als „wartet auf Ware“ erscheinen: ${esc(d.sperrenFehler)}</p>` : '';
  return versand + sperren + (blattMeldung ? `<p class="notice warn" role="alert">${esc(blattMeldung)}</p>` : '') + (packFehler ? `<p class="notice warn" role="alert">${esc(packFehler)} <button type="button" class="btn btn-sm" data-mp-neuladen>Packliste erneut laden</button></p>` : '');
}

async function packlisteErneutLaden() {
  if (packSpeichert) return;
  packSpeichert = true; kunden.loadingMusterPacken = true;
  try {
    const neu = await fetchEinkauf(ENDPOINT);
    if (!neu?.verfuegbar || neu.fehler) throw new Error(neu?.hinweis || 'Die Packliste ist gerade nicht lesbar.');
    kunden.musterPacken = neu; packFehler = null; packFehlerStand = null;
  } catch (err) {
    packFehler = `Die Packliste konnte nicht geladen werden: ${err.message} Der bisherige Stand bleibt sichtbar.`;
    packFehlerStand = kunden.musterPacken;
  } finally {
    packSpeichert = false; kunden.loadingMusterPacken = false; render();
  }
}

/**
 * "Kommt direkt zum Kunden…" / "Kommt zu uns…": legt den Versandweg eines bestellten Musters fest bzw. korrigiert ihn
 * (ueber 'kunde' oder 'laden', #1049, Muster #1247). Aendert nichts am Schritt und erzeugt keinen Versand.
 */
async function direktVermerken(m, knopf, ueber = 'kunde') {
  const frage = ueber === 'laden'
    ? `Wurde dieses Muster zu uns in den Laden bestellt?\n\n${m.orderName}: ${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}\n\nDann kommt es bei uns an und wir verschicken es.`
    : `Schickt der Hersteller dieses Muster direkt an den Kunden?\n\n${m.orderName}: ${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}\n\nDann kommt bei uns nichts an. „Bestellt“ ist damit noch kein Versand – den bestätigst du getrennt, sobald der Hersteller verschickt hat.`;
  if (!window.confirm(frage)) return;
  packSpeichert = true;
  knopf.disabled = true;
  try {
    await orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'direktversand', orderId: m.orderId, lineItemId: m.lineItemId, ueber });
    toast(`${m.orderName}: Versandweg „${ueber === 'laden' ? 'Hersteller → zu uns' : 'Hersteller → Kunde'}“ vermerkt`);
  } catch (err) {
    toast(`Nicht vermerkt: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  await packlisteErneutLaden();
}

/**
 * "Hersteller hat verschickt…": bestaetigt (oder nimmt zurueck), dass der Hersteller das direkt an den Kunden bestellte
 * Muster verschickt hat. Nur ein Vermerk - kein Schritt "raus", keine Shopify-Buchung, keine Mail an den Kunden.
 */
async function herstellerVersandBestaetigen(m, knopf, an) {
  const text = an
    ? `Hat der Hersteller dieses Muster nachweislich verschickt (Versandbestätigung, Anruf, Sendungsnummer)?\n\n${m.orderName}: ${m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}\n\nDas ist nur ein Vermerk: In Shopify wird nichts gebucht, die Kundin bekommt keine Mail.`
    : 'Die Bestätigung „vom Hersteller verschickt“ zurücknehmen? Das Muster steht dann wieder als „bestellt, Versand nicht bestätigt“.';
  if (!window.confirm(text)) return;
  packSpeichert = true;
  knopf.disabled = true;
  try {
    await orgSchreiben('/api/einkauf/auftragsstatus', { aktion: 'herstellerVersand', orderId: m.orderId, lineItemId: m.lineItemId, an });
    toast(an ? `${m.orderName}: vom Hersteller verschickt vermerkt` : `${m.orderName}: Versandbestätigung zurückgenommen`);
  } catch (err) {
    toast(`Nicht vermerkt: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  await packlisteErneutLaden();
}

/**
 * "Kein Muster – im Shop sperren…": sperrt nur diese Farbe. Die Bestellung bleibt offen, nichts wird gebucht;
 * danach steht das Muster als "kommt nicht" da, mit "Kunde informieren…" und "Ohne dieses Muster weiter packen".
 */
async function musterSperren(m, knopf) {
  const name = `${m.vorher?.produktname || m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`;
  if (!window.confirm(`Dieses Muster im Shop sperren?\n\n${name}\n\nDie Farbe ist sofort nicht mehr als Muster bestellbar, auch für andere Kunden. ${m.orderName} bleibt offen, nichts wird als versendet gebucht.\n\nRückgängig: Einkauf › Musterlager › „Wieder verfügbar“.`)) return;
  packSpeichert = true;
  knopf.disabled = true;
  try {
    const r = await orgSchreiben('/api/einkauf/mustersperre', { aktion: 'sperren', orderId: m.orderId, lineItemId: m.lineItemId });
    const klappte = r.status === 'gesperrt';
    toast(klappte ? `${r.meldung}. ${m.orderName} bleibt offen.` : r.meldung, klappte ? undefined : 'crit', klappte ? {} : { dauer: 9000 });
  } catch (err) {
    toast(`Nicht gesperrt: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  await packlisteErneutLaden();
}

/** "Ohne dieses Muster weiter packen": schliesst genau diese Position ab; bucht in Shopify ohne Mail. */
async function ohneMuster(k, m, knopf) {
  const name = `${m.vorher?.produktname || m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`;
  if (!window.confirm(`Ohne dieses Muster weiter packen?\n\n${name}\n\nEs wird für ${m.orderName} abgeschlossen und bekommt keinen Aufkleber mehr. Der Kunde erfährt davon nichts von selbst – „Kunde informieren…“ zeigt den Text.`)) return;
  packSpeichert = true;
  knopf.disabled = true;
  let r = null;
  try {
    r = await orgSchreiben(ENDPOINT, { packSchluessel: k.packSchluessel, aktion: 'ohne-muster', lineItemId: m.lineItemId });
    const v = versandRueckmeldung('Ohne dieses Muster weiter', r.shopify);
    toast(v.text, v.ton, v.ton ? { dauer: 9000 } : {});
  } catch (err) {
    toast(`Nicht gespeichert: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  // Beide Wege laden neu: auch eine Ablehnung heisst meist, dass die Seite nicht mehr stimmt.
  await packlisteErneutLaden();
}

/** "Aus dem Lager genommen": das Lagermuster gilt sofort als verbraucht, der Umschlag sieht es als Lagermuster. */
async function ausLager(k, m, knopf) {
  const name = `${m.vorher?.produktname || m.bestellt.titel}${m.bestellt.farbe ? ` – ${m.bestellt.farbe}` : ''}`;
  if (!window.confirm(`Muster aus dem Musterlager genommen?\n\n${name}${m.lagerMoeglich.ort ? `\nLiegt: ${m.lagerMoeglich.ort}` : ''}\n\nDas Musterlager zählt sofort 1 ab. Das beim Lieferanten bestellte Muster kommt trotzdem – bei Ankunft ins Musterlager einlagern.`)) return;
  packSpeichert = true;
  knopf.disabled = true;
  try {
    const r = await orgSchreiben(ENDPOINT, { packSchluessel: k.packSchluessel, aktion: 'aus-lager', lineItemId: m.lineItemId });
    toast(`${name}: aus dem Musterlager abgebucht.${r?.hinweis ? ` ${r.hinweis}` : ''}`, undefined, { dauer: 9000 });
  } catch (err) {
    toast(`Nicht gespeichert: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  await packlisteErneutLaden();
}

/** "Ins Lager aufnehmen…": ein uebriges Muster mit Stueckzahl ins Musterlager buchen (derselbe Weg wie Bestellen › Musterlager). */
async function insLager(k, m, knopf) {
  const name = `${m.etikett?.serie || m.bestellt.titel}${m.etikett?.farbe || m.bestellt.farbe ? ` – ${m.etikett?.farbe || m.bestellt.farbe}` : ''}`;
  const eingabe = window.prompt(`Ins Musterlager aufnehmen:\n${name}\n\nWie viele Stück?`, '1');
  if (eingabe === null) return;
  const anzahl = Number(eingabe.trim());
  if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 99) { toast('Bitte eine ganze Stückzahl von 1 bis 99 eingeben.', 'warn'); return; }
  packSpeichert = true;
  knopf.disabled = true;
  try {
    const r = await orgSchreiben(ENDPOINT, { packSchluessel: k.packSchluessel, aktion: 'ins-lager', lineItemId: m.lineItemId, anzahl });
    toast(`${name}: ${anzahl} Stück ins Musterlager aufgenommen${r?.gesamt > anzahl ? ` (dort jetzt ${r.gesamt} eingetragen)` : ''}.`, undefined, { dauer: 7000 });
  } catch (err) {
    toast(`Nicht gespeichert: ${err.message}`, 'crit');
  }
  packSpeichert = false;
  await packlisteErneutLaden();
}

async function schreiben(daten, meldung) {
  if (packSpeichert) { toast('Bitte warten, der vorige Packstand wird noch gespeichert.', 'warn'); return; }
  packSpeichert = true;
  kunden.loadingMusterPacken = true;
  packFehler = null;
  try {
    const r = await orgSchreiben(ENDPOINT, daten);
    // Eingelegt/gepackt bestaetigt den Wareneingang (#1706); ein Fehler dort laesst den Packstand stehen.
    const eingang = r?.wareneingang;
    if (eingang?.fehler) toast(`Gespeichert, aber der Wareneingang wurde nicht vermerkt: ${eingang.fehler}`, 'warn');
    else if (meldung) toast(eingang?.anzahl ? `${meldung} · ${plural(eingang.anzahl, 'Muster', 'Muster')} als angekommen vermerkt` : meldung);
    try {
      const neu = await fetchEinkauf(ENDPOINT);
      if (!neu?.verfuegbar || neu.fehler) throw new Error(neu?.hinweis || 'Die Packliste ist gerade nicht lesbar.');
      kunden.musterPacken = neu;
    } catch (err) {
      packFehlerStand = kunden.musterPacken;
      packFehler = `Gespeichert, aber die aktuelle Packliste konnte nicht geladen werden: ${err.message} Der bisherige Stand bleibt sichtbar. Bitte erneut aktualisieren.`;
    }
  } catch (err) {
    packFehlerStand = kunden.musterPacken;
    packFehler = `Nicht gespeichert: ${err.message} Der bisherige Stand bleibt erhalten.`;
    toast(packFehler, 'warn');
  } finally {
    packSpeichert = false;
    kunden.loadingMusterPacken = false;
    render();
  }
}

/**
 * Gepackt und verschickt (bzw. ein Altfall verschickt): ein Aufruf fuer den ganzen Umschlag. Der Server prueft
 * erst alle Bestellungen und schreibt dann alle lokalen Schritte, bevor Shopify antwortet - so zerfaellt ein
 * Umschlag mit zwei Bestellungen nie. Was in Shopify nicht sauber ging, steht danach als roter Hinweis oben
 * (vom Server, fuer alle Geraete).
 */
async function versandSchreiben(k, daten, knopf, wort, vorsatz) {
  packSpeichert = true;
  knopf.disabled = true;
  knopf.textContent = 'Wird eingetragen …';
  let r = null;
  let fehler = null;
  try {
    r = await orgSchreiben(ENDPOINT, daten);
  } catch (err) { fehler = err; }
  versandFrage = null;
  try {
    const neu = await fetchEinkauf(ENDPOINT);
    if (neu?.verfuegbar && !neu.fehler) kunden.musterPacken = neu;
  } catch { /* der naechste Abruf holt es nach */ }
  packSpeichert = false;
  const wer = `${umschlagKennung(k)} ${k.name}`;
  if (fehler) {
    // Nur eine Sperre des Servers (4xx, oder 500 "Nicht verschickt, keine Mail") ist sicher "nichts
    // passiert". Bei Netzfehler/5xx sonst entscheidet die neu geladene Liste (Pruefung 29.10.).
    const sicherNichts = /^Nicht /.test(fehler.message) || (fehler.status >= 400 && fehler.status < 500);
    const nochDa = (kunden.musterPacken?.kunden || []).some(x => x.packSchluessel === k.packSchluessel);
    const text = sicherNichts || nochDa
      ? `${/^Nicht /.test(fehler.message) ? fehler.message : `${vorsatz}: ${fehler.message}`}${nochDa ? ' Der Umschlag steht noch in der Packstation.' : ''}`
      : `Ergebnis unklar (${fehler.message}) – der Umschlag ist nicht mehr in der Liste, vermutlich verschickt. Bitte ${k.bestellungen.map(b => b.orderName).join(', ')} unter Bestellen prüfen.`;
    // Erst nach dem Neuladen setzen: der Fehler gilt fuer genau diesen Stand der Liste, sonst loescht
    // packFehlerHtml ihn beim naechsten Zeichnen sofort wieder.
    packFehler = text;
    packFehlerStand = kunden.musterPacken;
    toast(text, 'crit', { dauer: 9000 });
    render();
    return;
  }
  const versand = Array.isArray(r?.versand) ? r.versand : [];
  const gebucht = versand.filter(v => v.status === 'gebucht');
  const offen = versand.filter(v => !['gebucht', 'bereits'].includes(v.status));
  const eingang = r?.wareneingang?.anzahl ? ` · ${plural(r.wareneingang.anzahl, 'Muster', 'Muster')} als angekommen vermerkt` : '';
  if (offen.length) toast(`${wort} · ${wer} – aber nicht sauber eingetragen. Hinweis oben in der Packstation.`, 'crit', { dauer: 9000 });
  else toast(`${wort} · ${wer}${gebucht.length ? (gebucht.some(v => v.kundeBenachrichtigt) ? ' · der Kunde bekommt die Versandmail' : ' · ohne Mail') : ''}${eingang}`);
  if (r?.wareneingang?.fehler) toast(`Der Wareneingang wurde nicht vermerkt: ${r.wareneingang.fehler}`, 'warn');
  render();
}

/**
 * Sammelbestaetigung: nacheinander je Umschlag derselbe Aufruf wie "Umschlag gepackt – verschicken" (Server
 * prueft jeden einzeln, Shopify und Versandmail je Bestellung). Eine sichere Ablehnung (4xx, "Nicht …") betrifft
 * nur diesen Umschlag, die uebrigen laufen weiter; bei unklarem Ergebnis (Netz, 5xx) wird angehalten, damit
 * nichts doppelt oder blind gebucht wird.
 */
async function sammelVerschicken(auswahl, knopf) {
  packSpeichert = true;
  knopf.disabled = true;
  const sauber = [], unsauber = [], abgelehnt = [];
  let unklar = null;
  for (const [i, k] of auswahl.entries()) {
    knopf.textContent = `Wird eingetragen … ${i + 1} von ${auswahl.length}`;
    try {
      const r = await orgSchreiben(ENDPOINT, { packSchluessel: k.packSchluessel, aktion: 'gepackt', gepackt: true, verschicken: true });
      const versand = Array.isArray(r?.versand) ? r.versand : [];
      (versand.some(v => !['gebucht', 'bereits'].includes(v.status)) ? unsauber : sauber).push(k);
    } catch (err) {
      if (/^Nicht /.test(err.message) || (err.status >= 400 && err.status < 500)) abgelehnt.push({ k, grund: err.message });
      else { unklar = { k, grund: err.message, rest: auswahl.length - i - 1 }; break; }
    }
  }
  sammelFrage = false;
  try {
    const neu = await fetchEinkauf(ENDPOINT);
    if (neu?.verfuegbar && !neu.fehler) kunden.musterPacken = neu;
  } catch { /* der naechste Abruf holt es nach */ }
  packSpeichert = false;
  const wer = k => `${umschlagKennung(k)} ${k.name}`;
  const teile = [
    ...abgelehnt.map(({ k, grund }) => `${wer(k)} nicht verschickt: ${grund}`),
    unklar ? `Bei ${wer(unklar.k)} ist das Ergebnis unklar (${unklar.grund}) – bitte ${unklar.k.bestellungen.map(b => b.orderName).join(', ')} unter Bestellen prüfen.${unklar.rest ? ` ${plural(unklar.rest, 'weiterer Umschlag wurde', 'weitere Umschläge wurden')} deshalb nicht mehr eingetragen.` : ''}` : '',
    unsauber.length ? `${unsauber.map(wer).join(', ')}: nicht sauber eingetragen, Hinweis oben in der Packstation.` : '',
  ].filter(Boolean);
  const erfolg = sauber.length ? `${plural(sauber.length, 'Umschlag', 'Umschläge')} als verschickt eingetragen · die Kunden bekommen die Versandmail` : '';
  if (teile.length) {
    packFehler = `${erfolg ? `${erfolg}. ` : ''}${teile.join(' ')}`;
    packFehlerStand = kunden.musterPacken;
    toast(packFehler, 'crit', { dauer: 9000 });
  } else if (erfolg) toast(erfolg);
  render();
}

/** Rueckfrage bestaetigt: was der Klick vorher gefragt hat, mit dem Stand, den die Seite jetzt zeigt. */
function versandBestaetigt(k, art, knopf) {
  if (art === 'verschickt') return versandSchreiben(k, { packSchluessel: k.packSchluessel, aktion: 'verschickt' }, knopf, 'Verschickt', 'Nicht verschickt');
  const daten = { packSchluessel: k.packSchluessel, aktion: 'gepackt', gepackt: true, verschicken: true,
    ...(art === 'alle' ? { alleEingelegt: true, lineItemIds: k.muster.filter(m => !m.abgehakt).map(m => m.lineItemId) } : {}),
    ...(art === 'restumfang' ? { restumfangGeprueft: true } : {}) };
  return versandSchreiben(k, daten, knopf, 'Gepackt und verschickt', 'Nicht gepackt, nichts verschickt');
}

/** "Verstanden" am roten Versandhinweis: nur der Hinweis geht weg. */
async function versandVerstanden(schluessel, knopf) {
  packSpeichert = true;
  knopf.disabled = true;
  try {
    await orgSchreiben(ENDPOINT, { aktion: 'versand-verstanden', packSchluessel: schluessel });
  } catch (err) {
    toast(`Hinweis nicht weggenommen: ${err.message}`, 'crit', { dauer: 9000 });
  }
  try {
    const neu = await fetchEinkauf(ENDPOINT);
    if (neu?.verfuegbar && !neu.fehler) kunden.musterPacken = neu;
  } catch { /* der naechste Abruf holt es nach */ }
  packSpeichert = false;
  render();
}

/**
 * Rueckfrage zeigen und ihren Ja-Knopf fokussieren (Tastatur: Enter bestaetigt, Esc bricht ab). Es gibt
 * immer nur eine Rueckfrage; ihr Knopf traegt deshalb eine feste id, und data-focus-erhalten haelt den
 * Fokus, wenn ein Datenabruf die Seite inzwischen neu zeichnet (kern/render.mjs).
 */
function frageStellen(pk, art) {
  versandFrage = { pk, art };
  packOffen = pk;
  render();
  document.getElementById?.('mpVersandJa')?.focus();
}

/** "Eingelegt ✓": Haken setzen, Feld leeren und fuer das naechste Muster bereit machen. */
async function eingelegt(k, lineItemId) {
  await schreiben({ packSchluessel: k.packSchluessel, aktion: 'haken', lineItemIds: [lineItemId], an: true });
  if (!kundeMitMuster(lineItemId)?.muster.find(m => m.lineItemId === lineItemId)?.abgehakt) return;
  handMeldung = k.packSchluessel;
  const p = new URLSearchParams(state.route.params);
  p.delete('mh');
  history.replaceState(null, '', `#/${state.route.view}?${p}`);
  parseRoute();
  render();
  document.getElementById('mpHandFeld')?.focus();
}

function kundeMitMuster(lineItemId) {
  return (kunden.musterPacken?.kunden || []).find(k => k.muster.some(m => m.lineItemId === lineItemId));
}

/** Klicks im Reiter "Muster packen". Gibt true zurueck, wenn der Klick damit erledigt ist. */
/** Der Tab muss noch im Klick aufgehen, sonst sperrt ihn der Browser; das PDF kommt danach hinein. */
async function blattOeffnen(nummern, knopf = null) {
  const tab = window.open('', '_blank');
  blattMeldung = null;
  if (knopf) knopf.disabled = true;
  try {
    const antwort = await fetch(`/api/kunden/muster-begleitblatt?${new URLSearchParams({ nummern })}`, { credentials: 'same-origin' });
    if (!antwort.ok) throw new Error((await antwort.json().catch(() => null))?.error || 'Das Begleitblatt konnte nicht erstellt werden.');
    const ausgelassen = JSON.parse(decodeURIComponent(antwort.headers.get('X-Tp-Ausgelassen') || '%5B%5D'));
    if (ausgelassen.length) blattMeldung = `Ohne Begleitblatt: ${ausgelassen.map(a => `${a.nummer} – ${a.grund}`).join(' ')}`;
    const adresse = URL.createObjectURL(await antwort.blob());
    if (tab) tab.location.href = adresse;
    else window.open(adresse, '_blank');
    // Der neue Tab laedt die Adresse selbst; danach wird sie nicht mehr gebraucht.
    setTimeout(() => URL.revokeObjectURL(adresse), 60000);
  } catch (err) {
    tab?.close();
    blattMeldung = `Kein Begleitblatt: ${err.message}`;
  }
  render();
}

/** Begleitblatt direkt am Mac drucken (lp); faellt der Drucker aus, oeffnet es wie bisher als PDF. */
async function blattDrucken(nummern) {
  if (!nummern) return;
  try {
    const r = await orgSchreiben('/api/kunden/muster-begleitblatt-druck', { nummern });
    toast(r.ausgelassen?.length ? `Begleitblatt gedruckt – ohne Blatt: ${r.ausgelassen.map(a => a.nummer).join(', ')}` : 'Begleitblatt wird gedruckt');
  } catch (err) {
    blattMeldung = `Begleitblatt nicht gedruckt: ${err.message} Bitte über „Begleitblatt“ am Umschlag als PDF öffnen.`;
    render();
  }
}

export function musterPackenKlick(e) {
  const zu = e.target.closest('[data-mp-zuordnen]');
  if (zu) { e.preventDefault(); void zuordnenSenden(zu); return true; }
  if (e.target.closest('[data-mp-zuordnen-weg]')) { e.preventDefault(); zuordnung = null; render(); return true; }
  const zuDruck = e.target.closest('[data-mp-zuordnen-druck]');
  if (zuDruck) {
    e.preventDefault();
    const alle = kunden.musterPacken?.kunden || [];
    const auswahl = zuDruck.dataset.mpZuordnenDruck.split(' ').map(pk => alle.find(k => k.packSchluessel === pk)).filter(Boolean);
    // Alle Muster sind abgehakt: ihre Aufkleber trotzdem drucken (nicht nurOffen), dazu die Adresse. Das
    // Begleitblatt kommt ohne Tab und Dialog direkt aus dem Drucker am Mac (04.12.2026).
    if (auswahl.length) {
      drucken(auswahl, `Aufkleber · ${plural(auswahl.length, 'Umschlag', 'Umschläge')} aus dem Paket`);
      void blattDrucken(blattNummern(auswahl));
    }
    return true;
  }
  if (e.target.closest('[data-mp-neuladen]')) { e.preventDefault(); void packlisteErneutLaden(); return true; }
  const versandOk = e.target.closest('[data-mp-versand-ok]');
  if (versandOk) { e.preventDefault(); if (!packSpeichert) void versandVerstanden(versandOk.dataset.mpVersandOk.split(' '), versandOk); return true; }
  if (e.target.closest('[data-mp-frage-weg]')) { e.preventDefault(); versandFrage = null; render(); return true; }
  const sammelWahl = e.target.closest('[data-mp-sammel-wahl]');
  if (sammelWahl) {
    // Kein preventDefault: das Kaestchen schaltet selbst um, die Seite merkt sich nur die Abwahl.
    const pk = sammelWahl.dataset.mpSammelWahl;
    if (sammelAbwahl.has(pk)) sammelAbwahl.delete(pk); else sammelAbwahl.add(pk);
    render();
    return true;
  }
  if (e.target.closest('[data-mp-sammel-weg]')) { e.preventDefault(); sammelFrage = false; render(); return true; }
  const sammelKnopf = e.target.closest('[data-mp-sammel-druck], [data-mp-sammel-frage], [data-mp-sammel-ja]');
  if (sammelKnopf) {
    e.preventDefault();
    if (packSpeichert || sammelKnopf.disabled) return true;
    // Immer der Stand, den die Seite jetzt zeigt: was inzwischen nicht mehr fertig eingelegt ist, faellt heraus.
    const auswahl = (kunden.musterPacken?.kunden || []).filter(k => fertigEingelegt(k) && !sammelAbwahl.has(k.packSchluessel));
    if (!auswahl.length) { sammelFrage = false; render(); return true; }
    if ('mpSammelDruck' in sammelKnopf.dataset) drucken(auswahl, `Adressaufkleber · ${plural(auswahl.length, 'Umschlag', 'Umschläge')}`, { nurOffen: true });
    else if ('mpSammelFrage' in sammelKnopf.dataset) { sammelFrage = true; versandFrage = null; render(); document.getElementById?.('mpVersandJa')?.focus(); }
    else void sammelVerschicken(auswahl, sammelKnopf);
    return true;
  }
  const h = e.target.closest('[data-mp-haken]');
  if (h) {
    const k = kundeMitMuster(h.dataset.mpHaken);
    if (!k) return true;
    // Erst bestaetigte Serverdaten ersetzen den Cache; ein Fehlversuch darf keinen Haken erfinden.
    const m = k.muster.find(x => x.lineItemId === h.dataset.mpHaken);
    if (packSpeichert) { h.checked = !!m.abgehakt; return true; }
    h.disabled = true;
    // Im Wareneingang verschwindet die Zeile danach - die Meldung sagt, wohin das Muster gehoert.
    const rest = k.muster.filter(x => !x.abgehakt && x.lineItemId !== m.lineItemId).length;
    schreiben({ packSchluessel: k.packSchluessel, aktion: 'haken', lineItemIds: [m.lineItemId], an: h.checked },
      h.checked ? `Abgehakt · ${umschlagKennung(k)} ${k.name}${rest ? ` – noch ${rest} offen` : ' – alle Muster eingelegt'}` : 'Haken entfernt');
    return true;
  }
  const liste = kunden.musterPacken?.kunden || [];
  const informieren = e.target.closest('[data-mp-informieren]');
  if (informieren) {
    e.preventDefault();
    const k = liste.find(x => x.packSchluessel === informieren.dataset.mpInformieren);
    if (k) oeffneKundeInformieren(k, { lesend: istNurLesend(), danach: packlisteErneutLaden });
    return true;
  }
  const gefragtWeg = e.target.closest('[data-mp-gefragt-weg]');
  if (gefragtWeg) {
    e.preventDefault();
    if (packSpeichert) return true;
    gefragtWeg.disabled = true;
    schreiben({ packSchluessel: gefragtWeg.dataset.mpGefragtWeg, aktion: 'gefragt', gefragt: false }, 'Vermerk „Kunde gefragt“ zurückgenommen');
    return true;
  }
  const kundeFragen = e.target.closest('[data-mp-kundefragen]');
  if (kundeFragen) {
    e.preventDefault();
    const k = liste.find(x => x.packSchluessel === kundeFragen.dataset.mpKundefragen);
    if (k) oeffneKundeFragen(k);
    return true;
  }
  const nachhaken = e.target.closest('[data-mp-nachhaken]');
  if (nachhaken) {
    e.preventDefault();
    const d = kunden.musterPacken, id = nachhaken.dataset.mpNachhaken, kontakt = d.lieferantenKontakte?.[id] || {};
    const entwurf = nachhakEntwurf(d.kunden, id, kontakt);
    textDialog({ titel: `Bei ${kontakt.name || `Lieferant ${id}`} nachhaken – ${plural(entwurf.anzahl, 'Muster', 'Muster')}`, ...entwurf });
    return true;
  }
  const ohne = e.target.closest('[data-mp-ohne]');
  if (ohne) {
    e.preventDefault();
    const k = kundeMitMuster(ohne.dataset.mpOhne);
    const m = k?.muster.find(x => x.lineItemId === ohne.dataset.mpOhne);
    if (m && !packSpeichert) void ohneMuster(k, m, ohne);
    return true;
  }
  const auslager = e.target.closest('[data-mp-auslager]');
  if (auslager) {
    e.preventDefault();
    const k = kundeMitMuster(auslager.dataset.mpAuslager);
    const m = k?.muster.find(x => x.lineItemId === auslager.dataset.mpAuslager);
    if (m?.lagerMoeglich && !packSpeichert) void ausLager(k, m, auslager);
    return true;
  }
  const inslager = e.target.closest('[data-mp-inslager]');
  if (inslager) {
    e.preventDefault();
    const k = kundeMitMuster(inslager.dataset.mpInslager);
    const m = k?.muster.find(x => x.lineItemId === inslager.dataset.mpInslager);
    if (m && !packSpeichert) void insLager(k, m, inslager);
    return true;
  }
  const sperren = e.target.closest('[data-mp-sperren]');
  if (sperren) {
    e.preventDefault();
    const m = kundeMitMuster(sperren.dataset.mpSperren)?.muster.find(x => x.lineItemId === sperren.dataset.mpSperren);
    if (m && !packSpeichert) void musterSperren(m, sperren);
    return true;
  }
  const direktKnopf = e.target.closest('[data-mp-direkt]');
  if (direktKnopf) {
    e.preventDefault();
    const m = kundeMitMuster(direktKnopf.dataset.mpDirekt)?.muster.find(x => x.lineItemId === direktKnopf.dataset.mpDirekt);
    if (m && !packSpeichert) void direktVermerken(m, direktKnopf);
    return true;
  }
  const zuUnsKnopf = e.target.closest('[data-mp-zuuns]');
  if (zuUnsKnopf) {
    e.preventDefault();
    const m = kundeMitMuster(zuUnsKnopf.dataset.mpZuuns)?.muster.find(x => x.lineItemId === zuUnsKnopf.dataset.mpZuuns);
    if (m && !packSpeichert) void direktVermerken(m, zuUnsKnopf, 'laden');
    return true;
  }
  const hvKnopf = e.target.closest('[data-mp-hv]');
  if (hvKnopf) {
    e.preventDefault();
    const m = kundeMitMuster(hvKnopf.dataset.mpHv)?.muster.find(x => x.lineItemId === hvKnopf.dataset.mpHv);
    if (m && !packSpeichert) void herstellerVersandBestaetigen(m, hvKnopf, hvKnopf.dataset.mpHvAn === 'ja');
    return true;
  }
  const frageKnopf = e.target.closest('[data-mp-versand-frage]');
  if (frageKnopf) {
    e.preventDefault();
    if (!packSpeichert) frageStellen(frageKnopf.dataset.mpVersandFrage, frageKnopf.dataset.mpArt);
    return true;
  }
  const ja = e.target.closest('[data-mp-versand-ja]');
  if (ja) {
    e.preventDefault();
    const k = liste.find(x => x.packSchluessel === ja.dataset.mpVersandJa);
    if (packSpeichert || ja.disabled) return true;
    if (!k) { versandFrage = null; toast('Dieser Umschlag steht nicht mehr so in der Liste. Bitte neu laden.', 'crit'); render(); return true; }
    void versandBestaetigt(k, ja.dataset.mpArt, ja);
    return true;
  }
  const frueher = e.target.closest('[data-mp-frueher]');
  if (frueher) {
    e.preventDefault();
    // Nur die Muster dieses Umschlags: Bei einer Mischbestellung ist die Ware noch nicht raus.
    const nur = umschlagMusterIds(liste.find(k => k.packSchluessel === frueher.dataset.mpK), frueher.dataset.mpFrueher);
    if (nur.length) void oeffneVersandDialog(frueher.dataset.mpFrueher, { notiz: 'Umschlag war schon früher raus, in der Packstation nachgetragen', mailVorab: false, danach: packlisteErneutLaden, nur });
    else toast('Dieser Umschlag steht nicht mehr so in der Liste. Bitte neu laden.', 'crit');
    return true;
  }
  const grossbrief = e.target.closest('[data-mp-grossbrief]');
  if (grossbrief) {
    e.preventDefault();
    const k = liste.find(x => x.packSchluessel === grossbrief.dataset.mpGrossbrief);
    if (k && (k.gepackt || k.muster.every(m => m.abgehakt))) oeffneGrossbriefVorbereitung(k);
    return true;
  }
  const weiter = e.target.closest('[data-mp-gedruckt]');
  if (weiter) {
    e.preventDefault();
    if (packSpeichert) return true;
    weiter.disabled = true;
    schreiben({ packSchluessel: weiter.dataset.mpGedruckt, aktion: 'gedruckt', gedruckt: true }, 'Vermerkt: Umschlag vorbereitet');
    return true;
  }
  const weg = e.target.closest('[data-mp-gedruckt-weg]');
  if (weg) {
    e.preventDefault();
    if (packSpeichert) return true;
    weg.disabled = true;
    gedrucktHier.delete(weg.dataset.mpGedrucktWeg);
    schreiben({ packSchluessel: weg.dataset.mpGedrucktWeg, aktion: 'gedruckt', gedruckt: false }, 'Druckvermerk zurückgenommen');
    return true;
  }
  const ein = e.target.closest('[data-mp-eingelegt]');
  if (ein) {
    e.preventDefault();
    const k = kundeMitMuster(ein.dataset.mpEingelegt);
    if (!k || packSpeichert) return true;
    ein.disabled = true;
    void eingelegt(k, ein.dataset.mpEingelegt);
    return true;
  }
  const blatt = e.target.closest('[data-mp-blatt]');
  if (blatt) {
    e.preventDefault();
    void blattOeffnen(blatt.dataset.mpBlatt, blatt);
    return true;
  }
  const eines = e.target.closest('[data-mp-drucken-muster]');
  if (eines) {
    e.preventDefault();
    const k = kundeMitMuster(eines.dataset.mpDruckenMuster);
    const m = k?.muster.find(x => x.lineItemId === eines.dataset.mpDruckenMuster);
    const etiketten = aufkleberFuerMuster(m);
    if (etiketten.length) {
      oeffneEtikettenDruck({ etiketten, titel: `Aufkleber · ${m.etikett.serie || m.bestellt.titel}${m.etikett.farbe ? ` ${m.etikett.farbe}` : ''}`, allowEditing: false, mehrfach: true,
        hinweis: `Gehört in ${umschlagKennung(k)} · ${k.name}. Nach dem Druck aufkleben, einlegen und abhaken. Der Druck bucht nichts.` });
    }
    return true;
  }
  const alleEin = e.target.closest('[data-mp-alle-eingelegt]');
  if (alleEin) {
    e.preventDefault();
    if (packSpeichert) return true;
    // Erst fragen: der naechste Klick verschickt. Ist laut Bestellstand ein Muster nicht da, sagt die Frage das mit.
    if (liste.some(x => x.packSchluessel === alleEin.dataset.mpAlleEingelegt)) frageStellen(alleEin.dataset.mpAlleEingelegt, 'alle');
    return true;
  }
  const einzeln = e.target.closest('[data-mp-drucken]');
  if (einzeln) {
    e.preventDefault();
    const k = liste.find(x => x.packSchluessel === einzeln.dataset.mpDrucken);
    // "Alle Aufkleber erneut drucken" ist ein Nachdruck: ohne Blatt.
    const nachdruck = einzeln.dataset.mpAlleAufkleber === '1';
    if (k) drucken([k], `Aufkleber · ${k.name}`, { nurOffen: k.bereich !== 'gepackt' && !nachdruck, blatt: !nachdruck && k.bereich !== 'gepackt' });
    return true;
  }
  if (e.target.closest('[data-mp-eigene]')) {
    e.preventDefault();
    oeffneEtikettenDruck({ titel: 'Eigene Aufkleber drucken', allowEditing: false, freierText: true });
    return true;
  }
  if (e.target.closest('[data-mp-alle]')) {
    e.preventDefault();
    drucken(liste.filter(k => k.bereich === 'packen' && !k.fehlt.length), 'Aufkleber · alle Kunden in Packreihenfolge', { nurOffen: true, blatt: true });
    return true;
  }
  const vorb = e.target.closest('[data-mp-vorbereiten]');
  if (vorb) {
    e.preventDefault();
    // Reihenfolge wie in der Liste; was inzwischen gepackt oder ohne Zuordnung ist, faellt heraus.
    const auswahl = vorb.dataset.mpVorbereiten.split(' ').map(pk => liste.find(k => k.packSchluessel === pk)).filter(k => k && !k.gepackt && !k.fehlt.length);
    drucken(auswahl, `Aufkleber · ${plural(auswahl.length, 'Umschlag', 'Umschläge')} vorbereiten`, { nurOffen: true, blatt: true });
    return true;
  }
  const a = e.target.closest('[data-mp-aktion]');
  if (a) {
    e.preventDefault();
    if (packSpeichert) return true;
    const an = a.dataset.mpWert === '1';
    const pk = a.dataset.mpK;
    // Gepackt = verschickt: erst die Rueckfrage in der Karte, gebucht wird mit ihrem Ja.
    if (a.dataset.mpAktion === 'gepackt' && an) { frageStellen(pk, a.dataset.mpRestumfang === '1' ? 'restumfang' : 'gepackt'); return true; }
    a.disabled = true;
    if (a.dataset.mpAktion === 'gepackt') schreiben({ packSchluessel: pk, aktion: 'gepackt', gepackt: false }, 'Gepackt zurückgenommen');
    else {
      const notiz = [...document.querySelectorAll('[data-mp-notiz]')].find(i => i.dataset.mpNotiz === pk)?.value || '';
      schreiben({ packSchluessel: pk, aktion: 'klaeren', klaeren: an, notiz }, an ? 'Zu klären – das Abgehakte bleibt gespeichert' : 'Wieder bei „Zu packen“');
    }
    return true;
  }
  return false;
}
