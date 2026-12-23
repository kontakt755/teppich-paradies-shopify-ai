#!/usr/bin/env node
/**
 * Fertigen WhatsApp-Text aufs Handy schicken (Benutzer 16.12.2026: "per Telegram soll das immer kommen"):
 * legt beim Worker tp-whatsapp-eingang einen 48-h-Link an und schickt per Telegram nur den Knopf dorthin.
 * Weder Text noch Nummer stehen in Telegram; an den Kunden sendet ein Mensch.
 *
 *   node operations/scripts/whatsapp-link.mjs <textdatei> [nummer]   # ohne Nummer waehlt man den Chat in WhatsApp
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leseZugang, e164 } from '../lib/whatsapp-api.mjs';
import { leseTelegram, sendeTelegram } from '../lib/sekretaer.mjs';

const [datei, roh] = process.argv.slice(2);
if (!datei) { console.error('Aufruf: node operations/scripts/whatsapp-link.mjs <textdatei> [nummer]'); process.exit(2); }
const text = fs.readFileSync(datei, 'utf8').trim();
if (!text || text.length > 2000) { console.error(`Text ist leer oder länger als 2000 Zeichen (${text.length}).`); process.exit(2); }
const an = roh ? e164(roh) : '';
if (roh && !an) { console.error('Nummer nicht lesbar.'); process.exit(2); }

const privat = process.env.TP_PRIVAT_DIR || path.join(os.homedir(), 'teppich-paradies-analyse');
const zugang = leseZugang(privat);
if (!zugang?.eingang?.url || !zugang?.eingang?.schluessel) { console.error('whatsapp/zugang.json ohne eingang {url, schluessel}'); process.exit(1); }
const t = leseTelegram(privat);
if (!t.ok) { console.error(t.grund); process.exit(1); }

const basis = zugang.eingang.url.replace(/\/$/, '');
const r = await fetch(`${basis}/link`, { method: 'POST', headers: { Authorization: `Bearer ${zugang.eingang.schluessel}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ an, text }), signal: AbortSignal.timeout(20_000) });
if (!r.ok) { console.error(`Link nicht angelegt: HTTP ${r.status}`); process.exit(1); }
const { pfad } = await r.json();
await sendeTelegram({ token: t.token, chatId: t.chatId, text: 'WhatsApp-Text ist vorbereitet.', knoepfe: [[{ text: 'In WhatsApp öffnen', url: basis + pfad }]] });
console.log('Telegram-Hinweis gesendet (Link 48 h gültig).');
