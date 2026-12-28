/**
 * Navigation: Seitenleiste (Rechner), untere Leiste und "Mehr"-Blatt (Handy), Seitentitel
 * in der Kopfzeile, Zaehler an den Menuepunkten.
 *
 * Das Markup steht in index.html. Jeder Link traegt data-nav="<route>" - derselbe Punkt darf
 * mehrfach vorkommen (Seitenleiste und untere Leiste) und wird hier gemeinsam markiert.
 * Welche Ansicht wem gehoert, entscheidet weiterhin kern/router.mjs (darfAnsicht) und das
 * Attribut data-nur-inhaber; hier wird nichts davon neu geregelt.
 */
import { state } from './zustand.mjs';
import { $, esc } from './helfer.mjs';
import { darfAnsicht } from './router.mjs';
import { offeneEntscheidungen } from '../lib/model.mjs';

const GRUPPEN_KEY = 'tp-nav-gruppe-v2';

// Zaehler kommen aus den Zwischenspeichern der Ansichten. Der Kern kennt keine Ansicht,
// deshalb meldet der Einstieg (app.js) sie hier an: { kunden: () => 4, einkauf: () => null }.
let zaehler = {};
export function registriereNavZaehler(tabelle) { zaehler = { ...zaehler, ...tabelle }; }

function setzeZahl(el, n) {
  if (!el) return;
  const zahl = Number(n) || 0;
  el.hidden = !zahl;
  el.textContent = zahl ? String(zahl) : '';
}

function gemerkteGruppe() {
  try { return localStorage.getItem(GRUPPEN_KEY); } catch { return null; }
}

function aktualisiereGruppen() {
  const gemerkt = gemerkteGruppe();
  document.querySelectorAll('[data-nav-gruppe]').forEach(gruppe => {
    const aktiv = !!gruppe.querySelector('[aria-current="page"]');
    gruppe.open = aktiv || gruppe.dataset.navGruppe === gemerkt;
    gruppe.querySelector('summary')?.classList.toggle('current', aktiv);
  });
}

export function mehrOffen() { return document.body.classList.contains('nav-offen'); }

export function schliesseMehr() {
  document.body.classList.remove('nav-offen');
  $('#navToggle')?.setAttribute('aria-expanded', 'false');
  const schleier = $('#sideSchleier'); if (schleier) schleier.hidden = true;
}

function oeffneMehr() {
  document.body.classList.add('nav-offen');
  $('#navToggle')?.setAttribute('aria-expanded', 'true');
  const schleier = $('#sideSchleier'); if (schleier) schleier.hidden = false;
}

/**
 * Nur die Zahlen an den Menuepunkten. Die Zahl steht auf jeder Seite, eine Ladefunktion zeichnet
 * aber nur ihre eigene Ansicht neu - kommen ihre Daten an, waehrend eine andere Seite offen ist,
 * ruft sie das hier auf. Nicht aktualisiereNavigation(): das schliesst das "Mehr"-Blatt.
 */
export function aktualisiereNavZahlen() {
  if (typeof document === 'undefined') return;
  // Plus offene Fragen von Claude (app.js meldet sie als Zaehler "freigaben" an).
  let fragen = 0;
  try { fragen = zaehler.freigaben?.() || 0; } catch { fragen = 0; }
  const freigaben = darfAnsicht('freigaben') ? offeneEntscheidungen(state.tasks).length + fragen : 0;
  setzeZahl($('#navFreigaben'), freigaben);
  // Entscheidungen bleiben auch in der geschlossenen Verwaltungsgruppe sichtbar.
  setzeZahl($('#navMoreCount'), freigaben);
  document.querySelectorAll('[data-nav-zahl]').forEach(el => {
    const name = el.dataset.navZahl;
    if (name === 'mehr') { setzeZahl(el, freigaben); return; }
    let n = 0;
    try { n = zaehler[name]?.() || 0; } catch { n = 0; }
    setzeZahl(el, n);
  });
}

/**
 * Mitarbeiter sehen nur die taeglichen Hauptpunkte (26.11.2026): was in index.html
 * data-mitarbeiter-weitere traegt, rueckt in "Weitere Bereiche" - verschoben, nie ausgeblendet.
 * Die Rolle wechselt nur ueber die Anmeldung (neu geladene Seite), deshalb kein Rueckweg.
 */
function ordneMenueFuerRolle() {
  if (state.session?.benutzer?.rolle !== 'mitarbeiter') return;
  const menue = document.querySelector('[data-nav-gruppe="weitere"] > .nav-gruppe-menu');
  if (!menue) return;
  const neu = [...document.querySelectorAll('#mainnav > [data-mitarbeiter-weitere]')];
  if (neu.length) menue.prepend(...neu);
}

/**
 * Menuepunkte mit data-nav-ansicht="<route>" erscheinen nur, wenn es die Ansicht gibt (einmal beim Start, app.js mit
 * der Tabelle VIEWS). So kann ein Punkt im Markup stehen, bevor seine Ansicht gemergt ist - ohne toten Link.
 */
export function blendeNavOhneAnsichtAus(ansichten) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-nav-ansicht]').forEach(a => { a.hidden = typeof ansichten?.[a.dataset.navAnsicht] !== 'function'; });
}

/** Nach jedem Zeichnen: aktiven Punkt markieren, Zaehler setzen, "Mehr"-Blatt schliessen. */
export function aktualisiereNavigation() {
  const view = state.route.view;
  // aria-current braucht den Wert "page" - ein leeres Attribut hebt nichts hervor.
  const kundenTab = !state.route.params.get('kunde') ? state.route.params.get('tab') : null;
  const kundenHauptpunkt = ['bestellungen', 'muster', 'anrufe'].includes(kundenTab) ? kundenTab : null;
  // Der Punkt bleibt markiert, wenn man in der Musterliste den Filter wechselt (bestellt, angekommen …) -
  // vorher sprang die Markierung dann auf keinen Punkt.
  const musterBestellen = state.route.params.get('tab') === 'lieferant' && state.route.params.get('art') === 'muster';
  const lieferantenSeite = state.route.params.get('tab') === 'lieferanten' || Boolean(state.route.params.get('lieferant'));
  const einkaufPunkt = musterBestellen ? 'muster' : lieferantenSeite ? 'lieferanten' : state.route.params.get('tab') === 'musterlager' ? 'lager' : null;
  document.querySelectorAll('[data-nav]').forEach(a => {
    const tabPasst = view !== 'kunden' || (a.dataset.navTab || null) === kundenHauptpunkt;
    const einkaufPasst = view !== 'einkauf' || (a.dataset.navEinkauf || null) === einkaufPunkt;
    if (a.dataset.nav === view && tabPasst && einkaufPasst) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  ordneMenueFuerRolle();
  aktualisiereGruppen();
  aktualisiereNavZahlen();
  const mehr = $('#navToggle');
  if (mehr) {
    const untenAktiv = !!document.querySelector('#tabbar a[aria-current="page"]');
    if (untenAktiv) mehr.removeAttribute('aria-current'); else mehr.setAttribute('aria-current', 'page');
  }
  schliesseMehr();
}

/**
 * Kopfzeile: zeigt die Ueberschrift der Ansicht. Steht dieselbe Ueberschrift gleich darunter
 * als <h1>, wird sie dort nur noch fuer Vorleseprogramme behalten (Klasse kopf-oben) - sonst
 * stuende "Kunden" zweimal uebereinander.
 */
export function aktualisiereSeitentitel() {
  const ziel = $('#seitentitel');
  if (!ziel) return;
  const kopf = $('#main > .page-head');
  const h1 = kopf?.querySelector('h1');
  const text = h1?.textContent.trim() || document.title.split(' · ')[0];
  ziel.textContent = text;
  if (kopf && h1) kopf.classList.add('kopf-oben');
}

// Weitere Dashboards: eigene Anwendungen mit eigener Anmeldung. Die Adressen kommen vom Server
// (/api/capabilities -> dashboards), weil sie nicht ins oeffentliche Repository gehoeren.
const DASHBOARDS = [
  // Werkbank: Ideen und Fragen zwischen Inhaber und Shop-Mitarbeiter - nicht fuer "lesen".
  { key: 'werkbank', text: 'Ideen & Fragen', titel: 'Ideen und Fragen an Shop & Technik – öffnet in Claude', nichtLesen: true,
    icon: '<path d="M3.500 10h17M6 10v9M18 10v9M6 15h12M9 10V6.500h6V10"/>' },
  // Nicht "Laden": so heisst seit 23.12.2026 der erste Menuepunkt (Seite Laden im Control Center) - zwei gleiche
  // Punkte mit gleichem Symbol waren nicht zu unterscheiden (Pruefung PRUEF-CC-ROLLEN P3).
  { key: 'laden', text: 'Auftrags-App Laden', titel: 'Laden-Ansicht der Auftrags-App',
    icon: '<path d="M7 3.500h10a1.500 1.500 0 0 1 1.500 1.500v14a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500zM9.500 8h5M9.500 12h5M9.500 16h3"/>' },
  { key: 'montage', text: 'Montage', titel: 'Montage-App (Aufträge der Monteure)',
    icon: '<path d="M14.500 5.500a3.500 3.500 0 0 0-4.300 4.300L4.500 15.500 7 18l5.700-5.700a3.500 3.500 0 0 0 4.300-4.300l-2 2-2-.500-.500-2z"/>' },
];
const PFEIL = '<svg class="nav-ic nav-extern-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7h8v8M17 7 7 17"/></svg>';

/** Nur https-Adressen werden Links - alles andere (oder nichts) laesst den Punkt weg. */
function sichereUrl(roh) {
  try { const u = new URL(String(roh || '')); return u.protocol === 'https:' ? u.toString() : null; } catch { return null; }
}

/**
 * Ein weiteres Dashboard fuer die Befehlspalette - mit denselben Regeln wie die Seitenleiste:
 * nur mit sicherer Adresse vom Server, "nichtLesen" nicht fuer die Rolle "lesen". Sonst null.
 */
export function dashboardZiel(key) {
  const d = DASHBOARDS.find(x => x.key === key);
  const href = d ? sichereUrl(state.capabilities?.dashboards?.[key]) : null;
  if (!href || (d.nichtLesen && state.session?.benutzer?.rolle === 'lesen')) return null;
  return { href, text: d.text, titel: d.titel };
}

/** Gruppe "Weitere Dashboards" in der Seitenleiste fuellen; ohne eine Adresse bleibt sie weg. */
export function zeichneDashboards() {
  const ziel = $('#navDashboards');
  if (!ziel) return;
  const urls = state.capabilities?.dashboards || {};
  const links = DASHBOARDS.map(d => ({ ...d, href: sichereUrl(urls[d.key]) })).filter(d => d.href);
  ziel.hidden = !links.length;
  const gruppe = $('#navDashboardGruppe');
  if (gruppe) gruppe.hidden = !links.length;
  ziel.innerHTML = links.length
    ? `${links.map(d => `<a href="${esc(d.href)}" class="nav-extern" target="_blank" rel="noopener" data-dashboard="${d.key}"${d.nichtLesen ? ' data-nicht-lesen' : ''} title="${esc(d.titel)}"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true">${d.icon}</svg><span>${esc(d.text)}</span>${PFEIL}<span class="visually-hidden"> (öffnet in neuem Tab)</span></a>`).join('')}`
    : '';
}

/** Einmal beim Start: mobiles Menueblatt und per Tastatur bedienbare Bereichsgruppen. */
export function bindeNavigation() {
  $('#navToggle')?.addEventListener('click', () => { if (mehrOffen()) schliesseMehr(); else oeffneMehr(); });
  $('#sideSchleier')?.addEventListener('click', schliesseMehr);
  document.querySelectorAll('[data-nav-gruppe] > summary').forEach(kopf => {
    kopf.addEventListener('click', e => {
      e.preventDefault();
      const gruppe = kopf.parentElement;
      const offen = !gruppe.open;
      // Nur eine bewusst gewaehlte Gruppe merken; den alten Buero-Schalter nicht uebernehmen.
      document.querySelectorAll('[data-nav-gruppe]').forEach(g => { g.open = g === gruppe && offen; });
      try {
        if (offen) localStorage.setItem(GRUPPEN_KEY, gruppe.dataset.navGruppe);
        else localStorage.removeItem(GRUPPEN_KEY);
      } catch {}
    });
  });
  // Derselbe Punkt nochmal angetippt aendert die Adresse nicht - das Blatt muss trotzdem zu.
  $('#side')?.addEventListener('click', e => { if (e.target.closest('a[href], #syncChip, #meinPasswortBtn, [data-fehler-melden]')) schliesseMehr(); });
}
