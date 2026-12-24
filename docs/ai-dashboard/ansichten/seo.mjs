/**
 * Ansicht "Google-Suche (SEO)" (#/seo, nur Inhaber): wie der Shop bei Google gefunden wird und wo sich
 * Arbeit lohnt. Reiter: Überblick, Rankingchancen, Doppelungen, Gewinner und Verlierer, Ruhezeiten.
 *
 * Alles kommt fertig gerechnet aus /api/seo/monitor (operations/lib/seo-monitor.mjs, npm run seo:monitor);
 * hier wird nur dargestellt. Bewusst keine Aufgaben, Haken oder Status: die stehen in Werkbank und Technik.
 * Die Zahlen gibt es nur im lokalen Dienst - diese Datei selbst ist oeffentlich und enthaelt keine.
 */
import { state } from '../kern/zustand.mjs';
import { esc, fmtDateTime } from '../kern/helfer.mjs';
import { fetchEinkauf } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { dashboardZiel } from '../kern/navigation.mjs';
import { emptyState, stoerungState } from '../bausteine/karten.mjs';

export const seo = { daten: null, laedt: false, geladenAm: 0 };

const NEU_LADEN_NACH_MS = 60000;
const JE_SEITE = 25;
const SHOP = 'https://www.teppich-paradies.net';
const REITER = [['', 'Überblick'], ['chancen', 'Rankingchancen'], ['doppelt', 'Doppelungen'], ['verlauf', 'Gewinner und Verlierer'], ['ruhe', 'Ruhezeiten']];
const BAENDER = ['1-3', '4-10', '11-20', '21-30'];
const HEBEL = {
  '1-3': 'Schon ganz oben: Titel und Beschreibung klickstärker machen.',
  '4-10': 'Auf Seite 1: Inhalt schärfen und aus dem Shop darauf verlinken.',
  '11-20': 'Auf Seite 2: fehlenden Abschnitt oder Antwort ergänzen und darauf verlinken.',
  '21-30': 'Weit hinten: erst klären, welche Seite gefunden werden soll.',
};

function ladeNeu() {
  if (seo.laedt) return;
  seo.laedt = true;
  fetchEinkauf('/api/seo/monitor').then(d => {
    seo.daten = d;
    seo.laedt = false;
    seo.geladenAm = Date.now();
    if (state.route.view === 'seo') render();
  });
}

const zahl = n => (n === null || n === undefined ? '–' : Number(n).toLocaleString('de-DE'));
const tag = iso => (iso ? String(iso).split('-').reverse().join('.') : '–');
const seite = pfad => (String(pfad).startsWith('/') ? `<a href="${esc(SHOP + pfad)}" target="_blank" rel="noopener">${pfad === '/' ? 'Startseite' : esc(pfad)}</a>` : esc(pfad));
const reiter = () => { const t = state.route.params.get('teil') || ''; return REITER.some(([k]) => k === t) ? t : ''; };
const tabelle = (spalten, zeilen) => `<div class="table-scroll"><table class="tasks compact seo-tabelle"><thead><tr>${spalten.map(([t, num]) => `<th${num ? ' class="num"' : ''}>${t}</th>`).join('')}</tr></thead><tbody>${zeilen.join('')}</tbody></table></div>`;

function kopf(d) {
  const quelle = d?.quelle === 'abruf' ? 'direkt abgerufen' : 'aus einem Export';
  return `<div class="page-head"><div><h1>Google-Suche (SEO)</h1>
    <p class="sub">Hier siehst du, wie der Shop bei Google gefunden wird und wo sich Arbeit lohnt.</p>
    ${d?.verfuegbar ? `<p class="small muted">Daten bis ${esc(tag(d.stand.bis))} (Search Console, ${quelle}) · gerechnet ${esc(fmtDateTime(d.erstelltAm))}</p>` : ''}</div></div>`;
}

function tabs() {
  const aktiv = reiter();
  return `<div class="tabs" role="tablist">${REITER.map(([k, t]) => `<button type="button" class="tab" role="tab" aria-selected="${aktiv === k}" data-param="teil" data-value="${k}">${t}</button>`).join('')}</div>`;
}

const EXPORT_WEG = 'In der Search Console unter „Leistung“ auf „Exportieren“ und „CSV“, entpackt in den Datenordner seo-monitor/export legen, dann am Mac: npm run seo:monitor.';
const ABRUF_WEG = 'Ohne Handarbeit: Der Inhaber schaltet einmal die „Google Search Console API“ im Google-Cloud-Projekt ein und bestätigt einmal: npm run seo:monitor -- --anmelden.';

function hinweise(d) {
  const alt = d.alter?.veraltet
    ? `<p class="notice warn" role="status"><b>Die Daten sind ${zahl(d.alter.tage)} Tage alt.</b> ${d.abrufBereit ? 'Am Mac neu holen: npm run seo:monitor -- --abrufen.' : `${esc(EXPORT_WEG)}`}</p>` : '';
  return alt + (d.hinweise || []).map(h => `<p class="notice" role="status">${esc(h)}</p>`).join('');
}

// ------------------------------------------------------------------ Überblick

function kachel(name, neu, alt, { einheit = '', platz = false } = {}) {
  let davor = '';
  if (alt !== null && alt !== undefined && neu !== null) {
    const p = alt ? Math.round((neu - alt) / alt * 100) : null;
    const zusatz = platz ? (neu < alt ? ', besser' : neu > alt ? ', schlechter' : '') : p === null || einheit ? '' : `, ${p > 0 ? '+' : p < 0 ? '−' : '±'}${zahl(Math.abs(p))} %`;
    davor = `<span class="l">davor ${zahl(alt)}${einheit}${zusatz}</span>`;
  }
  return `<div class="plain"><span class="n">${zahl(neu)}${neu === null ? '' : einheit}</span><span class="l">${name}</span>${davor}</div>`;
}

function teilUeberblick(d) {
  const k = d.kennzahlen;
  const alt = k?.vergleichbar ? k.alt : {};
  const werkbank = dashboardZiel('werkbank');
  const ruhe = d.ruhezeiten?.eintraege?.length || 0;
  const saetze = [...(d.zusammenfassung || []), ...(ruhe ? [`Ruhezeiten: ${ruhe === 1 ? '1 Seite' : `${zahl(ruhe)} Seiten oder Seitengruppen`} gerade nicht ändern.`] : [])];
  return `<section class="card"><div class="card-head"><h2>Zusammenfassung</h2></div>
      ${saetze.length ? `<ul class="seo-saetze">${saetze.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : '<p class="small muted">Noch keine Auffälligkeiten.</p>'}
      <p class="small muted">Diese Seite führt keine Aufgaben. Was daraus gemacht wird, steht in der Werkbank${werkbank ? ` (<a href="${esc(werkbank.href)}" target="_blank" rel="noopener">${esc(werkbank.text)}</a>)` : ''} und unter <a href="#/arbeit">Technik</a>.</p>
    </section>
    <section class="seo-abschnitt"><h2>Letzte 28 Tage</h2>
      ${k ? `<p class="small muted">${esc(tag(k.neu.von))} bis ${esc(tag(k.neu.bis))}${k.vergleichbar ? `, verglichen mit den 28 Tagen davor` : '. Für den Vergleich fehlen Tage im Zeitraum davor'}.</p>
      <div class="band">${kachel('Klicks', k.neu.klicks, alt.klicks)}${kachel('Einblendungen', k.neu.impressionen, alt.impressionen)}${kachel('Klickrate', k.neu.klickrate, alt.klickrate, { einheit: ' %' })}${kachel('Platz im Schnitt', k.neu.position, alt.position, { platz: true })}</div>`
      : emptyState('Keine Tageszahlen.', 'Im Export fehlt die Tabelle „Diagramm“.')}
    </section>
    ${d.topSeiten?.length ? `<section class="seo-abschnitt"><h2>Seiten mit den meisten Klicks</h2>
      <p class="small muted">Ganzer Zeitraum der Daten${d.stand.von ? ` (seit ${esc(tag(d.stand.von))})` : ''}.</p>
      ${tabelle([['Seite'], ['Klicks', 1], ['Einblendungen', 1], ['Platz', 1]], d.topSeiten.map(z => `<tr><td data-l="Seite" class="seo-text">${seite(z.seite)}</td><td data-l="Klicks" class="num">${zahl(z.klicks)}</td><td data-l="Einblendungen" class="num">${zahl(z.impressionen)}</td><td data-l="Platz" class="num">${zahl(z.position)}</td></tr>`))}</section>` : ''}`;
}

// ------------------------------------------------------------------ Rankingchancen

function chanceZeile(z) {
  const auch = z.zusammengelegtMit.map(s => `„${s.suchanfrage}“ (${zahl(s.impressionen)})`).join(', ');
  const mehr = z.schreibweisen - 1 - z.zusammengelegtMit.length;
  return `<tr>
    <td data-l="Suchanfrage" class="seo-text"><div class="cell-title">${esc(z.suchanfrage)}</div><div class="small muted">${esc([z.absicht, z.hinweis].filter(Boolean).join(' · '))}</div>${auch ? `<div class="small muted">auch ${esc(auch)}${mehr > 0 ? ` und ${zahl(mehr)} weitere` : ''}</div>` : ''}</td>
    <td data-l="Platz" class="num">${zahl(z.position)}</td>
    <td data-l="Einblendungen" class="num">${zahl(z.impressionen)}</td>
    <td data-l="Klicks" class="num">${zahl(z.klicks)}</td>
    <td data-l="Suchen im Monat" class="num">${zahl(z.volumen)}</td>
    <td data-l="Gefundene Seite" class="seo-text">${z.seite ? seite(z.seite) : '<span class="muted">nicht eindeutig</span>'}</td>
  </tr>`;
}

function teilChancen(d) {
  if (!d.chancen) return emptyState('Keine Suchanfragen.', 'Im Export fehlt die Tabelle „Suchanfragen“.');
  const { baender, zeilen } = d.chancen;
  // "g" (Filter) setzt die Seitenzahl von selbst zurueck (kern/router.mjs, setParam).
  const band = BAENDER.includes(state.route.params.get('g')) ? state.route.params.get('g') : '';
  const liste = band ? zeilen.filter(z => z.band === band) : zeilen;
  const seiten = Math.max(1, Math.ceil(liste.length / JE_SEITE));
  const nr = Math.min(seiten, Math.max(1, Math.trunc(Number(state.route.params.get('seite'))) || 1));
  const chip = (wert, text, n) => `<button type="button" class="chip" aria-pressed="${band === wert}" data-param="g" data-value="${wert}">${text}<span class="chip-zahl">${zahl(n)}</span></button>`;
  const blaettern = (ziel, text) => (ziel >= 1 && ziel <= seiten ? `<button type="button" class="chip" data-param="seite" data-value="${ziel === 1 ? '' : ziel}">${text}</button>` : '');
  return `<div class="chips">${chip('', 'Alle', zeilen.length)}${BAENDER.map(b => chip(b, `Platz ${b.replace('-', '–')}`, baender[b].themen)).join('')}</div>
    ${band ? `<p class="seo-hebel">${esc(HEBEL[band])}</p>` : ''}
    <p class="small muted">Reihenfolgehilfe, keine Prognose: Oben steht, was oft angezeigt wird, nah an den vorderen Plätzen liegt, nach Kauf klingt und oft gesucht wird. Schreibweisen derselben Suche sind ein Thema. Ohne Suchen nach unserem Namen, ab 20 Einblendungen. „Kartenpaket“ und „Karten- oder Bildtreffer“: Der Treffer kommt wohl nicht von der Seite selbst. Ortsfremde, fremdsprachige und von Hand ausgeschlossene Suchen stehen hinten.</p>
    ${liste.length ? tabelle([['Suchanfrage'], ['Platz', 1], ['Einblendungen', 1], ['Klicks', 1], ['Suchen im Monat', 1], ['Gefundene Seite']], liste.slice((nr - 1) * JE_SEITE, nr * JE_SEITE).map(chanceZeile)) : emptyState('Keine Suchanfragen in diesem Bereich.', '')}
    ${seiten > 1 ? `<div class="seo-seiten">${blaettern(nr - 1, 'Zurück')}<span class="small muted">Seite ${zahl(nr)} von ${zahl(seiten)}</span>${blaettern(nr + 1, 'Weiter')}</div>` : ''}`;
}

// ------------------------------------------------------------------ Doppelungen

/** Lesarten eines Paars; nur eine: der Name genuegt. */
function lesartText(faelle) {
  const arten = [...new Set(faelle.map(f => f.lesart))];
  return ` · ${esc(arten.map(a => (arten.length === 1 ? a : `${zahl(faelle.filter(f => f.lesart === a).length)} ${a}`)).join(', '))}`;
}

function teilDoppelt(d) {
  const x = d.doppelungen;
  if (!x) return emptyState('Noch keine Daten je Seite.', 'Dafür in der Search Console eine einzelne Seite filtern und exportieren – oder den Abruf freischalten, dann kommen alle Seiten.');
  if (!x.paare.length) return emptyState('Keine Doppelungen gefunden.', 'Keine Suchanfrage verteilt sich spürbar auf zwei eigene Seiten.');
  return `<p class="small muted">Zwei eigene Seiten erscheinen für dieselbe Suche. „Gemeinsam angezeigt“: Beide stehen zusammen im Ergebnis, das ist meist gut. „Konkurrenz möglich“: Google zeigt wohl mal die eine, mal die andere. „Nicht bestimmbar“: Die Suche fehlt im Gesamtexport. Geprüft für ${zahl(x.seitenMitDaten)} Seiten mit Daten. Die Zahl der Fälle steigt mit der Sichtbarkeit und sagt allein nichts. Kategorie gegen eigenes Produkt ist meist unschädlich. Nie pauschal zusammenlegen oder weiterleiten, sondern jedes Paar einzeln ansehen.</p>
    ${x.paare.map(p => `<details class="card seo-paar"><summary><span class="seo-paar-titel">${p.a === '/' ? 'Startseite' : esc(p.a)}<span class="muted"> gegen </span>${p.b === '/' ? 'Startseite' : esc(p.b)}</span>
      <span class="small muted">${esc(p.art)} · ${p.faelle.length === 1 ? '1 Suchanfrage' : `${zahl(p.faelle.length)} Suchanfragen`} · ${zahl(p.impressionen)} Einblendungen${lesartText(p.faelle)}</span></summary>
      <div class="details-body"><p class="small">Ansehen: ${seite(p.a)} · ${seite(p.b)}</p>
      ${tabelle([['Suchanfrage'], ['Lesart'], ['Einblendungen', 1], ['Erste Seite: Platz', 1], ['Zweite Seite: Platz', 1]], p.faelle.map(f => `<tr><td data-l="Suchanfrage" class="seo-text">${esc(f.suchanfrage)}</td><td data-l="Lesart">${esc(f.lesart)}</td><td data-l="Einblendungen" class="num">${zahl(f.impressionen)}</td>
        <td data-l="Erste Seite: Platz" class="num">${zahl(f.a.position)} <span class="small muted">(${zahl(f.a.impressionen)}-mal)</span></td><td data-l="Zweite Seite: Platz" class="num">${zahl(f.b.position)} <span class="small muted">(${zahl(f.b.impressionen)}-mal)</span></td></tr>`))}</div></details>`).join('')}`;
}

// ------------------------------------------------------------------ Gewinner und Verlierer

function verlaufTabelle(titel, zeilen, istSeite) {
  if (!zeilen.length) return `<section class="seo-abschnitt"><h3>${titel}</h3>${emptyState('Nichts Nennenswertes.', '')}</section>`;
  const wechsel = (alt, neu) => `${zahl(alt)} → ${zahl(neu)}`;
  return `<section class="seo-abschnitt"><h3>${titel}</h3>${tabelle([[istSeite ? 'Seite' : 'Suchanfrage'], ['Unterschied', 1], ['Einblendungen', 1], ['Klicks', 1], ['Platz', 1]], zeilen.slice(0, 10).map(z => `<tr>
    <td data-l="${istSeite ? 'Seite' : 'Suchanfrage'}" class="seo-text">${istSeite ? seite(z.name) : esc(z.name)}</td>
    <td data-l="Unterschied" class="num"><b>${z.diff > 0 ? '+' : '−'}${zahl(Math.abs(z.diff))}</b></td>
    <td data-l="Einblendungen" class="num">${wechsel(z.impressionenAlt, z.impressionenNeu)}</td>
    <td data-l="Klicks" class="num">${wechsel(z.klicksAlt, z.klicksNeu)}</td>
    <td data-l="Platz" class="num">${wechsel(z.positionAlt, z.positionNeu)}</td></tr>`))}</section>`;
}

const MONAT = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const monatText = m => { const [j, n] = m.split('-').map(Number); return `${MONAT[n - 1]} ${j}`; };

function langzeitBlock(l) {
  if (!l) return '';
  const inhalt = !l.bereit
    ? emptyState(`Daten erst ab ${tag(l.datenAb)}.`, `Ob eine Seite über Monate verliert, lässt sich erst mit mehr als sechs vollen Monaten sagen. Vorhanden: ${zahl(l.monate)} von ${zahl(l.noetig)}.`)
    : [['Vormonat', l.vormonat], ['Vorjahresmonat', l.vorjahr]].map(([name, v]) => (v ? verlaufTabelle(`${monatText(l.monat)} gegen ${monatText(v.monat)}`, v.verlierer, true) : `<p class="small muted">${name}: noch keine Daten.</p>`)).join('');
  return `<section class="seo-abschnitt"><h2>Verlust über Monate</h2>${inhalt}</section>`;
}

function teilVerlauf(d) {
  const v = d.veraenderung;
  const r = v?.zeitraum;
  const block = (titel, x, istSeite) => (x ? `<h2 class="seo-gruppe">${titel}</h2>${verlaufTabelle('Verlierer', x.verlierer, istSeite)}${verlaufTabelle('Gewinner', x.gewinner, istSeite)}` : '');
  return `${v ? `<p class="small muted">${r?.neu && r?.alt ? `${esc(tag(r.neu.von))} bis ${esc(tag(r.neu.bis))} gegen ${esc(tag(r.alt.von))} bis ${esc(tag(r.alt.bis))}. ` : ''}Geordnet nach Einblendungen, je zehn. Seiten zählen als Verlierer erst ab 100 Einblendungen im Zeitraum davor. Feiertage und Aktionen verschieben die Zahlen: Ein Rückgang ist nicht von selbst ein Fehler der Seite.</p>
    ${block('Seiten', v.seiten, true)}${block('Suchanfragen', v.suchanfragen, false)}`
    : emptyState('Kein Vergleich vorhanden.', 'In der Search Console unter „Datum“ den Vergleich „Letzte 28 Tage mit vorherigem Zeitraum“ wählen und exportieren.')}
    ${langzeitBlock(d.langzeit)}`;
}

// ------------------------------------------------------------------ Ruhezeiten

/** Eine Messung betrifft meist viele Seiten: je Datum und Grund ein Block statt je Seite eine Karte. */
function ruheGruppen(eintraege) {
  const m = new Map();
  for (const { bis, grund, adresse } of eintraege) {
    const k = `${bis} ${grund}`;
    if (!m.has(k)) m.set(k, { bis, grund, adressen: [] });
    m.get(k).adressen.push(adresse);
  }
  return [...m.values()];
}

function teilRuhe(d) {
  const r = d.ruhezeiten || {};
  if (r.fehler) return `<p class="notice crit" role="status"><b>Die Ruhezeiten können nicht gelesen werden.</b> ${esc(r.fehler)} Vor Änderungen an Seiten erst nachfragen.</p>`;
  const luecke = r.unvollstaendig ? `<p class="notice warn" role="status">${r.unvollstaendig === 1 ? '1 Eintrag ist' : `${zahl(r.unvollstaendig)} Einträge sind`} unvollständig (Adresse, Datum oder Grund fehlt) und fehlt hier.</p>` : '';
  if (!r.eintraege?.length) return luecke + emptyState('Keine Ruhezeiten.', 'Gerade läuft keine Messung, für die eine Seite unverändert bleiben muss.');
  return `${luecke}<p class="small muted">Auf diesen Seiten läuft eine Messung. Bis zum Datum Titel, Texte und Aufbau nicht ändern, sonst ist das Ergebnis wertlos. Abgelaufene Einträge verschwinden von selbst; neue sagst du Claude im Chat.</p>
    ${ruheGruppen(r.eintraege).map(g => `<section class="card seo-ruhe"><h2>bis ${esc(tag(g.bis))}</h2><p class="small">${esc(g.grund)}</p>
      <ul class="small">${g.adressen.map(a => `<li>${/^\/[^*\s]*$/.test(a) ? seite(a) : esc(a)}</li>`).join('')}</ul></section>`).join('')}`;
}

export function viewSeo() {
  if (!seo.laedt && Date.now() - seo.geladenAm > NEU_LADEN_NACH_MS) ladeNeu();
  const d = seo.daten;
  if (!d) return kopf(null) + '<div class="empty">Lade Google-Suche …</div>';
  if (d.fehler) return kopf(null) + stoerungState(d, 'Die Suchdaten');
  if (!d.verfuegbar) {
    return kopf(null) + `<div class="empty"><strong>Noch keine Daten der Google-Suche.</strong> <p>${esc(EXPORT_WEG)}</p><p>${esc(ABRUF_WEG)}</p></div>`
      + (d.ruhezeiten?.eintraege?.length || d.ruhezeiten?.fehler ? `<section class="seo-abschnitt"><h2>Ruhezeiten</h2>${teilRuhe(d)}</section>` : '');
  }
  const teil = { '': teilUeberblick, chancen: teilChancen, doppelt: teilDoppelt, verlauf: teilVerlauf, ruhe: teilRuhe }[reiter()];
  return kopf(d) + hinweise(d) + tabs() + teil(d);
}
