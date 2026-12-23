/**
 * Muster nachfassen: unklare Zustellungen (SMTP-Antwort blieb aus, Eintrag status "sendet" + unklar)
 * nur lesend gegen den Gesendet-Bereich des Postfachs abgleichen. Nie ein zweites Mal senden:
 *   gefunden       -> der Eintrag gilt als gesendet (der Lauf traegt danach die Zeitleiste nach)
 *   nicht gefunden -> bleibt "unklar", wird genau einmal gemeldet (Feld `unklarGemeldet`)
 */
import { nachrichtenNurLesend } from './imap-lesen.mjs';

const TAG = 86_400_000;

/** Gmail-Suche: eigene Mail an diese Adresse mit diesem Betreff, ab dem Tag vor dem Versuch. */
export function sucheGesendet(eintrag) {
  const von = new Date(Date.parse(eintrag.am) - TAG);
  const tag = `${von.getUTCFullYear()}/${String(von.getUTCMonth() + 1).padStart(2, '0')}/${String(von.getUTCDate()).padStart(2, '0')}`;
  const betreff = String(eintrag.betreff || '').replace(/["()\\{}]/g, ' ').replace(/\s+/g, ' ').trim();
  const an = String(eintrag.an || '').replace(/["()\\{}\s]/g, '');
  return `in:sent to:${an} ${betreff ? `subject:"${betreff}" ` : ''}after:${tag}`;
}

export const istUnklar = s => Boolean(s && s.status === 'sendet' && s.unklar === true && s.an && s.am && !Number.isNaN(Date.parse(s.am)));

/**
 * Gleicht alle unklaren Eintraege ab. Liefert { gefunden: [id], offen: [id], fehler }.
 * Eine gescheiterte Suche aendert nichts (die Eintraege bleiben unklar, kein Fehler im Lauf).
 */
export async function unklareAbgleichen({ zugang, sendungen = [], lesen = nachrichtenNurLesend } = {}) {
  const ergebnis = { gefunden: [], offen: [], fehler: null };
  const kandidaten = sendungen.filter(s => istUnklar(s) && s.id);
  if (!kandidaten.length) return ergebnis;
  const gruppen = new Map();
  for (const s of kandidaten) {
    const k = `${s.an}|${s.betreff}|${s.am}`;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(s);
  }
  for (const gruppe of gruppen.values()) {
    let treffer;
    try {
      const r = await lesen(zugang, [sucheGesendet(gruppe[0])], { auswahl: () => true, maxBytes: 4000 });
      treffer = (r?.nachrichten || []).length > 0;
    } catch (e) {
      ergebnis.fehler = String(e?.message || e).slice(0, 160);
      continue;
    }
    for (const s of gruppe) (treffer ? ergebnis.gefunden : ergebnis.offen).push(s.id);
  }
  return ergebnis;
}
