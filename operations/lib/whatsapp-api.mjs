/**
 * WhatsApp Cloud API von Meta (Benutzer 08.12.2026): Vorlagen-Nachrichten von der zweiten Firmennummer senden.
 *
 * Zugang nur privat: $TP_PRIVAT_DIR/whatsapp/zugang.json (chmod 600) mit phoneNumberId, wabaId und dem Token des
 * Systemnutzers. Der Token steht nie im Repository, in Logs oder Fehlermeldungen.
 * Gesendet werden nur von Meta freigegebene Vorlagen; freie Texte gehen ausserhalb des 24-Stunden-Fensters nicht.
 */
import fs from 'node:fs';
import path from 'node:path';

const GRAPH = 'https://graph.facebook.com/v21.0';

export const zugangPfad = privat => path.join(privat, 'whatsapp', 'zugang.json');

/** Zugang oder null, wenn Datei oder Token fehlen (dann wartet der Versand). Kaputtes JSON ist ein Fehler, kein "fehlt". */
export function leseZugang(privat) {
  let roh;
  try { roh = fs.readFileSync(zugangPfad(privat), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const z = JSON.parse(roh);
  return z?.token && z?.phoneNumberId ? z : null;
}

/** "0152 1234 5678" / "+49 152 …" -> "4915212345678"; null ohne deutsche Mobilnummer. */
export function e164(nummer) {
  let n = String(nummer ?? '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1);
  else if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = `49${n.slice(1)}`;
  return /^491[5-7]\d{7,10}$/.test(n) ? n : null;
}

const ohneToken = (text, token) => (token ? String(text).split(token).join('<token>') : String(text));

/**
 * Sendet eine Vorlage. Rueckgabe {ok:true, id} oder {ok:false, fehler} - wirft nie, damit ein Empfaenger den
 * anderen nicht aufhaelt. fetchFn fuer Tests.
 */
export async function sendeVorlage({ zugang, an, name, params = [], sprache = 'de', fetchFn = fetch }) {
  const nr = e164(an);
  if (!nr) return { ok: false, fehler: 'keine gültige Mobilnummer' };
  const body = {
    messaging_product: 'whatsapp', to: nr, type: 'template',
    template: { name, language: { code: sprache }, components: [{ type: 'body', parameters: params.map(text => ({ type: 'text', text: String(text) })) }] },
  };
  try {
    const r = await fetchFn(`${GRAPH}/${zugang.phoneNumberId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${zugang.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j?.messages?.[0]?.id) return { ok: true, id: j.messages[0].id };
    const e = j?.error;
    return { ok: false, fehler: ohneToken(e ? `${e.code ?? ''} ${e.error_data?.details || e.message || ''}`.trim() : `HTTP ${r.status}`, zugang.token) };
  } catch (e) {
    return { ok: false, fehler: ohneToken(e?.message || e, zugang.token) };
  }
}

/**
 * Freier Text - nur innerhalb von 24 Stunden nach der letzten Nachricht des Empfaengers (sonst Meta-Fehler 131047).
 * Rueckgabe wie sendeVorlage, zusaetzlich code (Meta-Fehlercode), damit der Aufrufer auf eine Vorlage ausweichen kann.
 */
export async function sendeText({ zugang, an, text, fetchFn = fetch }) {
  const nr = e164(an);
  if (!nr) return { ok: false, fehler: 'keine gültige Mobilnummer' };
  const body = { messaging_product: 'whatsapp', to: nr, type: 'text', text: { body: String(text).slice(0, 4096), preview_url: false } };
  try {
    const r = await fetchFn(`${GRAPH}/${zugang.phoneNumberId}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${zugang.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j?.messages?.[0]?.id) return { ok: true, id: j.messages[0].id };
    const e = j?.error;
    return { ok: false, code: e?.code ?? null, fehler: ohneToken(e ? `${e.code ?? ''} ${e.error_data?.details || e.message || ''}`.trim() : `HTTP ${r.status}`, zugang.token) };
  } catch (e) {
    return { ok: false, code: null, fehler: ohneToken(e?.message || e, zugang.token) };
  }
}

/** Utility-Vorlage bei Meta einreichen (Pruefung durch Meta, meist Minuten). Wirft bei Fehler, ohne Token. */
export async function reicheVorlageEin({ zugang, name, text, beispiel = [], sprache = 'de', fetchFn = fetch }) {
  const body = { name, language: sprache, category: 'UTILITY', components: [{ type: 'BODY', text, ...(beispiel.length ? { example: { body_text: [beispiel.map(String)] } } : {}) }] };
  const r = await fetchFn(`${GRAPH}/${zugang.wabaId}/message_templates`, {
    method: 'POST', headers: { Authorization: `Bearer ${zugang.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(ohneToken(j?.error?.error_user_msg || j?.error?.message || `HTTP ${r.status}`, zugang.token));
  return { id: j.id, status: j.status, kategorie: j.category };
}

/** Status der Vorlagen bei Meta: { kettel_abholen: 'APPROVED', … }. */
export async function vorlagenStatus({ zugang, fetchFn = fetch }) {
  const r = await fetchFn(`${GRAPH}/${zugang.wabaId}/message_templates?fields=name,status&limit=100`, { headers: { Authorization: `Bearer ${zugang.token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(ohneToken(j?.error?.message || `HTTP ${r.status}`, zugang.token));
  return Object.fromEntries((j.data || []).map(t => [t.name, t.status]));
}
