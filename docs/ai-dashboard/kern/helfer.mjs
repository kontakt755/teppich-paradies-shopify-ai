/**
 * Kleine Helfer ohne eigenes Wissen ueber Ansichten: DOM-Zugriff, Escaping, Datum,
 * Preis, Geldbetrag, Mehrzahl, GitHub-Adressen, Toast.
 *
 * Jeder Wert, der in HTML landet, geht durch esc().
 */
import { REPO_URL } from './konfig.mjs';

export const $ = sel => document.querySelector(sel);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';
export const fmtDateTime = iso => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
export const ago = iso => { if (!iso) return '–'; const m = Math.round((Date.now() - new Date(iso)) / 60000); if (m < 60) return `vor ${m} Min.`; const h = Math.round(m / 60); if (h < 48) return `vor ${h} Std.`; return `vor ${Math.round(h / 24)} Tagen`; };
export const since = iso => ago(iso).replace(/^vor /, 'seit ');
/**
 * "14:30" fuer heute, "11.10. 14:30" fuer jeden anderen Tag. Nur die Uhrzeit
 * sah bei einem Stand von vorgestern genauso frisch aus wie einer von eben.
 */
export function chipZeit(iso, jetzt = new Date()) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const heute = d.toDateString() === jetzt.toDateString();
  return heute ? uhr : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${uhr}`;
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const issueUrl = n => `${REPO_URL}/issues/${n}`;
export const newIssueUrl = (params = {}) => `${REPO_URL}/issues/new?${new URLSearchParams(params)}`;

// Zeitpunkt der letzten Stoerung (Server antwortet 5xx, keine Verbindung,
// JS-Fehler). Kommt gleich danach eine rote Rueckmeldung, traegt sie einen
// Knopf "Melden": wer gerade gescheitert ist, soll das mit einem Tipp melden
// koennen - Seite und Fehlermeldung haengt "Fehler melden" selbst an.
let letzteStoerung = 0;
export function merkeStoerung() { letzteStoerung = Date.now(); }

/**
 * Fehlerhinweise der Ladenpost (Art 'err') bleiben stehen, bis jemand sie schliesst (Knopf, Esc) oder die naechste
 * Aktion gelingt: lange Saetze waren nach 4,2 s weg, bevor man sie gelesen hatte. Alle anderen verschwinden von selbst.
 * Sie gehen beim Wechsel in andere Bereiche mit und beginnen deshalb mit "Ladenpost:". Zu sehen ist nur der neueste
 * (app.css); die uebrigen zaehlt sein Knopf, "Schließen" zeigt den naechsten. So faellt keiner ungelesen weg.
 */
const bleibt = el => / err( |$)/.test(el.className);
const stehende = () => [...($('#toastRoot')?.children || [])].filter(bleibt);
/**
 * Merkt die Fehlerhinweise, die JETZT stehen, und liefert die Funktion, die genau sie wegnimmt. Beim Klick aufrufen, das
 * Ergebnis erst nach dem Gelingen: ein Fehler, der inzwischen dazukam, bleibt so stehen. `text`: nur dieser Hinweis.
 */
export function stehendeHinweise(text = null) {
  const da = stehende().filter(el => text === null || el.dataset.text === text);
  return () => { for (const el of da) el.remove(); zaehleHinweise(); };
}
/** Esc: den neuesten stehenden Hinweis schliessen; false = es stand keiner. */
export function schliesseHinweis() {
  const el = stehende().at(-1);
  el?.remove();
  zaehleHinweise();
  return Boolean(el);
}
/** Knopf jedes stehenden Hinweises: wie viele nach ihm noch kommen. */
function zaehleHinweise() {
  stehende().forEach((el, n) => {
    const knopf = [...el.children].find(k => k.className === 'toast-knopf');
    const mehr = n ? ` (${n} ${n === 1 ? 'weiterer' : 'weitere'})` : '';
    knopf.textContent = `Schließen${mehr}`;
    knopf.setAttribute('aria-label', `Hinweis schließen${mehr}`);
  });
}
// Wo der Fokus vor dem ersten "Schließen" war (etwa im Textfeld): dorthin geht er nach dem letzten zurueck.
let vorher = null;
function schliessKnopf(el) {
  const knopf = document.createElement('button');
  knopf.type = 'button'; knopf.className = 'toast-knopf';
  knopf.addEventListener('focus', e => { if (e.relatedTarget) vorher = e.relatedTarget; });
  knopf.addEventListener('click', () => {
    el.remove();
    zaehleHinweise();
    const naechster = stehende().at(-1);
    if (naechster) { [...naechster.children].find(k => k.className === 'toast-knopf')?.focus({ preventScroll: true }); return; }
    if (vorher?.isConnected) vorher.focus({ preventScroll: true });
    vorher = null;
  });
  return knopf;
}
/** Hoehe der stehenden Hinweise als --hinweis-h: die Seite laesst unten so viel Platz, kein Knopf bleibt darunter (app.css). */
let waechter = null;
function haltePlatzFrei(ablage) {
  if (waechter || !globalThis.ResizeObserver) return;
  waechter = new ResizeObserver(() => document.documentElement.style.setProperty('--hinweis-h', stehende().length ? `${ablage.offsetHeight + 20}px` : '0px'));
  waechter.observe(ablage);
}

export function toast(text, kind = '', { dauer = null } = {}) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.textContent = text;
  // Nicht im offenen Melde-Dialog: der Knopf wuerde ihn samt Eingabe neu oeffnen.
  const melden = kind === 'crit' && Date.now() - letzteStoerung < 3000 && !document.querySelector('.fm-dialog');
  if (melden) {
    const knopf = document.createElement('button');
    knopf.type = 'button'; knopf.className = 'toast-knopf'; knopf.textContent = 'Melden';
    knopf.dataset.fehlerMelden = '';
    el.append(knopf);
  }
  const ablage = $('#toastRoot');
  const steht = bleibt(el);
  if (steht) {
    // Derselbe Fehler noch einmal: nicht stapeln, aber neu einsetzen, damit er wieder vorgelesen wird.
    stehendeHinweise(text)();
    el.dataset.text = text;
    el.textContent = `Ladenpost: ${text}`;
    el.append(schliessKnopf(el));
    haltePlatzFrei(ablage);
  }
  ablage.appendChild(el);
  if (steht) zaehleHinweise();
  // Hoechstens drei sind auf einmal zu sehen, sonst stapeln sie sich bis ueber die Dialogfelder. Stehende Fehlerhinweise
  // belegen zusammen einen Platz und weichen nie; nur Kurzlebiges geht.
  // Einmal auswaehlen, dann entfernen (keine while-Schleife): ein Durchgang, der nie haengen kann.
  const kurz = [...ablage.children].filter(x => x !== el && !bleibt(x));
  for (const x of kurz.slice(0, Math.max(0, kurz.length - (!steht && stehende().length ? 1 : 2)))) x.remove();
  if (!steht) setTimeout(() => el.remove(), dauer || (melden ? 9000 : 4200));
}

/** Geldbetrag deutsch: "0,00 €", "1.234,50 €"; andere Waehrungen mit ihrem Kuerzel. */
export function geldText(g) {
  if (!g || g.betrag === null || g.betrag === undefined || !Number.isFinite(Number(g.betrag))) return '–';
  const w = g.waehrung || 'EUR';
  return `${fmtPreis(g.betrag)} ${w === 'EUR' ? '€' : esc(w)}`;
}

export const NICHT_HINTERLEGT = '<span class="small muted">nicht hinterlegt</span>';

/** Handybreite (wie die meisten Umbrueche in den Stilen): dort klappen lange Listenteile ein. */
export const istSchmal = () => Boolean(globalThis.matchMedia?.('(max-width: 640px)').matches);

export function fmtPreis(n) { return Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
