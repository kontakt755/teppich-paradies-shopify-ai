/**
 * Ladenpost: Knopf "Antwort vorschlagen" (nur mit Schalter, siehe operations/lib/ladenpost-ki.mjs). Der Vorschlag landet im
 * Textfeld und ist als Vorschlag gekennzeichnet, bis er verworfen oder gesendet ist. Eigener Text wird nie ersetzt: steht
 * schon etwas da, kommt der Vorschlag nach Rueckfrage darunter. Gesendet wird nur mit "Senden"; offene Stellen
 * ("[Termin prüfen: …]", Luecken "[… eintragen]") sperren das Senden ueber offenerPlatzhalter.
 */
import { esc, toast } from '../kern/helfer.mjs';
import { orgSchreiben } from '../kern/api.mjs';
import { KI_HAKEN, kiSendeFehler } from '../lib/ladenpost-ki-senden.mjs';

const KLAMMER = /\[[^\]\n]*(?:eintragen|prüfen|pruefen|beifügen|ergänzen)[^\]\n]*\]/gi;
const LUECKE = '[… eintragen]';
/** Offene Stellen im Text, je Wortlaut einmal; Luecken "[… eintragen]" gezaehlt statt einzeln. */
export function offeneStellen(text) {
  const alle = String(text || '').match(KLAMMER) || [];
  const luecken = alle.filter(p => p === LUECKE).length;
  return { stellen: [...new Set(alle.filter(p => p !== LUECKE).map(p => p.slice(1, -1).trim()))], luecken };
}
const fehlerText = e => (e.status ? e.message : 'Keine Verbindung zum Dashboard am Mac. Bitte gleich noch einmal versuchen.');

/** "Bitte prüfen" ueber dem Textfeld, aus dem aktuellen Text (folgt beim Tippen). */
export function pruefListe(text) {
  const { stellen, luecken } = offeneStellen(text);
  if (!stellen.length && !luecken) return '<p class="small muted" role="status">Keine markierten Stellen mehr. Vor dem Senden trotzdem ganz lesen.</p>';
  return `<p class="notice warn small" role="status"><strong>Bitte prüfen:</strong> ${[...stellen.map(esc), luecken ? `${luecken} ${luecken === 1 ? 'Lücke' : 'Lücken'} „[… eintragen]“ ausfüllen` : ''].filter(Boolean).join(' · ')}. Senden geht erst, wenn alles ausgefüllt ist.</p>`;
}

export function vorschlagBlock(b) {
  const zu = b.laeuft ? ' disabled' : '';
  const v = b.ki.vorschlag;
  return `<div class="post-ki" data-post-ki="vorschlag">
      <label class="post-feld"><span>Stichworte</span><input id="briefStichworte" value="${esc(b.ki.stichworte)}" maxlength="1000" placeholder="z. B. Liefertermin 08.01., Muster geht morgen raus" autocomplete="off" data-focus-erhalten${b.ki.laeuft ? ' disabled' : zu}></label>
      <button type="button" class="btn" data-brief-vorschlag${b.ki.laeuft ? ' disabled' : zu}>${b.ki.laeuft ? 'Vorschlag wird geschrieben …' : 'Antwort vorschlagen'}</button>
      ${b.ki.kurz ? `<p class="small" role="status"><strong>Kurz:</strong> ${esc(b.ki.kurz)}</p>` : ''}
      ${b.ki.fehler ? `<p class="notice warn small" role="alert">${esc(b.ki.fehler)}</p>` : ''}
      ${b.ki.heikel ? '<p class="notice warn small" role="status">Das klingt nach Anwalt, Widerruf oder Rücktritt. Dazu gibt es keinen Vorschlag, bitte selbst antworten oder den Inhaber fragen.</p>' : ''}
      ${b.ki.spam ? '<p class="notice small" role="status">Das sieht nach Werbung oder Spam aus. Kein Vorschlag; im Zweifel nicht antworten.</p>' : ''}
      ${v ? `<div class="notice small" role="status"><strong>Vorschlag von Claude</strong> – bitte ganz lesen und anpassen. Gesendet wird nur mit „Senden“.
        ${(v.hinweise || []).map(h => `<br>${esc(h)}`).join('')}
        <button type="button" class="btn btn-sm" data-brief-vorschlag-weg${zu}>Vorschlag verwerfen</button></div>
      <div data-brief-pruefen>${pruefListe(b.text)}</div>` : ''}
    </div>`;
}

/** Beim Tippen: Liste "Bitte prüfen" nachziehen, ohne neu zu zeichnen (der Fokus bleibt im Textfeld). */
export function vorschlagNachTippen(el, b) {
  const liste = el.closest?.('.post-brief')?.querySelector('[data-brief-pruefen]');
  if (liste) liste.innerHTML = pruefListe(b.text);
}

async function holen(b, { zeichne, merke }) {
  const vorher = b.text;
  // Steht der letzte Vorschlag noch unveraendert da, ersetzt der neue ihn; sonst kommt er unter den Text.
  const alt = b.ki.vorschlag || null;
  const ersetzt = Boolean(alt && vorher === alt.eingefuegt);
  const basis = ersetzt ? alt.vorher : vorher;
  if (!ersetzt && basis.trim() && !window.confirm('Im Textfeld steht schon dein eigener Text. Er bleibt stehen, der Vorschlag kommt darunter. Einverstanden?')) return;
  Object.assign(b.ki, { laeuft: true, kurz: '', heikel: false, spam: false, fehler: '', erkannt: null });
  zeichne();
  try {
    const r = await orgSchreiben('/api/laden/post-entwurf', { id: b.id, stichworte: b.ki.stichworte });
    Object.assign(b.ki, { kurz: r.kurz || '', heikel: Boolean(r.heikel), spam: Boolean(r.spam) });
    if (r.entwurf && b.text === vorher) {
      b.text = basis.trim() ? `${basis.trimEnd()}\n\n${r.entwurf}` : r.entwurf;
      // frueher: ein geaenderter aelterer Vorschlag bleibt nach dem Verwerfen gekennzeichnet.
      b.ki.vorschlag = { vorher: basis, eingefuegt: b.text, hinweise: r.hinweise || [], frueher: ersetzt ? alt.frueher || null : alt };
    } else if (r.entwurf) toast('Du hast inzwischen selbst geschrieben, dein Text bleibt stehen.');
  } catch (err) { b.ki.fehler = fehlerText(err); }
  b.ki.laeuft = false;
  merke(b);
  zeichne();
}

function verwerfen(b, { zeichne, merke }) {
  const v = b.ki.vorschlag;
  if (!v) return;
  if (b.text !== v.eingefuegt && !window.confirm('Du hast den Vorschlag schon geändert. Trotzdem verwerfen? Es bleibt der Text von vor dem Vorschlag.')) return;
  b.text = v.vorher;
  Object.assign(b.ki, { vorschlag: v.frueher || null, erkannt: null });
  merke(b);
  zeichne();
}

/** Woran der Haken haengt: der Vorschlag im Text oder (`erkannt`) Text, in dem erst der Server einen Vorschlag erkannt hat. */
const herkunft = b => b.ki?.vorschlag || b.ki?.erkannt || null;
/** Der Server verlangt den Haken, die Ansicht kannte den Vorschlag nicht mehr (z. B. verworfen): Haken einblenden. */
export function vorschlagErkannt(b) { if (!herkunft(b)) b.ki = { ...b.ki, erkannt: { geprueft: false } }; }
export function vorschlagBestaetigt(b, an) { const h = herkunft(b); if (h) h.geprueft = an; }
/** Feld `ki` im Sendeaufruf. */
export const vorschlagFeld = b => ({ ki: { vorschlag: true, geprueft: Boolean(herkunft(b)?.geprueft) } });

/** Pflicht-Haken ueber "Senden", solange der Text aus einem Vorschlag stammt - auch in neuer Mail und mit Schalter aus. */
export function vorschlagHaken(b) {
  if (!herkunft(b)) return '';
  return `<label class="post-ki-haken small"><input type="checkbox" id="briefKiGeprueft" data-brief-ki-geprueft${herkunft(b).geprueft ? ' checked' : ''}${b.laeuft ? ' disabled' : ''}> ${esc(KI_HAKEN)}</label>`;
}
/** Sendesperre fuer Text aus einem Vorschlag (Luecken in jeder Schreibweise, Haken fehlt); sonst ''. */
export const vorschlagSendeFehler = b => (herkunft(b) ? kiSendeFehler({ text: b.text, geprueft: Boolean(herkunft(b).geprueft) }) : '');

/** Klicks auf die beiden Knoepfe dieses Bausteins. */
export function vorschlagKlick(e, b, mit) {
  if (b.laeuft) return;
  if (e.target.closest('[data-brief-vorschlag-weg]')) verwerfen(b, mit);
  else if (!b.ki.laeuft) holen(b, mit);
}
