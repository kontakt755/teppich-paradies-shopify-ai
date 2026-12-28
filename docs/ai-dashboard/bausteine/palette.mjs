/**
 * Befehlspalette (Cmd+K, Ctrl+K oder /): Ansichten, Aufgaben, Kunden, Muster und Produkte finden,
 * Befehle ausloesen. Muster sucht sie mit derselben Funktion und auf demselben Stand wie das Suchfeld
 * der Packstation (offeneSuche) - ein Treffer fuehrt dorthin und zeigt dort dasselbe.
 */
import { AREAS, SAVED_VIEWS } from '../lib/model.mjs';
import { REPO_URL, personName } from '../kern/konfig.mjs';
import { state } from '../kern/zustand.mjs';
import { $, esc, newIssueUrl, plural } from '../kern/helfer.mjs';
import { fetchEinkauf } from '../kern/api.mjs';
import { darfAnsicht, navigate, openTask } from '../kern/router.mjs';
import { refresh } from '../kern/daten.mjs';
import { syncNow } from './aktualisierung.mjs';
import { openFehlerMelden } from './fehler-melden.mjs';
import { oeffneEtikettenDruck } from './etiketten-druck.mjs';
import { dashboardZiel } from '../kern/navigation.mjs';
import { openOrgSchnell, openOrgListe } from '../ansichten/organisation/dialoge.mjs';
import { ensureMusterPacken } from '../ansichten/kunden/muster-packen.mjs';
import { offeneSuche, umschlagKennung } from '../lib/muster-packen.mjs';
import { kundenLinkWert } from '../lib/kunden-linkwert.mjs';

// Treffer aus den Betriebsdaten - Kunden und Produkte. Die Suche ist fuer
// viele der schnellste Weg ueberhaupt ("Kunde am Telefon, Produktname
// genannt"), deshalb muss sie mehr finden als GitHub-Aufgaben.
const paletteFern = { q: '', kunden: [], produkte: [], packliste: null };
let paletteTimer = null;

/**
 * Sucht Kunden und Produkte zur Eingabe. Kein Sperr-Flag: eine laufende
 * Abfrage darf die naechste Eingabe nicht verschlucken (sonst bleibt die
 * Liste bei schnellem Tippen auf einem alten Suchwort stehen). Stattdessen
 * kurz entprellt, und Antworten zu einer alten Eingabe werden verworfen.
 */
function paletteFernSuche(q, fertig) {
  const query = String(q || '').trim();
  // Ein Treffer zum vorigen Namen darf waehrend des Tippens nicht als neue Auswahl gelten.
  if (paletteFern.q !== query) { paletteFern.kunden = []; paletteFern.produkte = []; paletteFern.packliste = null; }
  paletteFern.q = query;
  clearTimeout(paletteTimer);
  if (query.length < 2 || state.capabilities.mode !== 'local') {
    paletteFern.kunden = []; paletteFern.produkte = []; paletteFern.packliste = null;
    fertig();
    return;
  }
  paletteTimer = setTimeout(() => {
    Promise.all([
      fetchEinkauf(`/api/kunden/suche?${new URLSearchParams({ q: query, filter: 'alle' })}`),
      fetchEinkauf(`/api/lexikon/liste?${new URLSearchParams({ q: query })}`),
      darfAnsicht('kunden') ? ensureMusterPacken() : null,
    ]).then(([k, l, d]) => {
      if (paletteFern.q !== query) return; // Antwort einer aelteren Eingabe
      paletteFern.kunden = (k?.treffer || []).slice(0, 5);
      paletteFern.produkte = (l?.treffer?.items || []).slice(0, 5);
      paletteFern.packliste = d?.verfuegbar && !d.fehler ? d : null;
      fertig();
    }).catch(() => { /* Suche bleibt bei den lokalen Treffern */ });
  }, 150);
}

/**
 * Muster zur Eingabe. Passen alle Woerter und sind es wenige Umschlaege, steht jeder einzeln da; sonst
 * eine Zeile mit der Zusammenfassung. `rang` ordnet: das Muster-Produkt zuerst; passt nur der Kundenname,
 * bleibt die Kundenzeile vorn (Telefon); nur teilweise Passendes unter genannten Arbeitswegen.
 */
function musterZeilen(q) {
  const d = paletteFern.packliste;
  const suchtext = String(q || '').trim();
  if (!d || paletteFern.q !== suchtext) return [];
  const s = offeneSuche(d.kunden || [], suchtext, d.ausserhalb || []);
  const anzahl = s.treffer.length + s.ausserhalb.length;
  const oeffnen = mitFertigen => {
    const ziel = { tab: 'muster', mpq: suchtext, ...(mitFertigen ? { mpfertig: suchtext } : {}) };
    return () => navigate('kunden', ziel);
  };
  const fertig = () => plural(s.fertig, 'fertige Bestellung', 'fertige Bestellungen');
  if (s.fertig && (!anzahl || s.fertigGenauer)) {
    return [{ kind: 'Muster', label: `${fertig()} zu „${suchtext}“`, sub: 'schon gepackt oder versandt – in der Packstation zeigen', rang: 5, run: oeffnen(true) }];
  }
  if (!anzahl) return [];
  if (s.fehlen.length) {
    return [{ kind: 'Muster', label: `Packstation: „${suchtext}“`, sub: `${plural(anzahl, 'Bestellung passt', 'Bestellungen passen')} teilweise, nicht gefunden: ${s.fehlen.join(', ')}`, rang: 2, run: oeffnen(false) }];
  }
  if (anzahl > 3 || s.ausserhalb.length) {
    return [{ kind: 'Muster', label: `Packstation: „${suchtext}“`, sub: plural(anzahl, 'Bestellung passt', 'Bestellungen passen'), rang: 5, run: oeffnen(false) }];
  }
  return s.treffer.flatMap(t => {
    const k = d.kunden.find(x => x.packSchluessel === t.packSchluessel);
    if (!k) return [];
    const m = k.muster.find(x => t.muster.includes(x.lineItemId));
    const auf = m?.vorher?.produktname ? `Auf dem Muster: ${[m.vorher.produktname, m.vorher.farbnummer].filter(Boolean).join(' · ')}` : null;
    return [{ kind: 'Muster', label: `${umschlagKennung(k)} ${k.name}`, sub: auf || 'in der Packstation öffnen', rang: m ? 6 : 5, run: oeffnen(false) }];
  });
}

function paletteItems(q) {
  const items = [];
  for (const [label, view, params] of [
    ['Bestellungen', 'kunden', { tab: 'bestellungen', bart: 'ware', bsort: 'wichtigkeit' }],
    ['Packstation', 'kunden', { tab: 'muster' }],
    ['Kunden nach Produkt fragen', 'kunden', { tab: 'anrufe' }],
    ['Musterlager', 'einkauf', { tab: 'musterlager' }],
    ['Lexikon', 'lexikon', {}],
    ['Musterwirkung und spätere Käufe', 'kunden', { tab: 'musterwirkung' }],
  ]) if (darfAnsicht(view)) items.push({ kind: 'Ansicht', label, run: () => navigate(view, params) });
  const suchtext = String(q || '').trim();
  if (suchtext.length >= 2 && darfAnsicht('organisation')) items.push({
    kind: 'Aufgaben', label: `Team-Aufgaben nach „${suchtext}“ durchsuchen`,
    run: () => navigate('organisation', { ob: 'team-aufgaben', oa: 'alle', og: 'alles', oq: suchtext }),
  });
  for (const k of paletteFern.kunden) {
    // Ueber Produktname oder Belegnummer gefunden: sagen, worueber - sonst wirkt der Treffer zufaellig.
    const n = k.trefferNummer, nummer = n ? `${n.art} ${n.nummer} (${n.bestellung})` : null;
    const bestellt = k.trefferProdukt ? `bestellt: ${[k.trefferProdukt.titel, k.trefferProdukt.farbe].filter(Boolean).join(' · ')}` : null;
    items.push({ kind: 'Kunde', label: `${k.name || 'ohne Namen'}${k.fortschritt?.fertig && k.fortschritt?.gesamt ? ' (erledigt)' : ''}`, sub: [nummer, bestellt, k.ort, k.telefon].filter(x => x && x !== '–').join(' · ') || undefined, treffer: true, run: () => navigate('kunden', { kunde: kundenLinkWert(k.key) }) });
  }
  items.push(...musterZeilen(q));
  for (const p of paletteFern.produkte) {
    const offen = p.offeneBestellungen ? `${p.offeneBestellungen} offene Bestellung${p.offeneBestellungen === 1 ? '' : 'en'}` : null;
    items.push({ kind: 'Produkt', label: p.titel, sub: [p.status === 'ARCHIVED' ? 'ausgelaufen' : null, offen, p.produktgruppe].filter(Boolean).join(' · ') || undefined, treffer: true, run: () => navigate('lexikon', { handle: p.handle }) });
  }
  items.push({ kind: 'Ansicht', label: 'Versand vorbereiten (Weg, Unterlagen, Sendungsnummer)', run: () => navigate('einkauf', { tab: 'versand' }) });
  items.push({ kind: 'Ansicht', label: 'Versandkosten GLS und GEL vergleichen', run: () => navigate('einkauf', { tab: 'versandkosten' }) });
  const views = [['heute', 'Heute'], ['einkauf', 'Bestellen beim Lieferanten'], ['kunden', 'Kunden'], ['arbeit', 'Technik (GitHub)'], ['freigaben', 'Entscheidungen'], ['bereiche', 'Bereiche'], ['insights', 'Kennzahlen'], ['dolmetscher', 'Dolmetscher (dem Abholer eine Nachricht schreiben)'], ['aktivitaet', 'Verlauf'], ['ratgeber', 'Ratgeber'], ['organisation', 'Aufgaben'], ['akquise', 'Genossenschaften & Hausverwaltungen (Aufträge anfragen)'], ['hausverwaltungen', 'Hausverwaltungen (Ansprechpartner, Objekte, Angebote)'], ['ausschreibungen', 'Ausschreibungen (Fristen, Stand, nächster Schritt)'], ['onlineshop', 'Onlineshop (Gewinn je Kauf, Preiskontrolle)'], ['seo', 'Google-Suche (SEO: Rankingchancen, Doppelungen, Ruhezeiten)'], ['shopwache', 'Shop-Kontrolle'], ['bildrechte', 'Bildrechte (Herkunft, Bildgröße, ALT-Text)'], ['hilfe', 'Hilfe: So arbeitest du damit']];
  for (const [k, l] of views) if (darfAnsicht(k)) items.push({ kind: 'Ansicht', label: l, run: () => navigate(k) });
  if (darfAnsicht('einkauf')) items.push({ kind: 'Ansicht', label: 'Lieferanten: Portal, Telefon, Kundennummer', run: () => navigate('einkauf', { tab: 'lieferanten' }) });
  // Ziele unter "Mehr" mit denselben Worten und Rollen wie im Menue (index.html, Weitere Bereiche).
  const rolle = state.session?.benutzer?.rolle;
  if (darfAnsicht('sonderposten')) items.push({ kind: 'Ansicht', label: 'Sonderposten', run: () => navigate('sonderposten') });
  if (darfAnsicht('social') && !['lesen', 'mitarbeiter'].includes(rolle)) items.push({ kind: 'Ansicht', label: 'Social Media', run: () => navigate('social') });
  items.push({ kind: 'Ansicht', label: 'Vorbereiten: E-Mail, Angebot oder Recherche', run: () => navigate('prozesse') });
  for (const [prozess, label] of [['email', 'E-Mail vorbereiten'], ['angebot', 'Angebot vorbereiten'], ['recherche', 'Recherche starten']]) {
    items.push({ kind: 'Vorbereiten', label, run: () => navigate('prozesse', { prozess }) });
  }
  items.push({ kind: 'Ansicht', label: 'Fotos vom fertigen Raum', run: () => navigate('fotos') });
  if (darfAnsicht('team')) items.push({ kind: 'Ansicht', label: 'Zugänge verwalten', run: () => navigate('team') });
  if (darfAnsicht('arbeit')) {
    for (const v of SAVED_VIEWS) items.push({ kind: 'Ansicht', label: `Technik: ${v.label}`, run: () => navigate('arbeit', { view: v.key }) });
    for (const a of AREAS) items.push({ kind: 'Bereich', label: a.label, run: () => navigate('arbeit', { area: a.key }) });
    items.push({ kind: 'Aktion', label: 'Neue Aufgabe auf GitHub anlegen', run: () => window.open(newIssueUrl({ template: 'feature.yml' }), '_blank', 'noopener') });
    items.push({ kind: 'Aktion', label: 'Entscheidung anlegen', run: () => window.open(newIssueUrl({ template: 'entscheidung.yml' }), '_blank', 'noopener') });
  }
  items.push({ kind: 'Aktion', label: 'Schnell erfassen (Aufgabe oder Notiz)', run: () => openOrgSchnell() });
  items.push({ kind: 'Aktion', label: 'Liste einfügen (mehrere Aufgaben auf einmal)', run: () => openOrgListe() });
  items.push({ kind: 'Aktion', label: 'Eigene Aufkleber drucken', sub: 'Freier Text, ohne Produkt', run: () => oeffneEtikettenDruck({ titel: 'Eigene Aufkleber drucken', allowEditing: false, freierText: true }) });
  const werkbank = dashboardZiel('werkbank');
  if (werkbank) items.push({ kind: 'Aktion', label: werkbank.text, sub: werkbank.titel, run: () => window.open(werkbank.href, '_blank', 'noopener') });
  items.push({ kind: 'Aktion', label: 'Fehler melden', sub: 'Etwas geht nicht – an die Technik', run: () => openFehlerMelden() });
  items.push({ kind: 'Aktion', label: 'Daten neu laden', run: () => refresh() });
  if (state.capabilities.sync && darfAnsicht('arbeit')) items.push({ kind: 'Aktion', label: 'Jetzt mit GitHub synchronisieren', run: () => syncNow() });
  if (darfAnsicht('arbeit')) {
    items.push({ kind: 'Aktion', label: 'GitHub Issues öffnen', run: () => window.open(`${REPO_URL}/issues`, '_blank', 'noopener') });
    const owners = [...new Set(state.tasks.map(t => t.owner).filter(Boolean))];
    for (const o of owners) items.push({ kind: 'Person', label: personName(o), run: () => navigate('arbeit', { owner: o }) });
    for (const e of [...new Set(state.tasks.map(t => t.executor).filter(Boolean))]) items.push({ kind: 'Agent', label: e, run: () => navigate('arbeit', { q: e }) });
    for (const t of state.tasks) items.push({ kind: t.isDecision ? 'Entscheidung' : 'Aufgabe', label: `${t.id} ${t.title}`, sub: t.statusLabel, run: () => openTask(t.number) });
  }
  const ql = q.trim().toLowerCase();
  const scored = items.map(i => ({
    i,
    // Kunden/Produkte kommen schon gefiltert vom Server und stehen oben - ausser vor dem
    // Menuepunkt, dessen Namen jemand genau eintippt ("Sonderposten" vor fuenf Sonderposten-Produkten).
    s: i.rang && ql ? i.rang : i.treffer ? 5 : !ql ? 1 : i.label.toLowerCase() === ql ? 7 : i.label.toLowerCase().includes(ql) ? 2 + (i.label.toLowerCase().startsWith(ql) ? 1 : 0) : ql.split(/\s+/).every(p => i.label.toLowerCase().includes(p)) ? 1 : 0,
  })).filter(x => x.s > 0);
  return scored.sort((a, b) => b.s - a.s).slice(0, 14).map(x => x.i);
}

export function openPalette() {
  const root = $('#paletteRoot');
  paletteFern.q = ''; paletteFern.kunden = []; paletteFern.produkte = [];
  let sel = 0; let items = paletteItems('');
  const draw = () => { root.querySelector('ul').innerHTML = items.map((it, k) => `<li role="option" aria-selected="${k === sel}" data-k="${k}"><span class="k">${esc(it.kind)}</span><span>${esc(it.label)}</span>${it.sub ? `<span class="s">${esc(it.sub)}</span>` : ''}</li>`).join('') || '<li class="muted">Nichts gefunden.</li>'; };
  root.innerHTML = `<div class="palette-backdrop" data-close-palette><div class="palette" role="combobox" aria-expanded="true"><input type="text" placeholder="Kunde, Muster, Produkt, Aufgabe … (Esc schließt)" aria-label="Suche" autocomplete="off"><ul role="listbox"></ul></div></div>`;
  draw();
  const input = root.querySelector('input'); input.focus();
  const run = () => { const it = items[sel]; closePalette(); it?.run(); };
  input.addEventListener('input', () => {
    paletteFernSuche(input.value, () => { items = paletteItems(input.value); draw(); });
    items = paletteItems(input.value); sel = 0; draw();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(); }
    else if (e.key === 'Escape') closePalette();
  });
  root.querySelector('ul').addEventListener('click', e => { const li = e.target.closest('li[data-k]'); if (li) { sel = Number(li.dataset.k); run(); } });
}
export function closePalette() { $('#paletteRoot').innerHTML = ''; }
