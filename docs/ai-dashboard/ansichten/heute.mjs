import { musterAutomatikBlock, musterAutomatikZeile } from '../bausteine/muster-bestellanzeige.mjs';
/**
 * Ansicht "Heute" (#/heute): standardmaessig Shop-Arbeit mit Warenkunden zuerst.
 * Die ausdruecklichen Alltagssichten behalten die seit 2026-10-19 gebuendelte Arbeitsliste
 * (Inhaber: "zu unuebersichtlich"; Codex-Audit: dieselbe Sache stand bis zu dreimal da):
 *
 *   1. "Heute zu erledigen" - N ist genau die Zahl der Zeilen darunter. Jede Zeile: was, fuer
 *      wen, eine Zeile Kontext, genau ein Knopf. To-dos (lib/todos.mjs), Nachfragen, bei denen
 *      ein Mensch ran muss (lib/muster-nachfassen.mjs), neue Service-Anfragen und "In Shopify noch offen" (einkauf/shopify-abgleich.mjs).
 *   2. "Im Hintergrund" - was ohne uns laeuft, je eine ruhige Zeile zum Aufklappen:
 *      "wartet auf Lieferant/Kunde" (die Spalte "Wir sind dran" ist die Liste oben selbst)
 *      und der Datenstand. Die automatischen Muster-Nachfragen (Karte aus heute/muster-nachfassen.mjs)
 *      stehen seit 07.11.2026 unter Kunden › Kunden nach Produkt fragen (w-284); hier bleiben
 *      nur ihre Warnungen als To-do (Versandfehler, Postfach-Suche, Hinweise) mit Link dorthin.
 *   3. Laden und Montage (heute/laden.mjs) - nur, wenn verbunden. Kennzahlen nur beim Inhaber.
 *
 * Entfallen am 2026-10-19: das zweite Suchfeld (die Suche oben findet auch Produkte), die
 * Sprungfelder (die Zahlen stehen jetzt an den Sicht-Chips), die Spalte "Wir sind dran" und
 * die leeren Bloecke "Laden nicht eingerichtet"/"Montage noch nicht verbunden".
 *
 * Shop-Übersicht (Standard ohne `sicht`, Seitentitel "Heute"): zuerst die Warenkennzahl
 * (heute/warenkennzahl.mjs, nur Inhaber), dann die Kacheln "Meine Aufgaben" (heute/meine-aufgaben.mjs,
 * nicht fuer "lesen") und die offenen Warenbestellungen. Wo eine Kachel die Zahl traegt, steht sie in
 * der Blockueberschrift darunter nicht noch einmal. Der Block "Probleme" (w-206) ist seit 08.12.2026
 * entfernt (Inhaber); Rotes steht in der Gesamtübersicht, Gelbes und Normales hinter "Weitere Bereiche".
 *
 * To-dos werden nicht erfasst, sondern abgeleitet - diese Datei laedt und zeichnet nur.
 */
import {
  leiteTodosAb, werWartet, sichtFuer, sortiereTodos, alterText, SICHT_LABEL,
} from '../lib/todos.mjs';
import { versandLaeuft, teileNachfassen, nachfassTodo } from '../lib/muster-nachfassen.mjs';
import { state } from '../kern/zustand.mjs';
import { esc, fmtDateTime, plural } from '../kern/helfer.mjs';
import { darfAnsicht } from '../kern/router.mjs';
import { istNurLesend } from '../kern/sitzung.mjs';
import { schnittJeBezahlter } from '../lib/kennzahlen.mjs';
import { stoerungState } from '../bausteine/karten.mjs';
import { ensureAktualisierung, aktualisierenButton, aktualisierungHealth } from '../bausteine/aktualisierung.mjs';
import { einkauf, ensureEinkaufAuftragsstatus, ensureEinkaufKennzahlen, ensureEinkaufBestellungen, kundeUndOrt } from './einkauf/auftragsfluss.mjs';
import { lieferantName as lieferantAnzeige } from '../lib/einkauf-lieferanten.mjs';
import { hinweisText } from './einkauf/bestellungen.mjs';
import { kunden } from './kunden/gemeinsam.mjs';
import { ensureMusterPacken } from './kunden/muster-packen.mjs';
import { ensureMusterAnrufe, musterAnrufeOffen } from './kunden/muster-anrufe.mjs';
import { werkbankFragenZeile } from './freigaben.mjs';
import { vorbereitetBlock, ensureFreigabenListe, vorbereitetOffen, darfVorbereitet } from '../bausteine/vorbereitet-liste.mjs';
import { bestellungenOffen, stornoIds, belegWarnung } from './kunden/bestellungen.mjs';
import { ensureKundenBestellungen } from './kunden/bestellungen.mjs';
import { ensureKundenRueckrufe } from './kunden/rueckrufe.mjs';
import { ensureKundenFaelle } from './kunden/faelle.mjs';
import { darfLexware, ensureLexwareAngebote, lexwareFaelligAnzahl, lexwareWartenAnzahl } from './kunden/angebote.mjs';
import { ensureServiceanfragen } from './kunden/serviceanfragen.mjs';
import { heuteLaden, heuteMontage, ladenKachel, ensureLadenZahlen } from './heute/laden.mjs';
import { shopwache, ensureShopwache } from './shopwache.mjs';
import { ensureAkquise, akquiseFaellig } from './akquise.mjs';
import { ensureHausverwaltungen, hausverwaltungenFaellig } from './hausverwaltungen.mjs';
import { ausschreibungen, ensureAusschreibungen, ausschreibungenQuelle } from './ausschreibungen.mjs';
import { heuteDaten, ensureHeuteLieferanten, ensureHeuteAufgaben, ensureHeuteMusterTexte, ensureHeuteAmpel } from './heute/daten.mjs';
import { musterNachfassenStand } from './heute/muster-nachfassen.mjs';
import { NACHFRAGE_MAILS_HREF } from '../lib/nachfrage-mails.mjs';
import { shopifyAbgleich, ensureShopifyAbgleich, shopifyAbgleichTodos } from './einkauf/shopify-abgleich.mjs';
import { veralteteQuellen, datenstandTodo } from '../lib/datenstand.mjs';
import { buendleStoerungen, betriebTodos } from '../lib/stoerungen.mjs';
import { meldeRotstand, markiereRotdauer, rotdauerText } from './heute/rotstand.mjs';
import { startBestellarbeit } from '../lib/start-bestellarbeit.mjs';
import { bestellarbeitBlock } from './heute/bestellarbeit.mjs';
import { arbeitsquellenStand } from '../lib/arbeitsquellen.mjs';
import { kontrollGruende } from '../lib/shop-bestellarbeit.mjs';
import { warenbestellungenBlock } from './heute/warenbestellungen.mjs';
import { selbstAbschickenStand, selbstAbschickenBlock } from './heute/selbst-abschicken.mjs';
import { shopNacharbeitBlock } from './heute/shop-nacharbeit.mjs';
import { aufraeumenBlock } from './heute/aufraeumen.mjs';
// Belege bleiben geladen: "Nachfassen" laesst Posten mit AB/Lieferschein weg (lib/todos.mjs belegZu).
import { belege, ensureBelege } from './einkauf/belege.mjs';
import { angeboteZeile, inhaberZeile, nebenbereichZusatz } from './heute/inhaber-zeile.mjs';
import { restrollenZeile } from './heute/restrollen.mjs';
import { warenkennzahlBlock } from './heute/warenkennzahl.mjs';
import { meineAufgabenBlock } from './heute/meine-aufgaben.mjs';
import { seitGesternKarte, ensureSeitGestern, ueb } from '../bausteine/uebergabe.mjs';
import { kundenanliegen } from '../lib/kundenanliegen.mjs';
import { kundenanliegenZeile } from './heute/kundenanliegen.mjs';

const TODOS_SICHTBAR = 3;      // Bestellarbeit zuerst, weitere Aufgaben bleiben kurz und vollstaendig erreichbar.
const SPALTE_SICHTBAR = 8;

/** Sichten mit Chip beim Inhaber; "inhaber" (fruehere Fokus-Sicht) aus alten Links wird "alles". */
const INHABER_SICHTEN = ['laden', 'website', 'buero', 'technik', 'alles'];
/** Sichten ohne Laden-Arbeit: keine Nachfragen, Belege, Restrollen und kein Block Laden & Montage. */
const OHNE_LADEN = ['website', 'buero', 'technik'];

const WARTE_SPALTEN = [
  ['lieferant', 'Beim Lieferanten', 'Muster oder Ware bestellt'],
  ['kunde', 'Beim Kunden', 'prüft Muster, zahlt oder entscheidet'],
];

function benutzer() { return state.session?.benutzer || null; }
function istInhaber() { const r = benutzer()?.rolle; return !r || r === 'inhaber'; }
/** Mitarbeiter (2026-10-21): eine einzige Liste, nur Ladenarbeit, kein Hintergrund und keine Technik. */
function istMitarbeiter() { return benutzer()?.rolle === 'mitarbeiter'; }

/** Alles, was die To-do-Ableitung braucht - in der Form, wie es die Endpunkte liefern. */
function quellen() {
  return {
    bestellzeilen: kunden.bestellungen?.verfuegbar ? kunden.bestellungen.zeilen : [],
    statusAlle: einkauf.auftragsstatus?.positionen || {},
    // Null, solange die Belege fehlen: dann sagt kein To-do "kein zugeordneter Beleg".
    belegZeilen: darfAnsicht('einkauf') && belege.daten?.verfuegbar ? belege.daten.zeilen : null,
    schwellen: heuteDaten.lieferanten?.schwellen,
    lieferanten: heuteDaten.lieferanten?.lieferanten || [],
    rueckrufe: kunden.rueckrufe?.verfuegbar ? kunden.rueckrufe.zeilen : [],
    faelle: kunden.faelle?.verfuegbar ? kunden.faelle.faelle : [],
    serviceanfragen: kunden.serviceanfragen?.eintraege || [],
    aufgaben: heuteDaten.aufgaben?.verfuegbar ? heuteDaten.aufgaben.eintraege : [],
    // Entwicklungsaufgaben und Shop-Wache sind Ansichten des Inhabers - nur er bekommt daraus To-dos.
    freigaben: istInhaber() ? state.tasks : [],
    shopwache: darfAnsicht('shopwache') ? shopwache.daten : null,
    akquise: darfAnsicht('akquise') ? akquiseFaellig() : [],
    hausverwaltungen: darfAnsicht('hausverwaltungen') ? hausverwaltungenFaellig() : [],
    // Fristen und Suchtreffer: Inhabersache (Server: NUR_INHABER).
    ausschreibungen: darfAnsicht('ausschreibungen') ? ausschreibungen.daten : null,
    kundentermine: darfAnsicht('einkauf') ? kundentermine() : [],
  };
}

/** Termine beim Kunden (Einkauf "Je Auftrag") mit Auftragsnummer und Kundenname. */
function kundentermine() {
  const d = einkauf.bestellungen;
  if (!d?.verfuegbar) return [];
  return Object.entries(d.kundentermine || {}).map(([orderId, t]) => {
    const a = (d.auftraege || []).find(x => String(x.id) === orderId);
    return a ? { orderId, termin: t.termin, auftragName: a.name, kundeName: kundeUndOrt(orderId).name || '' } : null;
  }).filter(Boolean);
}

/** Anzeigename je Lieferant aus den Stammdaten; ohne Stammdaten der neutrale Ersatz. */
function lieferantName(id) {
  return lieferantAnzeige(id, heuteDaten.lieferanten?.lieferanten || []);
}

/** Welche Sicht? Inhaber waehlt per Chip (Standard Laden, Inhaberentscheidung 2026-10-01), alle anderen bekommen ihre. */
function gewaehlteSicht(aufgaben) {
  // Website-/Technik-Eintraege gehoeren nicht auf die Liste eines Mitarbeiters (Wunsch 2026-10-21).
  if (istMitarbeiter()) return 'laden';
  if (!istInhaber()) return sichtFuer(benutzer(), aufgaben);
  const roh = state.route.params.get('sicht');
  const sicht = roh === 'inhaber' ? 'alles' : roh;
  return INHABER_SICHTEN.includes(sicht) ? sicht : 'laden';
}

/**
 * Nachfragen bei Musterkunden: wer muss selbst ran, was laeuft automatisch? Muster nachfassen
 * macht der Laden (Inhaberentscheidung 2026-10-10) - in der Website-Sicht nicht.
 */
function nachfassStand(sicht) {
  const alle = musterNachfassenStand();
  const t = heuteDaten.musterTexte;
  const laeuft = versandLaeuft(t);
  // Solange die Antwort fehlt, ist offen, ob der Lauf verschickt - dann lieber nichts als To-do zeigen,
  // was gleich von selbst rausgeht (die Zeile "Im Hintergrund" sagt "Lade …").
  const teile = laeuft === null ? { mensch: [], automatisch: alle.offen, ohneWeg: [] } : teileNachfassen(alle.offen, { automatisch: laeuft });
  const sichtbar = !OHNE_LADEN.includes(sicht);
  const lauf = t?.versand?.letzterLauf;
  return {
    alle: sichtbar ? alle : { offen: [], erledigt: [], abgemeldet: [] },
    laeuft,
    mensch: sichtbar ? teile.mensch.filter(e => !(laeuft === null && e.kontakt?.weg === 'email')) : [],
    automatisch: sichtbar ? teile.automatisch : [],
    ohneWeg: sichtbar ? teile.ohneWeg : [],
    versandFehler: sichtbar && laeuft && lauf?.fehler > 0 ? lauf : null,
    antwortHinweise: sichtbar ? t?.antwortHinweise || [] : [],
    abgleichFehler: sichtbar ? t?.abgleichFehler || null : null,
    alleOffen: alle.offen,
  };
}

/** Der Versandlauf hatte Fehler: das muss jemand ansehen - eine Zeile, nicht je Kunde. */
function versandFehlerTodo(lauf) {
  return {
    id: 'nachfassen-versand', art: 'nachfassen_versand', bereich: 'laden', ton: 'warn', alterTage: null,
    titel: `Muster-Nachfragen: ${plural(lauf.fehler, 'E-Mail', 'E-Mails')} nicht verschickt`,
    kontext: `letzter Lauf ${fmtDateTime(lauf.am)} · ${lauf.verschickt || 0} verschickt`,
    knopf: { text: 'Ansehen', href: NACHFRAGE_MAILS_HREF },
  };
}

/** Antworten mit mehr als "Abmelden", abgelehnte Zustellungen oder eine gescheiterte Postfach-Suche: eine Zeile, die Karte zeigt die Einzelheiten. */
function postfachAbgleichTodo(nf) {
  const n = nf.antwortHinweise.length;
  if (!n && !nf.abgleichFehler) return [];
  return [{
    id: 'nachfassen-postfach', art: 'nachfassen_versand', bereich: 'laden', ton: 'warn', alterTage: null,
    titel: nf.abgleichFehler ? 'Muster-Nachfragen: Postfach-Suche fehlgeschlagen, es geht nichts raus' : `Muster-Nachfragen: ${plural(n, 'Hinweis', 'Hinweise')} aus dem Postfach`,
    kontext: nf.abgleichFehler || 'Abmeldungen sind eingetragen, abgelehnte Zustellungen nicht gesperrt. Bitte lesen.',
    knopf: { text: 'Ansehen', href: NACHFRAGE_MAILS_HREF },
  }];
}

/** Der taegliche Einstieg ist die Shop-Arbeit; alte Alltagssichten bleiben explizit erreichbar. */
export function viewHeute() {
  const sicht = state.route.params.get('sicht');
  return [...INHABER_SICHTEN, 'inhaber'].includes(sicht) ? viewAlltag() : viewShop();
}

/**
 * "Vorbereitet - nur noch pruefen" (Inhaber 2026-12-03, "damit der Inhaber nicht der Engpass ist"): derselbe Baustein wie
 * unter "Entscheidungen", aber nur die Laden-Arten (Einkauf klaeren, Antwort-Entwurf pruefen ... - der Server filtert,
 * `fuer=laden`) und nur, wenn etwas ansteht. Bis 23.12.2026 nur fuer die Rolle "mitarbeiter" - am Laden-PC (Notzugang)
 * stand dann nichts, und die Zeile darunter meldete "keine Entscheidung offen" (Paket CC-ROLLEN-BAU).
 */
function ladenVorbereitet() {
  if (!darfVorbereitet()) return '';
  ensureFreigabenListe({ fuer: 'laden' });
  return vorbereitetBlock({ kompakt: true, fuer: 'laden' });
}

function viewShop() {
  ensureKundenBestellungen(); ensureEinkaufAuftragsstatus(); ensureEinkaufBestellungen();
  ensureHeuteLieferanten(); ensureMusterPacken(); ensureMusterAnrufe(); ensureAktualisierung(); ensureServiceanfragen();
  if (darfAnsicht('onlineshop')) ensureHeuteAmpel();
  const nf = nachfassStand('laden');
  // Versandfehler und vorhandene Nachfragen sind Kerngeschaeft, auch ohne allgemeine Aufgaben.
  ensureHeuteMusterTexte();
  const arbeit = startBestellarbeit({ daten: einkauf.bestellungen,
    statusAlle: einkauf.auftragsstatus, lieferanten: heuteDaten.lieferanten });
  // Was wir selbst zuschneiden, packen und verschicken (#1995) - direkt unter den Warenbestellungen.
  const selbst = selbstAbschickenStand({ daten: kunden.bestellungen, statusAlle: einkauf.auftragsstatus });
  // Block "Probleme" entfernt (Inhaber 08.12.2026: wurde nicht genutzt, zu unruhig). Rotes steht weiter in der
  // Gesamtuebersicht (#/heute?sicht=alles); alte Bestellungen stehen dafuer wieder vollstaendig unter "Aufräumen".
  // Nur bei Stoerung oder Klaerung; was geklappt hat, steht als Zeile "Musterautomatik" im Hintergrund (#1996).
  const klaerung = musterAutomatikBlock(kunden.bestellungen, Date.now());
  const lesend = istNurLesend();
  // Die Kacheln tragen die Zahlen - die Ueberschriften darunter wiederholen sie dann nicht.
  const ohneZahl = !lesend;
  return `<div class="heute shop-start">
    <header class="heute-geschaeft-kopf shop-start-kopf"><h1 class="visually-hidden">Heute</h1>
      <p>Hier erledigst du Warenbestellungen, Muster und Versand. Zahlende Warenkunden kommen zuerst.</p>
    </header>
    ${warenkennzahl()}
    ${/* Morgens zuerst: Uebergabe vom Vorabend und was seitdem neu ist; abends der Knopf "Feierabend-Übergabe" (23.12.2026). */ ''}
    ${seitGestern()}
    ${kundenanliegenBlock()}
    ${lesend ? '' : meineAufgabenBlock({ bestellungen: kunden.bestellungen, selbst, arbeit, pack: kunden.musterPacken, stornos: stornoIds() })}
    ${warenbestellungenBlock({ daten: kunden.bestellungen, lesend, lieferantName, ohneZahl, stornos: stornoIds(), warnungFuer: belegWarnung, gewinn: darfAnsicht('onlineshop') ? heuteDaten.ampel : null })}
    ${selbstAbschickenBlock(selbst, { lesend, ohneZahl })}
    ${ladenVorbereitet()}
    ${werkbankFragenZeile()}
    ${inhaberUeberblick()}
    ${bestellarbeitBlock({ arbeit, pack: kunden.musterPacken, anrufe: musterAnrufeOffen(), lesend, nurMuster: true, ohneZahl })}
    ${aufraeumenBlock({ daten: kunden.bestellungen, lesend: istNurLesend() })}
    ${/* Abgespeckt (#2143): Nachfassen, Musterautomatik und Datenstand hinter einem Klick; Rotes steht in der Gesamtuebersicht. */ ''}
    <details class="shop-nebenbereiche" data-collapsible="shop-weiteres"${weiteresOffen() ? ' open' : ''}><summary>Automatik und Datenstand: Musterautomatik, Nachfassen${klaerung ? ' · Musterautomatik: Klärung nötig' : ''}</summary>
    ${klaerung}
    ${shopNacharbeitBlock({ bestellungen: kunden.bestellungen, nachfassen: nf.alle, texte: heuteDaten.musterTexte })}
    <section class="shop-werkzeuge" aria-label="Shop-Werkzeuge">
      <a class="btn" href="#/kunden?tab=musterwirkung">Lohnen sich die Muster?</a>
    </section>
    ${/* Wie in den Alltagssichten mit Ueberschrift - Hilfe und Begriffe nennen die Zeilen "Im Hintergrund" (#1996). */ ''}
    <section class="heute-hintergrund" aria-labelledby="heuteHg"><h2 id="heuteHg">Im Hintergrund</h2>${musterAutomatikZeile(kunden.bestellungen)}${darfAnsicht('sonderposten') ? restrollenZeile() : ''}${datenstandZeile('shop')}</section>
    </details>
    <details class="shop-nebenbereiche"><summary>Weitere Bereiche: Laden, Aufgaben und Technik${nebenbereichZusatz(kunden.serviceanfragen)}</summary>
      <nav class="chips" aria-label="Weitere Bereiche">
        <a class="chip" href="#/heute?sicht=laden">Laden &amp; Anfragen</a>
        <a class="chip" href="#/organisation">Aufgaben</a>
        ${darfAnsicht('arbeit') ? '<a class="chip" href="#/arbeit">Technik</a>' : ''}
        <a class="chip" href="#/heute?sicht=alles">Alles auf einer Seite</a>
      </nav>
    </details>
  </div>`;
}

/** "Seit gestern" mit Feierabend-Uebergabe (bausteine/uebergabe.mjs) - dieselbe Karte wie in der Laden-Ansicht. */
function seitGestern() {
  ensureSeitGestern();
  return seitGesternKarte(ueb.uebersicht);
}

/**
 * Zeile "Kundenanliegen" (23.12.2026): Rueckrufe, Storno vom Lieferanten, Muster nicht lieferbar, neue
 * Verlegeanfragen als Zahlen mit Sprung in die Liste. Zaehlt mit denselben Regeln wie die Listen (lib/kundenanliegen.mjs).
 */
function kundenanliegenBlock() {
  ensureKundenRueckrufe(); ensureServiceanfragen();
  const belegeSichtbar = darfAnsicht('einkauf');
  if (belegeSichtbar) ensureBelege();
  const todos = kunden.bestellungen?.verfuegbar ? leiteTodosAb(quellen(), { ...todoOptionen('laden'), alle: true }) : null;
  return kundenanliegenZeile(kundenanliegen({
    rueckrufe: kunden.rueckrufe, belege: belegeSichtbar ? belege.daten : undefined, todos, serviceanfragen: kunden.serviceanfragen,
  }));
}

/** Auf/Zu merkt ereignisse.mjs je Abschnitt (data-collapsible); ohne Wahl zu. */
function weiteresOffen() {
  try { return localStorage.getItem('tp-heute-shop-weiteres') === '1'; } catch { return false; }
}

/** Umsatzzahlen sieht nur der Inhaber (NUR_INHABER im Server); alle anderen beginnen mit den Warenbestellungen. */
function warenkennzahl() {
  if (!istInhaber()) return '';
  ensureEinkaufKennzahlen();
  return warenkennzahlBlock(einkauf.kennzahlen);
}

/** Angebote zum Nachfassen fuer Mitarbeiter: dieselbe Rollenregel wie die Liste (darfLexware; Inhaber 23.12.2026: Mitarbeiter ja, "lesen" nein). */
function angeboteFuerMitarbeiter() {
  if (!darfLexware()) return '';
  ensureLexwareAngebote();
  return kunden.lexware?.verfuegbar ? angeboteZeile({ lexwareFaellig: lexwareFaelligAnzahl(), lexwareWarten: lexwareWartenAnzahl() }) : '';
}

/** Inhaber: Shop, Entscheidungen und Frist in einer Zeile; die weiteren Kennzahlen klappen darunter auf. */
function inhaberUeberblick() {
  if (!istInhaber()) return angeboteFuerMitarbeiter();
  ensureEinkaufKennzahlen();
  if (darfAnsicht('shopwache')) ensureShopwache();
  ensureLexwareAngebote();
  const kzOffen = Boolean(state.route.params.get('kz'));
  return inhaberZeile({
    shop: darfAnsicht('shopwache') ? shopwache.daten : undefined,
    tasks: state.tasks, aufgabenGeladen: Boolean(state.raw), kzOffen,
    lexwareFaellig: kunden.lexware?.verfuegbar ? lexwareFaelligAnzahl() : null,
    vorbereitet: darfVorbereitet() ? vorbereitetOffen({ fuer: 'laden' }) : null,
    lexwareWarten: kunden.lexware?.verfuegbar ? lexwareWartenAnzahl() : 0,
  }) + (kzOffen ? kennzahlenBlock() : '');
}

function viewAlltag() {
  ensureMusterPacken();
  ensureKundenBestellungen(); ensureEinkaufAuftragsstatus(); ensureKundenRueckrufe(); ensureKundenFaelle();
  ensureServiceanfragen(); ensureHeuteLieferanten(); ensureHeuteAufgaben(); ensureAktualisierung();
  ensureLadenZahlen(); ensureShopifyAbgleich();
  if (istInhaber()) ensureEinkaufKennzahlen();
  if (darfAnsicht('shopwache')) ensureShopwache();
  if (darfAnsicht('akquise')) ensureAkquise();
  if (darfAnsicht('hausverwaltungen')) ensureHausverwaltungen();
  if (darfAnsicht('ausschreibungen')) ensureAusschreibungen();
  if (darfAnsicht('einkauf')) { ensureBelege(); ensureEinkaufBestellungen(); }

  const q = quellen();
  const sicht = gewaehlteSicht(q.aufgaben);
  const opt = todoOptionen(sicht);
  const nf = nachfassStand(sicht);
  // Immer laden: auch ohne faellige Nachfrage kann ein Hinweis aus dem Postfach-Abgleich anstehen.
  ensureHeuteMusterTexte();
  const roh = todosDerSicht(sicht, q, nf, opt).liste;
  // Vortagesstand: "neu" und "seit N Tagen rot" an den roten Zeilen. Rolle "lesen" meldet nicht (Schreibweg).
  if (!istNurLesend()) meldeRotstand(roh.filter(t => t.ton === 'crit').flatMap(t => t.teilIds || [t.id]).filter(Boolean));
  const liste = markiereRotdauer(roh);
  // Chip-Zahlen zaehlen dasselbe wie die Liste: To-dos der Sicht plus Nachfragen und Belege (Laden).
  const chips = istInhaber() ? chipZahlen(q) : null;
  const wartet = werWartet(q, { ...opt, nachfassen: new Set(nf.alleOffen.map(e => e.orderId)) });

  // "Seit gestern" gehoert zur Ladenarbeit - in den Sichten Website und Buero nicht.
  const karte = OHNE_LADEN.includes(sicht) ? '' : seitGestern();
  if (istMitarbeiter()) {
    return `<div class="heute heute-einfach">
    ${kopf(liste.length, sicht, null)}
    ${karte}
    ${bestellEinstieg()}
    ${todoListe(liste)}
  </div>`;
  }

  return `<div class="heute">
    ${kopf(liste.length, sicht, chips)}
    ${karte}
    ${/* Technik (GitHub-Freigaben) hat mit Muster und Bestellungen nichts zu tun - dort nur die Liste. */ sicht === 'technik' ? '' : bestellEinstieg()}
    ${todoListe(liste)}
    ${hintergrund(wartet, sicht)}
    ${state.route.params.get('ww') ? werWartetBlock(wartet) : ''}
    ${OHNE_LADEN.includes(sicht) ? '' : ladenUndMontage()}
    ${istInhaber() ? kennzahlenBlock() : ''}
  </div>`;
}

/** Optionen der Ableitung: der Inhaber sieht in jeder Sicht alles darin - nicht nur, was ihm zugewiesen ist. */
function todoOptionen(sicht) {
  const b = benutzer();
  // Technik-Freigaben: Knopf "Ansehen & freigeben" fuer jeden mit Rolle inhaber, auch am Notzugang - wie bisher
  // (Server: darfPfad nach Rolle). Die Sperre am Notzugang ist ein eigener Entwurf (PR 3520).
  return { sicht, ich: heuteDaten.aufgaben?.ich || b?.kuerzel || b?.name || null, alle: istInhaber(), lieferantName, klartext: hinweisText };
}

/**
 * Die To-do-Liste einer Sicht: abgeleitete To-dos (lib/todos.mjs) plus die Zeilen, die nur diese
 * Ansicht kennt - Nachfragen, bei denen ein Mensch ran muss, Versandfehler, Lieferantenbelege,
 * der Abgleich mit Shopify und der veraltete Datenstand (Inhaber). Nachfragen und Belege gehoeren
 * zum Laden; die Laden-Zahl am Chip zaehlt sie auch, wenn gerade die Website-Sicht offen ist,
 * deshalb kommt `eigeneLaden` getrennt zurueck. Shop-Übersicht und Alltagssichten rechnen hier
 * dasselbe - was dort rot ist, ist es auch oben auf der Startseite.
 */
function todosDerSicht(sicht, q, nf, opt = todoOptionen(sicht)) {
  const nfLaden = OHNE_LADEN.includes(sicht) ? nachfassStand('laden') : nf;
  const eigeneLaden = [
    ...nfLaden.mensch.map(e => nachfassTodo(e, { ansehenHref: NACHFRAGE_MAILS_HREF })),
    ...(nfLaden.versandFehler ? [versandFehlerTodo(nfLaden.versandFehler)] : []),
    ...postfachAbgleichTodo(nfLaden),
    // Lieferantenpost und "Rechnung weicht ab" stehen seit 08.12.2026 nicht mehr in der Liste (Inhaber).
    // Im Dashboard abgehakt, in Shopify offen (#1424) - je Bestellung eine Zeile mit "In Shopify nachbuchen".
    ...shopifyAbgleichTodos(Date.now(), { lieferantName }),
    // Veraltete Daten: ein To-do fuer den Inhaber, bis der Sync-Dienst wieder liefert (lib/datenstand.mjs).
    ...(istInhaber() ? datenstandTodo(veralteteQuellen(einkauf.aktualisierung)) : []),
  ];
  const eigene = OHNE_LADEN.includes(sicht) ? [] : eigeneLaden;
  // Betriebsmeldungen (Dashboard-Update, Gedaechtnis) standen bis 03.12. nur unter Insights (w-506).
  const betrieb = istInhaber() && ['website', 'alles'].includes(sicht) ? betriebTodos(einkauf.aktualisierung?.betrieb) : [];
  // Mehrere technische Stoerungen werden eine Zeile "Technik: N Störungen" (lib/stoerungen.mjs).
  return { liste: buendleStoerungen(sortiereTodos([...leiteTodosAb(q, opt), ...eigene, ...betrieb])), eigeneLaden };
}

/**
 * Chip-Zahlen zaehlen genau die Zeilen der jeweiligen Sicht - seit der Buendelung der Stoerungen
 * (w-506) laesst sich das nicht mehr aus zaehleTodos plus Ladenzeilen addieren.
 */
function chipZahlen(q) {
  return Object.fromEntries(INHABER_SICHTEN.map(k => [k, todosDerSicht(k, q, nachfassStand(k)).liste.length]));
}

function kopf(anzahl, sicht, chips) {
  const datum = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const umschalter = chips
    ? `<span class="heute-sicht" role="group" aria-label="Bereich wählen">${INHABER_SICHTEN.map(k => `<a href="#/heute?sicht=${k}" ${k === sicht ? 'aria-current="true"' : ''}>${esc(SICHT_LABEL[k])} <b>${chips[k]}</b></a>`).join('')}</span>`
    : istMitarbeiter() ? '' : `<span>Bereich ${esc(SICHT_LABEL[sicht] || sicht)}</span>`;
  return `<header class="heute-kopf">
    <div class="heute-titel">
      <h1 class="visually-hidden">Heute</h1>
      <p><span>${esc(datum)}</span>${umschalter}</p>
    </div>
  </header>`;
}

/** @param {string} [unten]  ganze Zeile unter Text und Knopf (Aufraeumfall am Problem-Eintrag, #1996) */
function todoZeile(t, erste, unten = '') {
  const k = t.knopf;
  const klasse = `btn btn-sm${erste ? ' btn-primary' : ''}`;
  // k.schritt: Zeitleisten-Schritt direkt ausloesen (z. B. "Erledigt – Kunde hat Muster");
  // der Klick laeuft ueber zeitleisteKlick (ansichten/kunden/zeitleiste.mjs). Rolle "lesen" bekommt den Link.
  // k.nachbuchen: "In Shopify nachbuchen" direkt in der Zeile (shopifyAbgleichKlick, einkauf/shopify-abgleich.mjs).
  // k.abhaken: aus der Bestellung entfernte Artikel abhaken (Dialog, ebenfalls einkauf/shopify-abgleich.mjs).
  // Ohne Knopf (z. B. Ausschreibung ohne gueltigen Link) keine Schaltflaeche.
  const knopf = !k ? ''
    : k.kopiertext
    ? `<button type="button" class="${klasse}" data-kopiertext="${esc(k.kopiertext)}">${esc(k.text)}</button>`
    : k.nachbuchen && !istNurLesend()
    ? `<button type="button" class="${klasse}" data-shopify-nachbuchen="${esc(k.nachbuchen)}" title="Bucht diese Artikel in Shopify als versendet – ohne Mail an den Kunden">${esc(k.text)}</button>`
    : k.abhaken && !istNurLesend()
    ? `<button type="button" class="${klasse}" data-entfernt-abhaken="${esc(k.abhaken)}" title="Erst beim Lieferanten stornieren, dann hier mit Notiz abhaken">${esc(k.text)}</button>`
    : k.aufgabe
    ? `<button type="button" class="${klasse}" data-open="${esc(k.aufgabe)}" data-primary="1">${esc(k.text)}</button>`
    : k.vertreter
    ? `<button type="button" class="${klasse}" data-bl-vertreter="${esc(k.vertreter)}">${esc(k.text)}</button>`
    : k.schritt && !istNurLesend()
      ? `<button type="button" class="${klasse}" data-zl-schritt="${esc(k.schritt.aktion)}" data-zl-order="${esc(k.schritt.orderId)}">${esc(k.text)}</button>`
      : `<a class="${klasse}" href="${esc(k.href)}">${esc(k.schritt || k.nachbuchen || k.abhaken ? 'Ansehen' : k.text)}</a>`;
  const alter = t.alterTage === null || t.alterTage === undefined ? '' : `<span class="heute-alter ${esc(t.ton)}">${esc(alterText(t.alterTage, t.alterBezug))}</span>`;
  return `<div class="heute-todo ${esc(t.ton)}" data-todo="${esc(t.art)}">
    <div class="heute-todo-text"><div class="t">${t.neuSeit ? `<span class="heute-neu" title="${esc(`Neu rot ${t.neuSeit}`)}">neu</span> ` : ''}${esc(t.titel)}</div><div class="s">${esc(t.kontext)}</div>${t.rotTage ? (d => `<div class="heute-rotdauer${d.lang ? ' lang' : ''}">${esc(d.text)}</div>`)(rotdauerText(t.rotTage)) : ''}</div>
    ${alter}${knopf}${unten}
  </div>`;
}

/**
 * Welche Quellen fehlen? Dann ist die Liste unvollstaendig - "Alles erledigt" waere eine
 * Behauptung ohne Grundlage (Codex-Audit Punkt 4).
 */
function arbeitsstandHeute() {
  const teile = [
    ['Bestellungen', kunden.bestellungen], ['Einkaufsstand', einkauf.auftragsstatus],
    ['Rückrufe', kunden.rueckrufe], ['Kundenfälle', kunden.faelle],
    ['Service-Anfragen', kunden.serviceanfragen], ['Aufgaben', heuteDaten.aufgaben],
    ['Abgleich mit Shopify', shopifyAbgleich.daten],
  ];
  if (darfAnsicht('einkauf')) teile.push(['Einkaufsdaten', einkauf.bestellungen]);
  if (darfAnsicht('ausschreibungen')) teile.push(['Ausschreibungen', ausschreibungenQuelle()]);
  return arbeitsquellenStand(teile);
}

function todoListe(todos) {
  const stand = arbeitsstandHeute();
  const fehlen = stand.fehlt;
  const stoerung = [kunden.bestellungen, kunden.rueckrufe, heuteDaten.aufgaben, kunden.serviceanfragen].find(d => d?.fehler);
  let inhalt;
  if (todos.length) {
    const oben = todos.slice(0, TODOS_SICHTBAR);
    const rest = todos.slice(TODOS_SICHTBAR);
    inhalt = oben.map((t, i) => todoZeile(t, i === 0)).join('')
      + (rest.length ? `<details class="heute-rest"><summary>${TODOS_SICHTBAR} von ${todos.length} – alle anzeigen</summary>${rest.map(t => todoZeile(t, false)).join('')}</details>` : '');
  } else if (stand.laedt.length) inhalt = `<div class="heute-leer">Aufgaben werden noch geladen …</div>`;
  else if (fehlen.length) inhalt = `<div class="heute-leer">Gerade nichts zu sehen – aber die Liste ist unvollständig.</div>`;
  else inhalt = `<div class="heute-leer"><strong>Keine weiteren Aufgaben offen.</strong></div>`;
  return `<h2 class="heute-weitere-titel">Weitere Aufgaben heute <span class="muted">(${stand.vollstaendig ? '' : 'bisher '}${todos.length})</span></h2><section class="heute-todos" aria-label="Heute zu erledigen">${inhalt}</section>
    ${stand.laedt.length ? `<p class="heute-unvollstaendig" role="status">Die Liste wird noch ergänzt: ${esc(stand.laedt.join(', '))}.</p>` : ''}
    ${fehlen.length ? `<p class="heute-unvollstaendig" role="status"><b>Liste unvollständig:</b> ${esc(fehlen.join(', '))} ${fehlen.length === 1 ? 'konnte' : 'konnten'} nicht geladen werden. ${kunden.bestellungen?.verfuegbar === false && kunden.bestellungen.hinweis ? esc(kunden.bestellungen.hinweis) : ''}</p>` : ''}
    ${stoerung ? stoerungState(stoerung, 'Ein Teil der Daten') : ''}`;
}

/**
 * "Im Hintergrund": was ohne uns laeuft - je eine ruhige Zeile, aufklappbar ueber einen
 * Routenparameter (ww = wartet auf andere), damit ein Neuzeichnen nichts zuklappt. Die Zeile
 * "Muster-Nachfragen" ist seit 07.11.2026 unter Kunden › Kunden nach Produkt fragen (w-284).
 */
function hintergrund(wartet, sicht) {
  const zeilen = [];
  const auf = key => Boolean(state.route.params.get(key));
  const umschalten = (key, text) => `<button type="button" class="heute-hg-knopf" data-param="${key}" data-value="${auf(key) ? '' : '1'}" aria-expanded="${auf(key)}">${auf(key) ? 'Zuklappen' : text}</button>`;

  const lieferant = wartet.lieferant.length;
  const kunde = wartet.kunde.length;
  if (lieferant || kunde) {
    zeilen.push(`<div class="heute-hg-zeile"><span class="heute-hg-name">Wartet auf andere</span><span class="heute-hg-text">${esc([lieferant ? `${lieferant} beim Lieferanten` : null, kunde ? `${kunde} beim Kunden` : null].filter(Boolean).join(' · '))}</span>${umschalten('ww', 'Ansehen')}</div>`);
  }


  if (!OHNE_LADEN.includes(sicht) && darfAnsicht('sonderposten')) zeilen.push(restrollenZeile());
  zeilen.push(datenstandZeile(sicht));
  return `<section class="heute-hintergrund" aria-labelledby="heuteHg">
    <h2 id="heuteHg">Im Hintergrund</h2>
    ${zeilen.join('')}
  </section>`;
}

/** Datenstand: ruhig, solange alles stimmt; auffaellig nur bei veralteten Daten oder Fehlern. */
function datenstandZeile(sicht) {
  const a = einkauf.aktualisierung;
  if (!a) return '';
  // Rueckmeldungen aus „Ideen & Fragen“ zaehlen hier nicht: kein Shop-Datenstand, und belegt
  // waren sie nie - die Zeile stand dauerhaft auf „1 Stand noch nicht belegt“. Sie stehen unter Kennzahlen.
  // Betriebszeilen (Dashboard-Update, Gedaechtnis, Sicherung) sind kein Shop-Datenstand: sie stehen als
  // To-do oben (w-506) und zaehlten hier bis 03.12. noch einmal als "Datenquelle veraltet".
  const health = aktualisierungHealth().filter(h => h.quelle !== 'werkbank' && !h.betrieb);
  const probleme = health.filter(h => h.level === 'warn' || h.level === 'crit');
  const unbelegt = health.filter(h => h.level === 'info');
  const auffaellig = [...probleme, ...unbelegt];
  const bestellungen = a.teile?.bestellungen;
  const stand = bestellungen?.erfolg && bestellungen.zeitpunkt ? `Bestellungen Stand ${fmtDateTime(bestellungen.zeitpunkt)}` : '';
  const text = probleme.length
    ? `${plural(probleme.length, 'Datenquelle', 'Datenquellen')} veraltet oder mit Fehler${stand ? ` · ${stand}` : ''}`
    : unbelegt.length ? `${plural(unbelegt.length, 'Stand', 'Stände')} noch nicht belegt${stand ? ` · ${stand}` : ''}`
    : `Daten aktuell${stand ? ` · ${stand}` : ''}`;
  return `<div class="heute-hg-zeile heute-datenstand${probleme.length ? ' warn' : ''}" role="status">
    <span class="heute-hg-name"><span class="punkt" aria-hidden="true"></span>Daten</span>
    <span class="heute-hg-text">${esc(text)}${auffaellig.length && darfAnsicht('insights') ? ' · <a href="#/insights">ansehen</a>' : ''}</span>
    ${/* Der erklaerende Satz nur, wenn es etwas zu tun gibt - bei aktuellen Daten waere er Rauschen. */ ''}
    ${aktualisierenButton({ mitHinweis: probleme.length > 0 && sicht !== 'laden' })}
  </div>`;
}

function wartZeile(z) {
  // Abschliessen direkt von hier (erledigt, Testbestellung, hat sich erledigt): derselbe
  // Sammelschritt mit Rueckfrage wie "Kunde fertig" in der Bestellliste (data-bq-fertig).
  const fertig = z.orderId && !istNurLesend()
    ? `<button type="button" class="heute-wart-fertig" data-bq-fertig="${esc(z.orderId)}" title="Abschließen – erledigt oder Testbestellung. Verschwindet danach aus den Listen." aria-label="${esc(z.name)} abschließen">✓</button>`
    : '';
  return `<div class="heute-wart-zeile"><a class="heute-wart" href="${esc(z.href)}">
    <span class="heute-wart-text"><span class="t">${esc(z.name)}</span><span class="s">${esc(z.schritt)} · ${esc(z.zusatz)}</span></span>
    ${z.alterTage === null || z.alterTage === undefined ? '' : `<span class="heute-alter ${esc(z.ton)}">${esc(alterText(z.alterTage))}</span>`}
  </a>${fertig}</div>`;
}

/** Aufgeklappt: wer wartet beim Lieferanten, wer beim Kunden. "Wir sind dran" ist die Liste oben. */
function werWartetBlock(w) {
  const spalte = ([k, titel, unter]) => {
    const liste = w[k];
    return `<div class="heute-spalte">
      <div class="heute-spalte-kopf"><b>${liste.length}</b><div><span>${esc(titel)}</span><small>${esc(unter)}</small></div></div>
      ${liste.length ? liste.slice(0, SPALTE_SICHTBAR).map(wartZeile).join('') : '<div class="heute-leer klein">Niemand.</div>'}
      ${liste.length > SPALTE_SICHTBAR ? `<a class="heute-spalte-mehr" href="#/kunden?tab=bestellungen">+${liste.length - SPALTE_SICHTBAR} weitere</a>` : ''}
    </div>`;
  };
  return `<section class="heute-block" aria-labelledby="heuteWartet">
    <div class="heute-block-kopf"><h2 id="heuteWartet">Wartet auf andere</h2><span>nichts für uns zu tun, bis sich etwas tut</span><a href="#/kunden?tab=bestellungen">Alle Bestellungen</a></div>
    <div class="heute-spalten zwei">${WARTE_SPALTEN.map(spalte).join('')}</div>
  </section>`;
}

/**
 * Laden und Montage zeigen Zahlen aus den Apps - aber nur, wenn sie verbunden sind. Ein Block
 * "Nicht eingerichtet" auf der Startseite war Rauschen; eine Stoerung bleibt sichtbar.
 */
function ladenUndMontage() {
  const d = ladenKachel.daten;
  if (!d) return '';
  const verbunden = d.eingerichtet || d.fehler;
  return [
    verbunden ? heuteLaden() : '',
    verbunden && (d.montage || d.fehler) ? heuteMontage() : '',
  ].join('');
}

/** Schnitt je Bestellung mit Betrag, ohne reine Musterbestellungen; ohne solche Bestellung ein Strich. */
function schnittText(z, geld) {
  if (!z) return null;
  const n = schnittJeBezahlter(z);
  return n ? geld(n, z) : '–';
}

/**
 * Kennzahlen: nur, was der Shop-Export (/api/einkauf/kennzahlen) wirklich enthaelt -
 * Bestellungen, Muster, Umsatz und Bestellwert fuer 7 und 30 Tage. Einen Wochenverlauf
 * gibt der Export nicht her; deshalb keine Verlaufslinie und keine erfundene Vorwoche.
 */
function kennzahlenBlock() {
  const k = einkauf.kennzahlen;
  const z7 = k?.verfuegbar ? k.zeitraeume?.['7'] : null;
  const z30 = k?.verfuegbar ? k.zeitraeume?.['30'] : null;
  const zahl = v => (typeof v === 'number' ? v.toLocaleString('de-DE') : null);
  const geld = (v, z) => (typeof v === 'number' ? v.toLocaleString('de-DE', { style: 'currency', currency: z?.waehrung || 'EUR', maximumFractionDigits: 0 }) : null);
  // Solange der Abruf laeuft (k noch leer), steht "…" - nicht "nicht verfügbar", das behauptete
  // waehrend jedes Ladens einen fehlenden Export (Pruefung 23.12.2026, Bildschirmfoto Sicht Laden).
  const fehlt = k ? 'nicht verfügbar' : '…';
  const kachel = (titel, w7, w30) => `<div class="heute-kpi">
      <div class="n${w7 === null ? ' fehlt' : ''}">${esc(w7 ?? fehlt)}</div>
      <div class="l">${esc(titel)}</div>
      <div class="d">${w30 === null ? `30 Tage: ${fehlt}` : `30 Tage: ${esc(w30)}`}</div>
    </div>`;
  const hinweis = !k ? 'Lade …'
    : k.verfuegbar ? `letzte 7 Tage · Stand ${fmtDateTime(k.erstellt)}`
      : 'Shop-Kennzahlen sind noch nicht exportiert';
  return `<section class="heute-block" aria-labelledby="heuteKpi">
    <div class="heute-block-kopf"><h2 id="heuteKpi">Kennzahlen</h2><span>${esc(hinweis)}</span></div>
    <div class="heute-kpis">
      ${kachel('Bestellungen', zahl(z7?.bestellungen), zahl(z30?.bestellungen))}
      ${kachel('davon nur Muster', zahl(z7?.muster?.bestellungen ?? z7?.kostenlos), zahl(z30?.muster?.bestellungen ?? z30?.kostenlos))}
      ${kachel('Umsatz mit Versand', geld(z7?.umsatz, z7), geld(z30?.umsatz, z30))}
      ${z30?.muster?.versandEinnahmen > 0 ? kachel('davon Musterversand', geld(z7?.muster?.versandEinnahmen, z7), geld(z30.muster.versandEinnahmen, z30)) : ''}
      ${kachel('Ø je Bestellung ohne Muster', schnittText(z7, geld), schnittText(z30, geld))}
    </div>
  </section>`;
}

/** Direkte Arbeitswege, mit denselben Zahlen und Filtern wie auf der Zielseite. */
function bestellEinstieg() {
  return bestellarbeitBlock({
    arbeit: startBestellarbeit({ daten: einkauf.bestellungen, statusAlle: einkauf.auftragsstatus, lieferanten: heuteDaten.lieferanten }),
    offeneBestellungen: bestellungenOffen(), bestellQuelle: kunden.bestellungen,
    kontrolle: kunden.bestellungen?.verfuegbar ? kunden.bestellungen.zeilen.filter(z => kontrollGruende(z).length).length : null,
    pack: kunden.musterPacken, lesend: istNurLesend(),
  });
}
