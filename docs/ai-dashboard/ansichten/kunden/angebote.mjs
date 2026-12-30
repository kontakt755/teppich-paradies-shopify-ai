/**
 * Kunden, Reiter "Angebote" (Entwurfsbestellungen) und "Warenkoerbe" (liegengeblieben).
 * Beides ist Geld, das schon im Haus war - ein Mitarbeiter soll
 * sehen, wer wartet, worauf, und wie er denjenigen erreicht.
 */
import { state } from '../../kern/zustand.mjs';
import { esc, fmtDate, fmtDateTime, geldText, toast } from '../../kern/helfer.mjs';
import { fetchEinkauf } from '../../kern/api.mjs';
import { render } from '../../kern/render.mjs';
import { emptyState, stoerungState } from '../../bausteine/karten.mjs';
import { istNurLesend } from '../../kern/sitzung.mjs';
import { angebotAdminLink, angebotNachricht, angebotVollstaendig, whatsappLink } from '../../lib/angebot-nachricht.mjs';
import { kunden } from './gemeinsam.mjs';
import { postSuchen } from '../post.mjs';
import { lexwareKennzahlen, LEXWARE_SORTIERUNG } from '../../lib/lexware-kennzahlen.mjs';
import { ABSAGE_GRUENDE, CHANCE_LABEL, NACHFASS_KNOEPFE, NACHFASS_LABEL, geaenderteFelder, heuteAnrufen, mailStandAlt, erkennungText, ohneAdresseText, dranText, wartetText, nachfassFaelligZahl, nachfassMailLink, telefonLink, vorgangReihe } from '../../lib/angebote-nachfassen.mjs';

export function ensureKundenAngebote() {
  if (kunden.angebote || kunden.loadingAngebote) return;
  kunden.loadingAngebote = true;
  fetchEinkauf('/api/angebote/liste').then(d => {
    kunden.angebote = d; kunden.loadingAngebote = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

// "Angebote nachfassen": Inhaber und Mitarbeiter (Inhaber 23.12.2026, mit Betraegen); "lesen" bekommt vom Server 403.
export function darfLexware() { const r = state.session?.benutzer?.rolle; return !r || r === 'inhaber' || r === 'mitarbeiter'; }

export function ensureLexwareAngebote() {
  if (!darfLexware() || kunden.lexware || kunden.loadingLexware) return;
  kunden.loadingLexware = true;
  fetchEinkauf('/api/angebote/lexware').then(d => {
    kunden.lexware = d; kunden.loadingLexware = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

/**
 * Zahl am Reiter und auf "Heute": Kunden, bei denen heute Nachfassen dran ist oder die auf uns warten
 * ("Heute anrufen" und "Weitere, die heute dran sind" darunter). Aelter als 60 Tage zaehlt nicht mit -
 * das ist eine eigene Entscheidung.
 */
export function lexwareFaelligAnzahl() {
  return nachfassFaelligZahl(kunden.lexware)?.faellig || 0;
}

/** Davon Kunden, deren letzte Mail noch auf unsere Antwort wartet - auf "Heute" eigens und rot. */
export function lexwareWartenAnzahl() {
  return nachfassFaelligZahl(kunden.lexware)?.wartetAufUns || 0;
}

const tageKurz = n => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;
const tagDe = d => (/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')) || []).slice(1).reverse().join('.');

function vermerkText(v) {
  const teile = [];
  if (v.status !== 'offen') {
    const grund = v.status === 'abgesagt' && v.absagegrund ? `: ${ABSAGE_GRUENDE[v.absagegrund] || v.absagegrund}` : '';
    teile.push(`${esc(NACHFASS_LABEL[v.status] || v.status)}${esc(grund)}${v.vermerkVon ? ` von ${esc(v.vermerkVon)}` : ''}${v.vermerkAm ? `, ${esc(fmtDateTime(v.vermerkAm))}` : ''}`);
  }
  if (v.zustaendig) teile.push(`zuständig: ${esc(v.zustaendig)}`);
  if (v.wiedervorlage) teile.push(`Wiedervorlage ${esc(tagDe(v.wiedervorlage))}`);
  const zeilen = teile.length ? `<div class="small muted">${teile.join(' · ')}</div>` : '';
  return zeilen + (v.notiz ? `<div class="small nachfass-notiz">Notiz: ${esc(v.notiz)}</div>` : '');
}

/**
 * Warum ist der Kunde heute dran? Ein Satz, damit niemand raten muss. Bei "Kunde wartet auf uns" steht nur,
 * DASS und WANN er schrieb - aus kontakt@ nie Betreff oder Inhalt (Vertraulichkeit, Inhaber 23.12.2026).
 */
export function warumText(v) {
  const inhaber = state.session?.benutzer?.rolle === 'inhaber';
  const abgleich = kunden.lexware?.abgleich;
  const stand = { geprueft: Boolean(abgleich?.stand), kontakt: inhaber && Boolean(abgleich?.kontakt) };
  if (v.stufe === 'wartet_auf_uns') {
    return `<div class="nachfass-warum crit">${esc(wartetText(v, { inhaber, kontakt: stand.kontakt }))}</div>`;
  }
  if (v.stufe === 'faellig' || v.stufe === 'entscheiden') return `<div class="nachfass-warum">${esc(dranText(v, stand))}</div>`;
  return '';
}

function ergebnisKnoepfe(v) {
  if (istNurLesend()) return '';
  const knopf = st => `<button type="button" class="btn btn-sm${v.status === st ? ' btn-primary' : ''}" data-lexware-nachfass="${esc(v.id)}" data-status="${st}" aria-pressed="${v.status === st}">${esc(NACHFASS_LABEL[st])}</button>`;
  const absage = `<select class="btn btn-sm" data-lexware-absage="${esc(v.id)}" aria-label="Abgesagt mit Grund vermerken">
      <option value="">Abgesagt, weil …</option>
      ${Object.entries(ABSAGE_GRUENDE).map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}
    </select>`;
  const mehr = `<details class="nachfass-mehr"><summary>Notiz, Wiedervorlage, zuständig</summary>
      <div class="nachfass-felder" data-lexware-felder="${esc(v.id)}">
        <label>Notiz <input type="text" name="notiz" maxlength="500" value="${esc(v.notiz || '')}" placeholder="ein Satz zum Gespräch"></label>
        <label>Wiedervorlage <input type="date" name="wiedervorlage" value="${esc(v.wiedervorlage || '')}"></label>
        <label>Zuständig <input type="text" name="zustaendig" maxlength="40" value="${esc(v.zustaendig || '')}" placeholder="Name oder Kürzel"></label>
        <button type="button" class="btn btn-sm" data-lexware-felder-speichern="${esc(v.id)}">Speichern</button>
      </div></details>`;
  return `<div class="r nachfass-knoepfe">${NACHFASS_KNOEPFE.map(knopf).join('')}${absage}</div><div class="nachfass-mehr-zeile">${mehr}</div>`;
}

/** Eine Zeile je Kunde: wer, warum jetzt, wie gross, anrufen oder Mail vorbereiten, Ergebnis vermerken. */
function nachfassZeile(v) {
  const tel = telefonLink(v.telefon);
  // Schreibt der Kunde, braucht er eine Antwort auf seine Mail, keinen Nachfass-Standardtext.
  const mail = v.stufe === 'wartet_auf_uns' ? null : nachfassMailLink(v);
  // Gesucht wird nur im Laden-Postfach, mit der ersten Adresse aus Lexware, sonst mit dem Namen. Kam die Mail an kontakt@
  // (diese Quelle sieht nur der Inhaber), liefe die Suche leer: dann kein Knopf.
  const suche = v.stufe === 'wartet_auf_uns' && v.kundeQuelle !== 'kontakt@' ? String(v.email || v.kunde || '').trim() : '';
  const weitere = v.weitere.length ? ` <span class="small muted">+${v.weitere.length} weitere (${esc(v.weitere.join(', '))})</span>` : '';
  const kontakt = [
    tel ? `<a class="btn btn-sm" href="${esc(tel)}">Anrufen ${esc(v.telefon)}</a>` : '',
    mail ? `<a class="btn btn-sm" href="${esc(mail)}" title="Öffnet dein Mailprogramm mit fertigem Text. Abschicken tust du selbst.">E-Mail vorbereiten</a>` : '',
    suche.length >= 3 ? `<button type="button" class="btn btn-sm" data-lexware-post="${esc(suche)}">In der Ladenpost suchen</button>` : '',
    v.url ? `<a class="btn btn-sm btn-ghost" href="${esc(v.url)}" target="_blank" rel="noopener">In Lexware öffnen ↗</a>` : '',
  ].filter(Boolean).join('');
  const ohneKontakt = !tel && !mail ? '<div class="small muted">Telefon und E-Mail stehen im Angebot in Lexware.</div>' : '';
  const chance = v.chance ? ` · ${esc(CHANCE_LABEL[v.chance])}` : '';
  return `<div class="row nachfass-zeile${v.stufe === 'wartet_auf_uns' ? ' wartet-auf-uns' : ''}">
    <div>
      <div class="t">${esc(v.kunde || 'ohne Kundennamen')} · ${esc(v.nummer)}${weitere}</div>
      <div class="m">${esc(geldText(v))} brutto · Angebot vom ${esc(fmtDate(v.datum))}, seit ${esc(tageKurz(v.alterTage))} offen${chance}</div>
      ${warumText(v)}${vermerkText(v)}${ohneKontakt}
    </div>
    <div class="r nachfass-kontakt">${kontakt}</div>
    ${ergebnisKnoepfe(v)}
  </div>`;
}

const SORTIERER = {
  nutzen: vorgangReihe,
  betrag: (a, b) => b.betrag - a.betrag || b.alterTage - a.alterTage,
  alter: (a, b) => b.alterTage - a.alterTage || b.betrag - a.betrag,
};
const sortiereVorgaenge = (liste, nach) => [...liste].sort(SORTIERER[nach] || vorgangReihe);

function gruppe(titel, liste, { offen = false, leer = '', zeile = nachfassZeile } = {}) {
  if (!liste.length) return leer ? `<h3 class="nachfass-titel">${esc(titel)}</h3>${emptyState(leer, '')}` : '';
  const zeilen = `<div class="rows">${liste.map(zeile).join('')}</div>`;
  if (offen) return `<h3 class="nachfass-titel">${esc(titel)} <span class="badge gap">${liste.length}</span></h3>${zeilen}`;
  return `<details class="nachfass-gruppe"><summary>${esc(titel)} (${liste.length})</summary>${zeilen}</details>`;
}

/** Ausgeblendet mit Grund: automatisch erkannt (Variante, Termin, Rechnung) oder als Ergebnis vermerkt. */
function ausgeblendetZeile(x) {
  const oeffnen = x.vorgang && !istNurLesend()
    ? `<button type="button" class="btn btn-sm btn-ghost" data-lexware-nachfass="${esc(x.id)}" data-status="offen">Wieder öffnen</button>` : '';
  return `<div class="row nachfass-zeile">
    <div>
      <div class="t">${esc(x.kunde || 'ohne Kundennamen')} · ${esc(x.nummer)}</div>
      <div class="m">${esc(geldText(x))} brutto · ${esc(x.grund)}</div>
    </div>
    <div class="r">${x.url ? `<a class="btn btn-sm btn-ghost" href="${esc(x.url)}" target="_blank" rel="noopener">In Lexware öffnen ↗</a>` : ''}${oeffnen}</div>
  </div>`;
}

/**
 * Offene Lexware-Angebote nachfassen (w-351, Ausbau ANGEBOTE-BAU 23.12.2026): oben hoechstens fuenf Karten
 * "Heute anrufen" - zuerst wer auf uns wartet, dann nach Nutzen (Chance x Betrag); Erledigtes ist mit Grund
 * ausgeblendet. Vermerke bleiben im Control Center; in Lexware wird nichts geaendert, verschickt wird nichts.
 */
function lexwareBlock() {
  if (!darfLexware()) return '';
  ensureLexwareAngebote();
  const d = kunden.lexware;
  if (!d && kunden.loadingLexware) return `<div class="empty">Lade Lexware-Angebote …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Lexware-Angebote');
  if (!d || !d.verfuegbar) return emptyState('Noch keine Lexware-Angebote abgerufen.', d?.hinweis || '');
  const sortierung = Object.hasOwn(LEXWARE_SORTIERUNG, state.route.params.get('las') || '') ? state.route.params.get('las') : 'nutzen';
  const vorgaenge = d.vorgaenge || [];
  const { karten, rest } = heuteAnrufen(vorgaenge);
  const je = stufe => sortiereVorgaenge(vorgaenge.filter(v => v.stufe === stufe), sortierung);
  const ausgeblendet = d.ausgeblendet || [];
  const inhaber = state.session?.benutzer?.rolle === 'inhaber';
  const alt = mailStandAlt(d.abgleich);
  const ohneAdresse = [erkennungText(d.abgleich), ohneAdresseText(d.abgleich)].filter(Boolean).join(' ');
  const abgleichHinweis = (d.abgleich?.fehler?.length ? `<p class="notice warn small">${esc(d.abgleich.fehler.join(' · '))}</p>` : '')
    + (alt ? `<p class="notice warn small">Mails: Stand von ${esc(fmtDateTime(alt))} – neuere Kundenmails fehlen noch.</p>` : '');
  return `
    <h2 style="margin:0 0 6px">Angebote nachfassen</h2>
    <p class="small muted" style="margin:0 0 10px">Hier steht, welcher Kunde heute dran ist und warum (Lexware, Stand ${esc(fmtDateTime(d.stand))}).</p>
    ${abgleichHinweis}
    <details class="nachfass-erklaerung small muted"><summary>So liest du die Liste, und was sie nicht sieht</summary>
      <p>Je Kunde steht hier das höchste offene Angebot. Ganz oben stehen Kunden, die uns geschrieben haben und noch auf Antwort warten. Was du hier vermerkst, ändert in Lexware nichts und verschickt nichts.</p>
      ${ohneAdresse ? `<p>${esc(ohneAdresse)}</p>` : ''}</details>
    ${lexwareKennzahlZeile(d, sortierung)}
    ${gruppe(`Heute anrufen – die ${karten.length === 1 ? 'wichtigste' : `${karten.length} wichtigsten`}`, karten, { offen: true, leer: 'Heute ist bei keinem Kunden Nachfassen dran.' })}
    ${gruppe('Weitere, die heute dran sind', sortiereVorgaenge(rest, sortierung))}
    ${gruppe('Älter als 60 Tage – entscheiden: anrufen oder abschließen', je('entscheiden'))}
    ${gruppe('Wartet oder noch nicht dran', [...je('wartet'), ...je('spaeter')])}
    ${ausgeblendet.length ? `<details class="nachfass-gruppe"><summary>Ausgeblendet, weil erledigt (${ausgeblendet.length})</summary>
      <p class="small muted" style="margin:6px 0">${inhaber ? 'Diese Angebote sind in Lexware noch offen, aber erledigt. Bitte in Lexware auf angenommen oder abgelehnt setzen – das macht nur ein Mensch.' : 'Diese Angebote sind erledigt und erscheinen deshalb nicht mehr oben.'}</p>
      <div class="rows">${ausgeblendet.map(ausgeblendetZeile).join('')}</div></details>` : ''}`;
}

const tageText = n => `${n} ${n === 1 ? 'Tag' : 'Tagen'}`;

/**
 * Eine ruhige Zeile ueber der Liste (w-486): wie viel liegt offen, wie alt, wie oft wird
 * aus einem Angebot ein Auftrag (nur Inhaber). Die Zahl "heute dran" steht schon im Satz darueber.
 */
function lexwareKennzahlZeile(d, sortierung) {
  const k = lexwareKennzahlen(d);
  if (!k || !k.offen) return '';
  const teile = [
    `${k.offen} offen${d.vorgaenge?.length ? ` bei ${d.vorgaenge.length} ${d.vorgaenge.length === 1 ? 'Kunde' : 'Kunden'}` : ''}, zusammen ${geldText({ betrag: k.summe })}`,
    k.mittelTage !== null ? `im Schnitt seit ${tageText(k.mittelTage)}` : null,
    k.aeltesteTage !== null ? `ältestes seit ${tageText(k.aeltesteTage)}` : null,
    k.quote !== null ? `Abschlussquote ${k.quote} % (12 Monate: ${k.angenommen} angenommen, ${k.abgelehnt} abgelehnt)` : null,
  ].filter(Boolean);
  const knoepfe = Object.entries(LEXWARE_SORTIERUNG).map(([wert, text]) =>
    `<button type="button" class="btn btn-sm${sortierung === wert ? ' btn-primary' : ' btn-ghost'}" data-param="las" data-value="${wert === 'nutzen' ? '' : wert}" aria-pressed="${sortierung === wert}">${esc(text)}</button>`).join('');
  return `<div class="small" style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0 0 10px">
    <span>${esc(teile.join(' · '))}</span><span style="display:flex;flex-wrap:wrap;gap:6px">${knoepfe}</span></div>`;
}

async function lexwareVermerken(body, meldung) {
  try {
    const r = await fetch('/api/angebote/lexware', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(`Fehler: ${j.error || r.status}`, 'crit'); return; }
    // Stufe und Reihenfolge rechnet der Server; neu laden statt im Browser nachrechnen.
    kunden.lexware = null;
    ensureLexwareAngebote();
    toast(meldung);
  } catch (e) { toast(`Fehler: ${e.message}`, 'crit'); }
}

export function lexwareKlick(e) {
  const b = e.target.closest('[data-lexware-nachfass]');
  if (b) {
    e.preventDefault();
    lexwareVermerken({ id: b.dataset.lexwareNachfass, status: b.dataset.status }, b.dataset.status === 'offen' ? 'Wieder geöffnet' : `Vermerkt: ${NACHFASS_LABEL[b.dataset.status]}`);
    return true;
  }
  const p = e.target.closest('[data-lexware-post]');
  if (p) { e.preventDefault(); postSuchen(p.dataset.lexwarePost); return true; }
  const f = e.target.closest('[data-lexware-felder-speichern]');
  if (f) {
    e.preventDefault();
    const box = f.closest('[data-lexware-felder]');
    // Nur geaenderte Felder senden; defaultValue ist der Wert beim Anzeigen (ein Kollege kann inzwischen gespeichert haben).
    const feld = n => box?.querySelector(`[name="${n}"]`);
    const namen = ['notiz', 'wiedervorlage', 'zustaendig'];
    const neu = geaenderteFelder(Object.fromEntries(namen.map(n => [n, feld(n)?.value ?? ''])), Object.fromEntries(namen.map(n => [n, feld(n)?.defaultValue ?? ''])));
    if (!Object.keys(neu).length) { toast('Nichts geändert'); return true; }
    lexwareVermerken({ id: f.dataset.lexwareFelderSpeichern, ...neu }, 'Gespeichert');
    return true;
  }
  return false;
}

/** "Abgesagt, weil …": ein Griff in die Auswahl vermerkt Ergebnis und Grund zusammen. */
export function lexwareAenderung(e) {
  const s = e.target.closest?.('select[data-lexware-absage]');
  if (!s) return false;
  if (!s.value) return true;
  lexwareVermerken({ id: s.dataset.lexwareAbsage, status: 'abgesagt', absagegrund: s.value }, `Vermerkt: Abgesagt (${ABSAGE_GRUENDE[s.value]})`);
  return true;
}

export function ensureKundenWarenkoerbe() {
  if (kunden.warenkoerbe || kunden.loadingWarenkoerbe) return;
  kunden.loadingWarenkoerbe = true;
  fetchEinkauf('/api/warenkoerbe/liste').then(d => {
    kunden.warenkoerbe = d; kunden.loadingWarenkoerbe = false;
    if (['heute', 'kunden'].includes(state.route.view)) render();
  });
}

/** Wie lange liegt das schon? Alter in Tagen, ab 14 Tagen hervorgehoben. */
function liegtSeit(iso) {
  if (!iso) return '';
  const tage = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (!Number.isFinite(tage)) return '';
  const text = tage === 0 ? 'heute' : tage === 1 ? 'seit gestern' : `seit ${tage} Tagen`;
  return tage >= 14 ? `<span class="badge gap">${esc(text)}</span>` : `<span class="small muted">${esc(text)}</span>`;
}

function kontaktZeile(k) {
  const teile = [];
  if (k.email) teile.push(`<a href="mailto:${esc(k.email)}">${esc(k.email)}</a>`);
  if (k.telefon) teile.push(`<a href="tel:${esc(String(k.telefon).replace(/\s/g, ''))}">${esc(k.telefon)}</a>`);
  return teile.length ? teile.join(' · ') : '<span class="muted">keine Kontaktdaten hinterlegt</span>';
}

function positionenKurz(positionen) {
  const liste = (positionen || []).map(p => `${p.menge}× ${p.titel}${p.variante ? ` (${p.variante})` : ''}`);
  if (!liste.length) return '<span class="muted">keine Positionen</span>';
  return esc(liste.slice(0, 3).join(' · ')) + (liste.length > 3 ? ` <span class="muted">+${liste.length - 3} weitere</span>` : '');
}

function betragText(betrag, waehrung) {
  return geldText({ betrag, waehrung });
}

/** Antwort per WhatsApp: Text und Link kommen fertig, abschicken tut immer der Mitarbeiter. */
function whatsappKnoepfe(a, konto) {
  if (!ANGEBOT_OFFEN.has(a.status) || istNurLesend() || !angebotVollstaendig(a)) return '';
  const admin = angebotAdminLink(a.id);
  const adminKnopf = admin ? `<a class="btn btn-sm" href="${esc(admin)}" target="_blank" rel="noopener" title="Nach dem Geldeingang dort als bezahlt markieren">In Shopify öffnen ↗</a>` : '';
  const text = angebotNachricht(a, konto);
  // Eigene Zeile ueber die volle Breite: rechts neben dem Text quetschten vier Knoepfe die Kundenangaben.
  const zeile = inhalt => `<div class="r" style="grid-column:1 / -1">${inhalt}</div>`;
  if (!text) return adminKnopf && zeile(adminKnopf);
  const link = whatsappLink(a.telefon, text);
  return zeile(`${a.versandEingetragen ? '' : '<span class="small muted">Kein Versand im Angebot eingetragen. Betrag vor dem Senden prüfen.</span>'}
      ${link ? `<a class="btn btn-sm" href="${esc(link)}" target="_blank" rel="noopener">In WhatsApp öffnen ↗</a>` : ''}
      <button type="button" class="btn btn-sm" data-kopiertext="${esc(text)}">Text kopieren</button>
      ${adminKnopf}`);
}

function angebotZeile(a, konto) {
  return `<div class="row">
    <div>
      <div class="t">${esc(a.nummer)} · ${esc(a.kunde || 'ohne Kundennamen')} ${liegtSeit(a.erstelltAm)}</div>
      <div class="m">${positionenKurz(a.positionen)}</div>
      <div class="small">${kontaktZeile(a)}</div>
    </div>
    <div class="r">
      <div class="t">${betragText(a.betrag, a.waehrung)}</div>
      <div class="m">${esc(ANGEBOT_STATUS_TEXT[a.status] || a.status || 'Status unbekannt')}</div>
      ${a.rechnungUrl ? `<a class="btn btn-sm" href="${esc(a.rechnungUrl)}" target="_blank" rel="noopener">Angebot öffnen ↗</a>` : ''}
    </div>
    ${whatsappKnoepfe(a, konto)}
  </div>`;
}

// Offen heisst: der Kunde wartet. Ein verschicktes Angebot (INVOICE_SENT) ist
// genauso offen wie ein angelegtes - es lag sonst im zugeklappten Block
// "erledigte Angebote" (operations/lib/angebote.mjs zaehlt beide als offen).
const ANGEBOT_OFFEN = new Set(['OPEN', 'INVOICE_SENT']);
const ANGEBOT_STATUS_TEXT = {
  OPEN: 'offen – Kunde wartet',
  INVOICE_SENT: 'Angebot verschickt – Kunde hat noch nicht bezahlt',
  COMPLETED: 'in Bestellung umgewandelt',
};

export function viewKundenAngebote() {
  ensureKundenAngebote();
  const d = kunden.angebote;
  if (!d && kunden.loadingAngebote) return `<div class="empty">Lade Angebote …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Angebote');
  const lexware = lexwareBlock();
  if (!d || !d.verfuegbar) return lexware || emptyState('Noch keine Shop-Angebote abgerufen.', d?.hinweis || '');
  const offen = (d.angebote || []).filter(a => ANGEBOT_OFFEN.has(a.status));
  const rest = (d.angebote || []).filter(a => !ANGEBOT_OFFEN.has(a.status));
  return `${lexware}
    <h2 style="margin:${lexware ? 22 : 0}px 0 6px">Shop-Angebote</h2>
    <p class="small muted" style="margin:0 0 10px">Angebote sind Entwurfsbestellungen aus Shopify. „Offen" heißt: verschickt oder angelegt, aber noch nicht bezahlt – dort wartet jemand auf eine Antwort.</p>
    ${offen.length && !d.kontodaten && !istNurLesend() ? '<p class="notice warn">Für den WhatsApp-Text fehlen die Kontodaten oder die IBAN stimmt nicht. Bitte den Inhaber fragen.</p>' : ''}
    <div class="rows">${offen.length ? offen.map(a => angebotZeile(a, d.kontodaten)).join('') : emptyState('Kein offenes Angebot.', 'Nichts zu tun.')}</div>
    ${rest.length ? `<details style="margin-top:14px"><summary>${rest.length} erledigte Angebote</summary><div class="rows">${rest.map(a => angebotZeile(a, null)).join('')}</div></details>` : ''}`;
}

function warenkorbZeile(w) {
  return `<div class="row">
    <div>
      <div class="t">${esc(w.kunde || 'ohne Namen')} ${liegtSeit(w.zeitpunkt)}${w.nurMuster ? ' <span class="small muted">· nur Muster</span>' : ''}</div>
      <div class="m">${positionenKurz(w.positionen)}</div>
      <div class="small">${kontaktZeile(w)}</div>
    </div>
    <div class="r">
      <div class="t">${betragText(w.wert, w.waehrung)}</div>
      ${w.wiederhergestelltUrl ? `<a class="btn btn-sm" href="${esc(w.wiederhergestelltUrl)}" target="_blank" rel="noopener">Warenkorb öffnen ↗</a>` : '<div class="m">kein Wiederherstellungs-Link</div>'}
    </div>
  </div>`;
}

export function viewKundenWarenkoerbe() {
  ensureKundenWarenkoerbe();
  const d = kunden.warenkoerbe;
  if (!d && kunden.loadingWarenkoerbe) return `<div class="empty">Lade Warenkörbe …</div>`;
  if (d?.fehler) return stoerungState(d, 'Die Warenkörbe');
  if (!d || !d.verfuegbar) return emptyState('Keine Warenkörbe exportiert.', d?.hinweis || 'Daten aktualisieren (braucht den Shopify-Zugang).');
  const liste = [...(d.warenkoerbe || [])].sort((a, b) => (b.wert || 0) - (a.wert || 0));
  const summe = liste.filter(w => !w.nurMuster).reduce((s, w) => s + (w.wert || 0), 0);
  const musterAnzahl = liste.filter(w => w.nurMuster).length;
  return `
    <p class="small muted" style="margin:0 0 10px">Kunden, die den Kauf abgebrochen haben – nach Wert sortiert, zusammen ${geldText({ betrag: summe })}${musterAnzahl ? ` (ohne ${musterAnzahl} reine Musterkörbe)` : ''}. Anrufen oder anschreiben lohnt sich meist bei den obersten.${d.testAusgeblendet ? ` ${d.testAusgeblendet === 1 ? 'Ein Testkauf ist' : `${d.testAusgeblendet} Testkäufe sind`} ausgeblendet.` : ''}</p>
    <div class="rows">${liste.length ? liste.map(warenkorbZeile).join('') : emptyState('Kein liegengebliebener Warenkorb.', '')}</div>`;
}
