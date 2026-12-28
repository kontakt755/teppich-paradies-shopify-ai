/**
 * Tagesergebnis der Google-Ads-Beobachtung fuer "Heute" (w-515, Entscheidung 25.12.2026 "Nur Werbung jetzt").
 *
 * Die taegliche Aufgabe `shopping-teppichboden-beobachten` liest Ads, GA4 und Shopify und schrieb bisher nur
 * einen Textbericht. Sie uebergibt jetzt zusaetzlich die Rohzahlen; ob daraus eine Meldung wird, entscheidet
 * dieser Code und nicht die KI. Budgets und Gebote aendert hier niemand.
 */
export const GRENZE_KOSTEN_14T = 150;

const text = (w, max) => String(w ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Rohzahlen pruefen und zum Stand machen. Wirft bei unvollstaendigen Angaben, statt still "alles gut" abzulegen. */
export function standAus(eingabe, jetzt = new Date()) {
  const fehler = [];
  const e = eingabe && typeof eingabe === 'object' && !Array.isArray(eingabe) ? eingabe : {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datenBis || '')) fehler.push('datenBis fehlt (JJJJ-MM-TT)');
  const zustand = e.messung?.zustand;
  if (!['ok', 'gestoert'].includes(zustand)) fehler.push('messung.zustand muss "ok" oder "gestoert" sein');
  if (zustand === 'gestoert' && !text(e.messung.text, 300)) fehler.push('messung.text fehlt (was ist gestoert, mit Zahlen)');
  if (!Array.isArray(e.kampagnen) || !e.kampagnen.length) fehler.push('kampagnen fehlt (alle aktiven Kampagnen)');
  const kampagnen = (Array.isArray(e.kampagnen) ? e.kampagnen : []).map((k, i) => {
    const name = text(k?.name, 80);
    if (!name) fehler.push(`kampagnen[${i}].name fehlt`);
    if (typeof k?.kosten14 !== 'number' || !(k.kosten14 >= 0)) fehler.push(`kampagnen[${i}].kosten14 muss eine Zahl sein (Euro, 14 Tage)`);
    if (!Number.isInteger(k?.kaeufe14) || k.kaeufe14 < 0) fehler.push(`kampagnen[${i}].kaeufe14 muss eine ganze Zahl sein (Shopify, Warenart, 14 Tage)`);
    return { name, kosten14: k?.kosten14, kaeufe14: k?.kaeufe14 };
  });
  if (fehler.length) throw new Error(fehler.join('; '));
  return {
    geprueftAm: jetzt.toISOString(), datenBis: e.datenBis,
    messung: { zustand, text: text(e.messung.text, 300) },
    kampagnen, ohneKauf: kampagnen.filter(k => k.kosten14 > GRENZE_KOSTEN_14T && k.kaeufe14 === 0),
  };
}
