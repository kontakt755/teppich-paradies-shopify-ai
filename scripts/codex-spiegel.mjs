#!/usr/bin/env node
// Spiegelt die Claude-Quellen fuer Codex: .claude/skills/** -> .agents/skills/**
// und .claude/agents/*.md -> .codex/agents/*.toml (Audit Nr. 19).
// Die Kopien sind erzeugt und versioniert (damit auch Arbeitskopien sie haben),
// werden nie von Hand bearbeitet und nie umgeschrieben: Dateien gehen byte-gleich
// herueber. (Die alte Handkopie ersetzte "Claude" durch "Codex" und brach damit
// Pfade wie `.Codex/hooks/` und Saetze wie "Codex fragt Codex".)
// Nicht angefasst: .codex/hooks/ und .codex/hooks.json (Schutz-Hooks).
//
//   npm run -s codex:spiegel               Kopien neu erzeugen
//   npm run -s codex:spiegel -- --pruefen  nur vergleichen, Exit 1 bei Abweichung
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILLS = ['.claude/skills', '.agents/skills'];
export const AGENTEN = ['.claude/agents', '.codex/agents'];

function dateien(dir, rel = '') {
  const voll = path.join(dir, rel);
  if (!fs.existsSync(voll)) return [];
  return fs.readdirSync(voll, { withFileTypes: true }).flatMap((e) => {
    const r = path.join(rel, e.name);
    return e.isDirectory() ? dateien(dir, r) : [r];
  }).sort();
}

/** Kopf (name, description) und Text einer Agenten-Markdown-Datei. */
export function agentZerlegen(md) {
  const m = /^---\n([\s\S]*?)\n---\n+([\s\S]*)$/.exec(md);
  if (!m) throw new Error('Agentendatei ohne Kopf (--- name/description ---)');
  const feld = (k) => new RegExp(`^${k}: (.*)$`, 'm').exec(m[1])?.[1].trim();
  const name = feld('name');
  const beschreibung = feld('description');
  if (!name || !beschreibung) throw new Error('Agentendatei braucht name und description');
  return { name, beschreibung, text: m[2].replace(/\s+$/, '') };
}

const basis = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function agentToml(md) {
  const { name, beschreibung, text } = agentZerlegen(md);
  const koerper = text.replace(/\\/g, '\\\\').replace(/"""/g, '""\\"');
  return `name = ${basis(name)}\ndescription = ${basis(beschreibung)}\ndeveloper_instructions = """\n${koerper}\n"""\n`;
}

/** Soll-Zustand: Map relativer Pfad -> Inhalt (Buffer). */
export function sollZustand(wurzel) {
  const soll = new Map();
  const [qs, zs] = SKILLS;
  for (const d of dateien(path.join(wurzel, qs))) soll.set(path.join(zs, d), fs.readFileSync(path.join(wurzel, qs, d)));
  const [qa, za] = AGENTEN;
  for (const d of dateien(path.join(wurzel, qa)).filter((f) => f.endsWith('.md'))) {
    soll.set(path.join(za, d.replace(/\.md$/, '.toml')), Buffer.from(agentToml(fs.readFileSync(path.join(wurzel, qa, d), 'utf8'))));
  }
  return soll;
}

/** Abweichungen: fehlt, anders, ueberzaehlig (Kopie ohne Quelle). */
export function abweichungen(wurzel) {
  const soll = sollZustand(wurzel);
  const aus = [];
  for (const [p, inhalt] of soll) {
    const voll = path.join(wurzel, p);
    if (!fs.existsSync(voll)) aus.push({ art: 'fehlt', pfad: p });
    else if (!fs.readFileSync(voll).equals(inhalt)) aus.push({ art: 'anders', pfad: p });
  }
  for (const [kopie, ordner] of [[SKILLS[1], null], [AGENTEN[1], '.toml']]) {
    for (const d of dateien(path.join(wurzel, kopie))) {
      if (ordner && !d.endsWith(ordner)) continue; // fremde Dateien in .codex/agents bleiben unberuehrt
      if (!soll.has(path.join(kopie, d))) aus.push({ art: 'ueberzaehlig', pfad: path.join(kopie, d) });
    }
  }
  return aus;
}

export function erzeugen(wurzel) {
  const soll = sollZustand(wurzel);
  for (const a of abweichungen(wurzel)) {
    if (a.art === 'ueberzaehlig') fs.rmSync(path.join(wurzel, a.pfad));
  }
  for (const [p, inhalt] of soll) {
    const voll = path.join(wurzel, p);
    fs.mkdirSync(path.dirname(voll), { recursive: true });
    fs.writeFileSync(voll, inhalt);
  }
  return soll.size;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (process.argv.includes('--pruefen')) {
    const ab = abweichungen(wurzel);
    for (const a of ab) console.error(`${a.art}: ${a.pfad}`);
    if (ab.length) { console.error('Codex-Kopien weichen von .claude/ ab: npm run -s codex:spiegel'); process.exit(1); }
    console.log('Codex-Kopien stimmen mit .claude/ ueberein.');
  } else {
    console.log(`${erzeugen(wurzel)} Dateien gespiegelt.`);
  }
}
