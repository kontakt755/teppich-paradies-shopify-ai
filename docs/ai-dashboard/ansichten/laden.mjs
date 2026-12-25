/**
 * Ansicht "Laden" (#/laden): abgespeckte Vollbild-Ansicht fuer den Ladenrechner.
 *
 * Zwei Spalten, links "Mails", rechts "Zu tun". Je Spalte oben, was noch niemand uebernommen hat
 * (rot und aelteste zuerst), darunter eingeklappt "Jemand kuemmert sich". Ganz oben hoechstens eine
 * rote Zeile, wenn Offenes zu lange liegt. Kein Menue: beim Betreten blendet die Klasse `nur-laden`
 * am body Seitenleiste, Tab-Leiste und Kopfzeile aus (stile/laden.css), beim Verlassen wieder ein.
 *
 * Es gibt keinen Login je Person: "Uebernehmen" fragt "Wer?" und zeigt je Name einen Knopf (Namen aus
 * $TP_PRIVAT_DIR/laden-personen.json, nie im Repository). Mails und To-dos teilen sich EINEN Zeilen-
 * Renderer; die Mails kommen aus operations/lib/laden-mails.mjs (nur lesender IMAP-Abruf, Zwischenspeicher).
 * Die Seite laedt alle 3 Minuten neu, solange sie offen ist - ausser jemand waehlt gerade einen Namen
 * oder tippt eine Aufgabe.
 *
 * Seit 23.12.2026 (Paket CC-ROLLEN-BAU): "Vorbereitet - nur noch pruefen" mit den Laden-Arten unter "Seit gestern"
 * (vorher nur fuer die Rolle "mitarbeiter" auf Heute - der Laden-PC arbeitet mit dem Notzugang), ein Rueckweg ins
 * Menue (die Seite steht jetzt ganz oben im Menue), "Ware unterwegs" eingeklappt (reine Info) und die Wahl
 * "Beim Oeffnen hier starten" fuer diesen Rechner (kern/router.mjs, Startseite).
 */
import { state } from '../kern/zustand.mjs';
import { esc, toast, since } from '../kern/helfer.mjs';
import { fetchEinkauf, orgSchreiben } from '../kern/api.mjs';
import { render } from '../kern/render.mjs';
import { istNurLesend } from '../kern/sitzung.mjs';
import { stoerungState } from '../bausteine/karten.mjs';
import { liegtZuLange, teileSpalte } from '../lib/laden.mjs';
import { wochenZeile } from '../lib/rechnungspruefung.mjs';
import { seitGesternKarte, ueb } from '../bausteine/uebergabe.mjs';
import { vorbereitetBlock, ensureFreigabenListe } from '../bausteine/vorbereitet-liste.mjs';
import { startseiteGewaehlt, startseiteSetzen } from '../kern/router.mjs';

const NEU_LADEN_MS = 3 * 60 * 1000;
const ARTEN = ['Rolle schneiden', 'Rechnung kontrollieren', 'Angebot kontrollieren', 'Sonstiges'];

const NACHLADEN_MS = 8 * 1000; // laeuft ein Mail-Abruf, kurz danach noch einmal holen
const laden = { daten: null, laedt: false, timer: null, nachladen: null, wer: null, formOffen: false, offen: {} };

/** Beim Betreten und Verlassen der Route: Kiosk-Klasse, Auffrischen. Aufruf vor dem Zeichnen. */
export function ladenRouteAbgleichen() {
  const an = state.route.view === 'laden';
  // Die Ladenpost (post.mjs) ist dieselbe Vollbild-Umgebung ohne Menue.
  document.body.classList.toggle('nur-laden', an || state.route.view === 'post');
  if (an && !laden.timer) laden.timer = setInterval(ladenAuffrischen, NEU_LADEN_MS);
  if (!an && laden.timer) {
    clearInterval(laden.timer);
    clearTimeout(laden.nachladen);
    Object.assign(laden, { timer: null, nachladen: null, daten: null, wer: null, formOffen: false });
  }
}

async function holen() {
  laden.laedt = true;
  const d = await fetchEinkauf('/api/laden/uebersicht');
  laden.laedt = false;
  // Wer inzwischen weitergeklickt hat, bekommt keine fremde Ansicht ueberzeichnet.
  if (state.route.view !== 'laden') return;
  laden.daten = d;
  // Der Abruf laeuft im Server im Hintergrund: sein Ergebnis kommt erst beim naechsten Holen.
  if (d.mails?.laeuft && !laden.nachladen) laden.nachladen = setTimeout(() => { laden.nachladen = null; ladenAuffrischen(); }, NACHLADEN_MS);
  render();
}

function ladenAuffrischen() {
  if (laden.laedt || document.hidden || laden.wer || laden.formOffen || ueb.formOffen) return;
  holen();
}

/** Fuer die Karte "Seit gestern" (bausteine/uebergabe.mjs): nach Uebergabe oder "Gelesen" die Uebersicht neu holen. */
export function ladenNeuLaden() { return state.route.view === 'laden' ? holen() : null; }

/** Aufgeklappte Teile ueberleben das Neuzeichnen - sonst klappt bei jedem Klick und alle 3 Minuten alles wieder zu. */
function merkeAufgeklappt() {
  document.querySelectorAll('#main details[data-laden]').forEach(d => { laden.offen[d.dataset.laden] = d.open; });
}

/** "Zugeschnitten"/"Gepackt" geht auch ohne Uebernehmen: wer an der Rolle oder am Packtisch steht, hakt direkt ab. */
const schnittKnopf = (e) => {
  const b = e.schnitt || e.packen;
  return b ? `<button type="button" class="btn laden-knopf" data-laden-schnitt-order="${esc(b.orderId)}" data-laden-schnitt-item="${esc(b.lineItemId)}" data-laden-schritt="${e.schnitt ? 'zugeschnitten' : 'gepackt'}">${e.schnitt ? 'Zugeschnitten' : 'Gepackt'}</button>` : '';
};

/** Rechnung mit Abweichung (lib/rechnungspruefung.mjs): "Erledigt" nimmt sie aus der Liste - dieselbe Ablage wie "Gesehen". */
const erledigtKnopf = e => (e.erledigen ? `<button type="button" class="btn laden-knopf" data-laden-gesehen="${esc(e.schluessel)}">Erledigt</button>` : '');

/**
 * Eigene Aufgabe abhaken. Seit 23.12.2026 auch ohne vorheriges Uebernehmen: wer die Rolle geschnitten hat, hakt
 * direkt ab (vorher drei Klicks: Uebernehmen, Name, Erledigt - wie "Zugeschnitten"/"Gepackt" geht es jetzt mit einem).
 */
const aufgabeErledigtKnopf = e => (e.aufgabeId ? `<button type="button" class="btn laden-knopf" data-laden-erledigt="${esc(e.aufgabeId)}">Erledigt</button>` : '');

/** Rueckruf: abgeschlossen wird er unter Kunden › Rueckrufe (mit Notiz); der Link ist der Weg dorthin, auch fuer "lesen". */
const oeffnenLink = e => (e.href ? `<a class="btn laden-knopf" href="${esc(e.href)}">Öffnen</a>` : '');

function zeile(e, { lesen }) {
  const meta = [e.art, e.von, e.anzahl ? `${e.anzahl} Mails` : null].filter(Boolean).map(esc).join(' · ');
  // Zusammengelegte Mails eines Absenders: jeder Knopf gilt fuer alle (Schluessel mit Komma, siehe ladenKlick).
  const k = esc((e.alle || [e.schluessel]).join(','));
  const z = e.zustaendig;
  // Lieferantenpost ist reine Info: niemand uebernimmt sie, "Gesehen" blendet sie aus (wie bei "Ware unterwegs").
  const rechts = e.nurInfo
    ? `<span class="laden-plakette">${esc(e.alter || '')}</span>${lesen ? '' : `<button type="button" class="btn laden-knopf" data-laden-gesehen="${esc(e.schluessel)}">Gesehen</button>`}`
    : z
    ? `<span class="laden-plakette">${esc(z.wer)} kümmert sich · ${esc(since(z.seit))}</span>
       ${lesen ? '' : `<button type="button" class="btn laden-knopf" data-laden-zurueck="${k}">Zurückgeben</button>
       ${aufgabeErledigtKnopf(e)}${schnittKnopf(e)}${erledigtKnopf(e)}`}`
    : `<span class="laden-plakette${e.ton ? ` ${esc(e.ton)}` : ''}">${esc(e.alter || '')}</span>
       ${lesen ? '' : laden.wer === (e.alle || [e.schluessel]).join(',')
    ? `<span class="laden-wer"><strong>Wer?</strong>${(laden.daten.personen || []).map(n => `<button type="button" class="btn laden-knopf" data-laden-wer="${esc(n)}" data-schluessel="${k}">${esc(n)}</button>`).join('')}<button type="button" class="btn btn-ghost laden-knopf" data-laden-abbrechen>Abbrechen</button></span>`
    : `<button type="button" class="btn laden-knopf" data-laden-uebernehmen="${k}"${laden.daten.personen ? '' : ' disabled'}>Übernehmen</button>${aufgabeErledigtKnopf(e)}${schnittKnopf(e)}${erledigtKnopf(e)}`}`;
  const telefon = e.schluessel.startsWith('mail:') && !lesen && !e.nurInfo ? `<button type="button" class="btn laden-knopf" data-laden-telefonisch="${k}">Telefonisch erledigt</button>` : '';
  return `<li class="laden-zeile${e.rot || (e.ton === 'crit' && e.schluessel.startsWith('mail:')) ? ' laden-zeile-rot' : ''}">
    <div class="laden-text"><p class="small muted">${meta}</p><p class="laden-titel">${esc(e.text)}</p>${e.beantwortetAm ? '<p class="small muted">Schon aus dem Hauptpostfach beantwortet</p>' : ''}${e.nurHaken ? '<p class="small muted">Hier zählt nur der Haken: bitte anrufen und danach abhaken.</p>' : ''}${e.infoText ? `<p class="small muted">${esc(e.infoText)}</p>` : ''}${e.hinweis ? `<p class="small muted">${esc(e.hinweis)}</p>` : ''}</div>
    <div class="laden-rechts">${rechts}${telefon}${oeffnenLink(e)}</div>
  </li>`;
}

function spalte(eintraege, { id, titel, satz, leer, kopf = '', vorspann = '', nachspann = '' }, lesen) {
  const { offen, inArbeit } = teileSpalte(eintraege);
  const liste = l => `<ul class="laden-liste">${l.map(e => zeile(e, { lesen })).join('')}</ul>`;
  return `<section class="laden-spalte" aria-labelledby="laden-${id}">
    <div class="laden-spalte-kopf"><h2 id="laden-${id}">${esc(titel)}</h2>${kopf}</div>
    <p class="small muted">${esc(satz)}</p>
    ${vorspann}
    ${offen.length ? liste(offen) : `<p class="laden-leer">${esc(leer)}</p>`}
    ${inArbeit.length ? `<details class="laden-kuemmert" data-laden="${id}"${laden.offen[id] ? ' open' : ''}><summary>Jemand kümmert sich (${inArbeit.length})</summary>${liste(inArbeit)}</details>` : ''}
    ${nachspann}
  </section>`;
}

/**
 * "Ware unterwegs": reine Info (keine Aufgabe, niemand uebernimmt sie), darum eigener Abschnitt unter den Spalten.
 * Leer und eingerichtet = der Abschnitt faellt weg; ohne Lieferantenliste ein Hinweis, nie Beispielzeilen.
 */
function wareAbschnitt(w, lesen) {
  if (!w || (w.eingerichtet && !w.fehler && !w.eintraege.length)) return '';
  const inhalt = !w.eingerichtet ? '<p class="laden-leer">Die Liste der Lieferanten ist noch nicht hinterlegt. Sobald sie steht, erscheint hier, von wem eine Rechnung gekommen ist.</p>'
    : w.fehler ? `<div class="notice warn" role="status">${esc(w.fehler)}</div>`
      : `<ul class="laden-liste">${w.eintraege.map(e => `<li class="laden-zeile">
        <div class="laden-text"><p class="small muted">${esc(e.von)}${e.bezug ? ` · ${esc(e.bezug)}` : ''}</p><p class="laden-titel">${esc(e.text)}</p></div>
        <div class="laden-rechts"><span class="laden-plakette">${esc(e.alter || '')}</span>${lesen ? '' : `<button type="button" class="btn laden-knopf" data-laden-gesehen="${esc(e.schluessel)}">Gesehen</button>`}</div>
      </li>`).join('')}</ul>`;
  // Eingeklappt mit Zahl: reine Info, die am Morgen mit den Aufgaben um den ersten Bildschirm konkurrierte.
  const zahl = w.eingerichtet && !w.fehler ? ` (${w.eintraege.length})` : '';
  return `<section class="laden-spalte laden-ware" aria-label="Ware unterwegs">
    <details class="laden-kuemmert" data-laden="ware"${laden.offen.ware ? ' open' : ''}><summary><h2 id="laden-ware" class="laden-ware-titel">Ware unterwegs${zahl}</h2></summary>
    <p class="small muted">Letzte 7 Tage, nur Info.${w.stand ? ` Stand: ${esc(since(w.stand))}` : ''}</p>
    ${inhalt}</details>
  </section>`;
}

/**
 * Rechnungspruefung (w-414): die Wochenzeile als Lebenszeichen und, eingeklappt, Rechnungen, die der
 * Pruefer nicht sicher lesen oder keiner AB zuordnen konnte. Abweichungen stehen rot unter "Zu tun".
 */
function rechnungAbschnitt(r, lesen) {
  if (!r) return '';
  const w = wochenZeile(r, { jetzt: new Date(laden.daten.jetzt) });
  const np = r.nichtPruefbar || [];
  const liste = np.length ? `<details class="laden-kuemmert" data-laden="rechnungen"${laden.offen.rechnungen ? ' open' : ''}><summary>Nicht automatisch prüfbar, bitte ansehen (${np.length})</summary><ul class="laden-liste">${np.map(e => `<li class="laden-zeile">
      <div class="laden-text"><p class="small muted">${esc(e.anbieter || '')}</p><p class="laden-titel">${esc(`Rechnung${e.nummer ? ` ${e.nummer}` : ''}`)}</p><p class="small muted">${esc(e.grund || '')}</p></div>
      <div class="laden-rechts">${lesen ? '' : `<button type="button" class="btn laden-knopf" data-laden-gesehen="rechnung:${esc(e.schluessel)}">Gesehen</button>`}</div>
    </li>`).join('')}</ul></details>` : '';
  return `<section class="laden-spalte laden-ware" aria-labelledby="laden-rechnungen">
    <div class="laden-spalte-kopf"><h2 id="laden-rechnungen">Rechnungen</h2></div>
    <p class="${w.ton ? `notice ${esc(w.ton)}` : 'small muted'}" role="status">${esc(w.text)}</p>
    ${liste}
  </section>`;
}

/** Ein stilles Neuzeichnen (Datenabgleich) soll Getipptes nicht wegnehmen: Werte aus dem alten Formular uebernehmen. */
function aufgabenFormular() {
  const alt = document.querySelector('#main [data-laden-form]')?.elements;
  return `<form class="laden-form" data-laden-form>
    <label>Art<select name="art">${ARTEN.map(a => `<option${alt?.art.value === a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
    <label>Was ist zu tun?<input type="text" id="ladenText" name="text" maxlength="200" required autocomplete="off" data-focus-erhalten value="${esc(alt?.text.value || '')}"></label>
    <div class="laden-form-knoepfe"><button type="submit" class="btn btn-primary laden-knopf">Speichern</button><button type="button" class="btn laden-knopf" data-laden-abbrechen>Abbrechen</button></div>
  </form>`;
}

/** "Beim Oeffnen hier starten": gilt nur fuer diesen Rechner (localStorage), kein Benutzerkonto noetig. */
function startseitenWahl(lesen) {
  if (lesen) return '';
  const an = startseiteGewaehlt() === 'laden';
  return `<p class="small muted laden-startwahl"><label><input type="checkbox" data-laden-startseite${an ? ' checked' : ''}> Beim Öffnen des Control Centers an diesem Rechner hier starten</label><br>Öffnet sich trotzdem „Heute“, ist es ein Lesezeichen auf „Heute“ oder eine ältere Installation der App: einmal neu anlegen.</p>`;
}

export function viewLaden() {
  // Jedes Neuzeichnen, auch nach einem Klick: erst merken, was gerade offen ist (steht noch im alten Markup).
  merkeAufgeklappt();
  const d = laden.daten;
  if (!d && !laden.laedt) holen();
  const kopf = `<div class="page-head"><div><h1>Laden</h1></div><div class="laden-kopf-knoepfe"><a class="btn laden-knopf" href="#/post">Ladenpost öffnen</a><a class="btn btn-ghost laden-knopf" href="#/heute">Alle Bereiche</a></div></div>`;
  if (!d) return `${kopf}<div class="empty">Lade …</div>`;
  if (d.fehler) return kopf + stoerungState(d, 'Die Übersicht für den Laden');
  const lesen = istNurLesend();
  const zuLange = liegtZuLange(d.mails.eintraege, d.todos);
  const mailsLeer = !d.mails.eingerichtet ? 'Das Postfach für den Laden ist noch nicht eingerichtet. Sobald es steht, erscheinen hier die Mails.'
    : d.mails.stand || d.mails.fehler ? 'Keine Mail offen.' : 'Die Mails werden abgerufen …';
  // Lieferantenpost (Avis, Lieferscheine, AB) wird seit 08.12.2026 nicht mehr gezeigt (Inhaber): niemand muss antworten.
  const info = d.mails.eintraege.filter(e => e.nurInfo && e.art === 'Lieferant');
  const mailZeilen = d.mails.eintraege.filter(e => !info.includes(e));
  const mailsFehler = d.mails.fehler ? `<div class="notice warn" role="status">${esc(d.mails.fehler)}</div>` : '';
  return `${kopf}
    ${zuLange ? `<div class="notice crit laden-rot" role="status">${esc(zuLange)}</div>` : ''}
    ${d.personen ? '' : `<div class="notice warn">Die Namen für „Übernehmen“ fehlen noch. Der Inhaber muss die Namen der Kolleginnen und Kollegen im Laden einmal hinterlegen (Claude im Chat Bescheid geben: „Laden-Namen eintragen“).</div>`}
    ${d.bestelldatenFehlen ? '<div class="notice warn">Die Bestelldaten fehlen. Rückrufe und wartende Kunden erscheinen erst, wenn sie wieder da sind.</div>' : ''}
    ${seitGesternKarte(d)}
    ${vorbereitet()}
    <div class="laden-spalten">
      ${spalte(mailZeilen, { id: 'mails', titel: 'Mails', satz: 'Wer übernimmt, antwortet.', leer: mailsLeer, vorspann: mailsFehler }, lesen)}
      ${spalte(d.todos, {
    id: 'zutun', titel: 'Zu tun', satz: 'Rückrufe, Zuschnitt, Packen, Rechnungen und eigene Aufgaben.', leer: 'Nichts offen.',
    kopf: lesen || laden.formOffen ? '' : '<button type="button" class="btn laden-knopf" data-laden-neu>Aufgabe dazu</button>',
    vorspann: laden.formOffen ? aufgabenFormular() : '',
  }, lesen)}
    </div>
    ${wareAbschnitt(d.ware, lesen)}
    ${rechnungAbschnitt(d.rechnungen, lesen)}
    ${startseitenWahl(lesen)}`;
}

/** Vorbereitete Pruefungen fuer den Laden (Einkauf klaeren, Antwort-Entwurf ...); nichts, solange nichts ansteht. */
function vorbereitet() {
  ensureFreigabenListe({ fuer: 'laden' });
  return vorbereitetBlock({ kompakt: true, fuer: 'laden' });
}

/** rumpf darf eine Liste sein (zusammengelegte Mails): nacheinander, beim ersten Fehler Schluss.
 * Solange dieselbe Anfrage samt Neuladen laeuft, zaehlt sie nicht noch einmal: Enter plus Klick
 * auf "Speichern" legte sonst dieselbe Aufgabe zweimal an. Andere Zeilen bleiben klickbar. */
const laufendeSchreiben = new Set();
async function schreiben(pfad, rumpf, erfolg) {
  const schluessel = `${pfad} ${JSON.stringify(rumpf)}`;
  if (laufendeSchreiben.has(schluessel)) return;
  laufendeSchreiben.add(schluessel);
  try {
    try {
      for (const r of [rumpf].flat()) await orgSchreiben(pfad, r);
    } catch (err) {
      // Auswahl und Eingabe bleiben stehen, damit nichts neu getippt werden muss.
      toast(`Fehler: ${err.message}`, 'crit');
      return;
    }
    if (erfolg) toast(erfolg);
    Object.assign(laden, { wer: null, formOffen: false });
    await holen();
  } finally {
    laufendeSchreiben.delete(schluessel);
  }
}

export function ladenKlick(e) {
  if (state.route.view !== 'laden') return false;
  const t = e.target;
  const von = a => t.closest(`[${a}]`);
  let el;
  if ((el = von('data-laden-uebernehmen'))) { laden.wer = el.dataset.ladenUebernehmen; render(); return true; }
  const alle = v => String(v).split(',');
  if ((el = von('data-laden-wer'))) { schreiben('/api/laden/zustaendig', alle(el.dataset.schluessel).map(schluessel => ({ schluessel, wer: el.dataset.ladenWer }))); return true; }
  if ((el = von('data-laden-zurueck'))) { schreiben('/api/laden/zustaendig', alle(el.dataset.ladenZurueck).map(schluessel => ({ schluessel, wer: null }))); return true; }
  if ((el = von('data-laden-telefonisch'))) { const wer = laden.daten?.personen?.length === 1 ? laden.daten.personen[0] : null; schreiben('/api/laden/telefonisch', alle(el.dataset.ladenTelefonisch).map(schluessel => ({ schluessel, wer })), 'Telefonisch erledigt'); return true; }
  // Gleiche Ablage wie "Telefonisch erledigt": der Haken blendet die Zeile nur aus, am Postfach aendert sich nichts.
  if ((el = von('data-laden-gesehen'))) { schreiben('/api/laden/telefonisch', { schluessel: el.dataset.ladenGesehen }, 'Gesehen'); return true; }
  // Dieselben Haken wie "Zugeschnitten"/"Gepackt" unter Bestellen (aktion selbstversand) - die Zeile wandert danach zum naechsten Schritt.
  if ((el = von('data-laden-schnitt-order'))) { const gepackt = el.dataset.ladenSchritt === 'gepackt'; schreiben('/api/einkauf/auftragsstatus', { aktion: 'selbstversand', orderId: el.dataset.ladenSchnittOrder, lineItemId: el.dataset.ladenSchnittItem, schritt: gepackt ? 'gepackt' : 'zugeschnitten', an: true }, gepackt ? 'Gepackt – jetzt verschicken' : 'Zugeschnitten – jetzt packen'); return true; }
  if ((el = von('data-laden-erledigt'))) { schreiben('/api/laden/aufgabe-erledigt', { id: el.dataset.ladenErledigt }, 'Erledigt'); return true; }
  if (von('data-laden-neu')) { Object.assign(laden, { formOffen: true, wer: null }); render(); document.querySelector('#main [data-laden-form] input')?.focus(); return true; }
  if (von('data-laden-abbrechen')) { Object.assign(laden, { wer: null, formOffen: false }); render(); return true; }
  if ((el = von('data-laden-startseite'))) { startseiteSetzen(el.checked ? 'laden' : null); toast(el.checked ? 'Dieser Rechner startet ab jetzt mit „Laden“.' : 'Dieser Rechner startet wieder mit „Heute“.'); return true; }
  return false;
}

export function ladenAbsenden(e) {
  const form = e.target.closest?.('[data-laden-form]');
  if (!form) return false;
  e.preventDefault();
  schreiben('/api/laden/aufgabe', { art: form.elements.art.value, text: form.elements.text.value }, 'Aufgabe gespeichert');
  return true;
}
