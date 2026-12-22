/** Ladenpost: kleine Regeln der Ansicht, testbar ohne DOM. */

const ZITAT = /^(?:>|-{2,}\s*(?:Urspr(?:ü|ue)ngliche Nachricht|Original Message|Weitergeleitete Nachricht)|_{10,}\s*$|(?:Am|On) .{6,160}(?:schrieb|wrote).{0,120}:\s*$)/i;
const KOPFBLOCK = /^(?:Von|From):\s.+/i;

/** Trennt die neue Nachricht vom zitierten Verlauf darunter. Nichts geht verloren: neu + alt = ganzer Text. */
export function teileZitat(text) {
  const zeilen = String(text || '').split('\n');
  const i = zeilen.findIndex((z, n) => ZITAT.test(z.trim())
    || (KOPFBLOCK.test(z.trim()) && zeilen.slice(n + 1, n + 5).some(x => /^(?:Gesendet|Sent|Datum|Date):/i.test(x.trim()))));
  // Steht das Zitat ganz oben (weitergeleitete Mail), ist es der Inhalt und bleibt offen.
  if (i < 0 || !zeilen.slice(0, i).join('').trim()) return { neu: String(text || '').trim(), alt: '' };
  return { neu: zeilen.slice(0, i).join('\n').trim(), alt: zeilen.slice(i).join('\n').trim() };
}

/** Heute nur Uhrzeit, sonst Tag und Monat, aeltere Jahre mit Jahr. */
export function kurzZeit(iso, jetzt = new Date()) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  if (d.toDateString() === jetzt.toDateString()) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === jetzt.getFullYear() ? {} : { year: '2-digit' }) });
}
