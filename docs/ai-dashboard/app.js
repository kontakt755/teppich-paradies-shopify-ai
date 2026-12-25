/**
 * Teppich Paradies Control Center – Einstieg der Oberflaeche.
 *
 * Kein Build-Schritt: index.html laedt diese Datei als <script type="module">, alles Weitere
 * kommt ueber import. Aufbau (Einzelheiten in README.md, Abschnitt "Aufbau der Oberflaeche"):
 *
 *   kern/        Zustand, Helfer, API-Zugriff, Sitzung, Router, Zeichnen - kennt keine Ansicht
 *   bausteine/   was mehrere Ansichten teilen (Karten, Aufgaben-Panel, Dialog, Palette ...)
 *   ansichten/   eine Datei je Route, grosse Ansichten mit Teilmodulen im gleichnamigen Ordner
 *   ereignisse.mjs  die zentrale Ereignisverteilung
 *   lib/         Regeln ohne DOM, laufen auch im Server und in den Tests
 *
 * Laeuft nur mit dem lokalen Server (npm run dashboard): /api/capabilities entscheidet die
 * Betriebsart, ohne Server zeigt die Oberflaeche keine Aufgabendaten.
 * Alle Regeln (Status, Dringlichkeit, Uebergaenge) kommen aus lib/model.mjs.
 *
 * Neue Ansicht: Datei in ansichten/ anlegen, hier in VIEWS eintragen, Route in
 * kern/router.mjs (parseRoute) freigeben, Link in index.html, Seitentitel in kern/render.mjs.
 */
import { CONFIG } from './kern/konfig.mjs';
import { state } from './kern/zustand.mjs';
import { $ } from './kern/helfer.mjs';
import { loadCapabilities, loadSession } from './kern/sitzung.mjs';
import { parseRoute } from './kern/router.mjs';
import { renderThemeButton } from './kern/thema.mjs';
import { loadData, loadAgentRuns, refresh, renderSyncChip } from './kern/daten.mjs';
import { registriereAnsichten, registriereNachZeichnen, render } from './kern/render.mjs';
import { registriereNavZaehler, zeichneDashboards, blendeNavOhneAnsichtAus } from './kern/navigation.mjs';
import { kunden } from './ansichten/kunden/gemeinsam.mjs';
import { viewEinkauf } from './ansichten/einkauf.mjs';
import { viewLexikon } from './ansichten/lexikon.mjs';
import { musterPackenOffen } from './ansichten/kunden/muster-packen.mjs';
import { musterAnrufeOffen } from './ansichten/kunden/muster-anrufe.mjs';
import { bestellungenOffen } from './ansichten/kunden/bestellungen.mjs';
import { viewKunden } from './ansichten/kunden.mjs';
import { viewOrganisation } from './ansichten/organisation.mjs';
import { viewTeam } from './ansichten/team.mjs';
import { viewFotos } from './ansichten/fotos.mjs';
import { viewAkquise } from './ansichten/akquise.mjs';
import { viewHausverwaltungen } from './ansichten/hausverwaltungen.mjs';
import { viewAusschreibungen } from './ansichten/ausschreibungen.mjs';
import { viewOnlineshop } from './ansichten/onlineshop.mjs';
import { viewSeo } from './ansichten/seo.mjs';
import { viewSonderposten } from './ansichten/sonderposten.mjs';
import { viewBildrechte } from './ansichten/bildrechte.mjs';
import { viewSocial } from './ansichten/social.mjs';
import { viewShopwache } from './ansichten/shopwache.mjs';
import { viewRatgeber } from './ansichten/ratgeber.mjs';
import { viewHilfe } from './ansichten/hilfe.mjs';
import { viewArbeit } from './ansichten/arbeit.mjs';
import { viewFreigaben, werkbankFragenOffen } from './ansichten/freigaben.mjs';
import { viewBereiche } from './ansichten/bereiche.mjs';
import { viewInsights } from './ansichten/insights.mjs';
import { viewDolmetscher } from './ansichten/dolmetscher.mjs';
import { ladeAktivitaetsdaten, viewAktivitaet } from './ansichten/aktivitaet.mjs';
import { viewHeute } from './ansichten/heute.mjs';
import { viewProzesse } from './ansichten/prozesse.mjs';
import { viewLaden, ladenRouteAbgleichen } from './ansichten/laden.mjs';
import { uebergabeRouteAbgleichen } from './bausteine/uebergabe.mjs';
import { viewPost, postRouteAbgleichen } from './ansichten/post.mjs';
import { viewZuschnitt, zuschnittOffen } from './ansichten/zuschnitt.mjs';
import { bindEvents } from './ereignisse.mjs';
import { pruefeAntworten } from './bausteine/fehler-melden.mjs';
import { starteDatenstand, zeichneDatenstand } from './bausteine/datenstand.mjs';
import { zeichneBestellWarten, bestellWartenKlick } from './bausteine/bestell-warten.mjs';
import { starteDienstversion } from './bausteine/dienstversion.mjs';
import { starteNachOben } from './bausteine/nach-oben.mjs';
import { kundenMenueZahl } from './lib/serviceanfragen.mjs';
import { faelleFuerMenue } from './ansichten/kunden/faelle.mjs';

const VIEWS = { heute: viewHeute, zuschnitt: viewZuschnitt, laden: viewLaden, post: viewPost, prozesse: viewProzesse, fotos: viewFotos, sonderposten: viewSonderposten, akquise: viewAkquise, hausverwaltungen: viewHausverwaltungen, ausschreibungen: viewAusschreibungen, onlineshop: viewOnlineshop, seo: viewSeo, bildrechte: viewBildrechte, social: viewSocial, team: viewTeam, hilfe: viewHilfe, organisation: viewOrganisation, shopwache: viewShopwache, arbeit: viewArbeit, freigaben: viewFreigaben, bereiche: viewBereiche, insights: viewInsights, dolmetscher: viewDolmetscher, aktivitaet: viewAktivitaet, einkauf: viewEinkauf, kunden: viewKunden, lexikon: viewLexikon, ratgeber: viewRatgeber };

async function init() {
  registriereAnsichten(VIEWS);
  blendeNavOhneAnsichtAus(VIEWS);
  registriereNachZeichnen(() => { zeichneDatenstand(); zeichneBestellWarten(); });
  document.addEventListener('click', bestellWartenKlick);
  // Zaehler in der Navigation: nur, was ohnehin geladen ist - kein eigener Abruf dafuer.
  // Kunden: sofort faellige Faelle plus alle noch offenen Service-Anfragen - leer, bis beide geladen sind.
  registriereNavZaehler({ freigaben: werkbankFragenOffen, zuschnitt: zuschnittOffen, bestellungen: () => bestellungenOffen({ art: 'ware' }),packen: musterPackenOffen, fragen: musterAnrufeOffen, kunden: () => kundenMenueZahl(faelleFuerMenue(), kunden.serviceanfragen) });
  parseRoute();
  ladenRouteAbgleichen();
  uebergabeRouteAbgleichen();
  postRouteAbgleichen();
  bindEvents();
  renderThemeButton();
  await loadSession();
  await loadCapabilities();
  zeichneDashboards();
  // Betriebsdaten (Bestellungen, Kunden, Lexikon) holt die offene Seite selbst nach. Der erste Stand wird
  // schon jetzt gefragt, neben den Aufgaben: kommt er vor dem ersten Zeichnen an, laedt die Startseite
  // ihre Arbeitsdaten nur einmal. Haengt der Abruf (Dienst startet neu), wird nach 1,5 s trotzdem gezeichnet.
  const ersterStand = starteDatenstand();
  await loadData();
  await Promise.race([ersterStand, new Promise(fertig => setTimeout(fertig, 1500))]);
  renderSyncChip();
  if (state.route.view === 'aktivitaet') { await ladeAktivitaetsdaten(); }
  render();
  if (state.route.view === 'lexikon' && !state.route.params.get('handle')) $('#main input[data-param="lq"]')?.focus();
  loadAgentRuns().then(() => { if (state.agentRuns) render(); });
  // Antwort auf eine eigene Fehlermeldung? Eine Zeile unten, Zahl am Knopf.
  pruefeAntworten();
  setInterval(() => refresh({ silent: true }), CONFIG.refreshMs);
  starteDienstversion();
  starteNachOben();
}

init();
