// Hinweis (PreToolUse, Werkzeuge Agent/Task): Ein Subagent ohne `model` erbt das
// grosse Hauptmodell. Messung (Audit Nr. 7): rund 68 % der Subagenten starteten
// ohne Modellangabe. Der Hook gibt nur einen Hinweis in den Kontext, der Aufruf
// laeuft durch (kein permissionDecision). Er blockt nie: bei kaputtem stdin
// keine Ausgabe, Exit 0. Forks erben das Modell immer und bekommen keinen Hinweis.
// Ausgabeformat wie deploy-command-guard.mjs (hookSpecificOutput.additionalContext).

const HINWEIS =
  'Subagent ohne Modellangabe erbt das grosse Modell. Regel (AGENTS.md / godmode:model-routing): ' +
  'Suchen, Lesen, Screenshots und einfache Pruefungen mit model: "haiku"; mittlere Umsetzung mit ' +
  'model: "sonnet"; das grosse Modell nur fuer Entwurf, kritische Reviews und Preis-/Variantenlogik. ' +
  'Beim naechsten Aufruf model setzen.';

export function brauchtHinweis(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return false;
  if (toolInput.subagent_type === 'fork') return false;
  const model = toolInput.model;
  return !(typeof model === 'string' && model.trim() !== '');
}

async function stdinJson() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  return JSON.parse(input || '{}');
}

// Nur als Hook ausfuehren, nicht beim Import aus den Tests.
if (process.argv[1]?.endsWith('agent-modell-hinweis.mjs')) {
  let input;
  try {
    input = await stdinJson();
  } catch {
    process.exit(0);
  }
  if (input?.tool_input && brauchtHinweis(input.tool_input)) {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: HINWEIS } })}\n`);
  }
}
