/**
 * "Angefragt - noch nicht bestellen" je Bestellung (Benutzer 11.12.2026): solange eine Antwort aussteht
 * (z. B. Preis oder Machbarkeit beim Lieferanten), darf die Ware nicht bestellt werden. Die Ablage liegt nur
 * unter $TP_PRIVAT_DIR/bestell-warten.json. Muster sind nie betroffen.
 */
import fs from 'node:fs';
import path from 'node:path';

export class BestellWartenFehler extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export const bestellWartenPfad = privat => path.join(privat, 'bestell-warten.json');

/** Nur eine fehlende Datei ist leer; eine kaputte wirft, sonst waere die Sperre still weg. */
export function leseWartende(privat) {
  let roh;
  try { roh = fs.readFileSync(bestellWartenPfad(privat), 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new BestellWartenFehler('„Noch nicht bestellen“-Liste nicht lesbar (bestell-warten.json).', 500);
  }
  try {
    const d = JSON.parse(roh);
    if (d?.eintraege && typeof d.eintraege === 'object' && !Array.isArray(d.eintraege)) return d.eintraege;
  } catch { /* unten */ }
  throw new BestellWartenFehler('„Noch nicht bestellen“-Liste ist beschädigt (bestell-warten.json).', 500);
}

function schreibe(privat, eintraege) {
  const datei = bestellWartenPfad(privat);
  fs.writeFileSync(`${datei}.tmp`, `${JSON.stringify({ version: 1, eintraege }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(`${datei}.tmp`, datei);
}

export function setzeWartend(privat, { orderId, orderName, text, actor, jetzt = new Date() } = {}) {
  const grund = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!orderId) throw new BestellWartenFehler('orderId ist Pflicht');
  if (!grund) throw new BestellWartenFehler('Bitte kurz schreiben, worauf wir warten.');
  const alle = leseWartende(privat);
  alle[orderId] = { orderId: String(orderId), orderName: String(orderName || ''), text: grund, seit: jetzt.toISOString(), von: String(actor || '') };
  schreibe(privat, alle);
  return alle[orderId];
}

export function hebeWartendAuf(privat, orderId) {
  const alle = leseWartende(privat);
  if (!alle[orderId]) return false;
  delete alle[orderId];
  schreibe(privat, alle);
  return true;
}

/** Haengt den Grund an Auftrag und Warenpositionen des Bestellmodells - dort greifen Anzeigen, Sperren und Sekretaer. */
export function markiereWartende(modell, eintraege) {
  const grund = id => eintraege[id]?.text || null;
  for (const a of [...(modell.auftraege || []), ...(modell.testauftraege || [])]) {
    if (!grund(a.id)) continue;
    a.wartetAufAntwort = grund(a.id);
    for (const p of a.positionen || []) if (!p.istMuster && !p.eigenleistung) p.wartetAufAntwort = grund(a.id);
  }
  for (const g of modell.gruppen || []) {
    for (const p of g.positionen || []) if (!p.eigenleistung && grund(p.orderId)) p.wartetAufAntwort = grund(p.orderId);
  }
  return modell;
}
