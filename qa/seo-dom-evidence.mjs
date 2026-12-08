/**
 * Sichtbare Touch-Ziele inklusive zugeordnetem Label und aktiver Trefferflaeche.
 * Gemessen wird nur, was der Browser selbst als Treffer liefert: Um jedes kleine Ziel
 * liegt ein Suchfenster (Rechteck plus 32 px Rand), ein 2-px-Raster fragt
 * document.elementFromPoint ab, ein Punkt zaehlt, wenn er das Ziel, ein Nachfahre oder
 * das gekoppelte Label/Control trifft. Es wird nichts aus CSS nachgerechnet (Pseudoflaechen,
 * transform, overflow, clip-path ... erledigt der Browser). Fixe/sticky Overlays, die das
 * Ziel nicht enthalten, sind waehrend der Messung per pointer-events:none (Marker-Attribut plus
 * temporaeres Stylesheet) durchlaessig; danach ist nichts mehr veraendert. Unsichtbares und geschlossene details werden uebersprungen.
 */
export function collectSmallTouchTargets() {
  const MIN = 40, MARGIN = 32, MAX_POINTS = 14000;
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const scrollBefore = typeof window !== 'undefined' && window.scrollTo ? [window.scrollX, window.scrollY] : null;
  const changed = [];

  const visible = element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!(rect.width > 0 && rect.height > 0) || style.display === 'none' || style.visibility === 'hidden' || !(Number(style.opacity) > 0)) return false;
    if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ checkVisibilityCSS: true })) return false;
    // Inhalt eines geschlossenen details ist nicht bedienbar; nur dessen eigenes summary ist es.
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS' && !parent.open && !(element.tagName === 'SUMMARY' && element.parentElement === parent)) return false;
    }
    return true;
  };

  // Overlays (fixed/sticky), die kein Ziel enthalten, fuer die Messung durchlaessig machen: ein Marker-Attribut
  // plus ein temporaeres Stylesheet; das style-Attribut der Seite bleibt unberuehrt.
  const MARKER = 'data-tp-durchlaessig';
  let temporaryStyle = null;
  const releaseOverlays = elements => {
    for (const node of [...document.querySelectorAll('*')]) {
      const position = getComputedStyle(node).position;
      if ((position !== 'fixed' && position !== 'sticky') || elements.some(element => node.contains(element))) continue;
      if (!temporaryStyle) {
        temporaryStyle = document.createElement('style');
        temporaryStyle.textContent = `[${MARKER}], [${MARKER}] * { pointer-events: none !important; }`;
        document.head.appendChild(temporaryStyle);
      }
      node.setAttribute(MARKER, '');
      changed.push(node);
    }
  };

  // Treffbare Flaeche eines Ziels: { adequate, width, height } oder null, wenn kein Punkt treffbar ist.
  const size = (candidate, control) => {
    // Nur das Fenster scrollen (nicht scrollIntoView): Das wuerde auch overflow:hidden-Container verschieben.
    const before = candidate.getBoundingClientRect();
    if (typeof window !== 'undefined' && window.scrollBy) window.scrollBy({ top: before.top + before.height / 2 - viewportHeight / 2, behavior: 'instant' });
    const rect = candidate.getBoundingClientRect();
    const hits = (x, y) => {
      if (x < 0 || y < 0 || x >= viewportWidth || y >= viewportHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === candidate || candidate.contains(hit) || hit === control));
    };
    // Schnellweg nur mit Flaechenbeleg: 40x40-Fenster in der Mitte, groebes 8-px-Raster, ALLE Punkte treffbar.
    // Fehlt einer (Ecken, X-Form, runde Kanten), gilt das volle Raster; bestanden wird nie ueber einzelne Punkte.
    if (rect.width >= MIN && rect.height >= MIN) {
      const left = rect.left + rect.width / 2 - MIN / 2, top = rect.top + rect.height / 2 - MIN / 2;
      let all = true;
      for (let row = 0; all && row < MIN / 8; row += 1) for (let column = 0; all && column < MIN / 8; column += 1) all = hits(left + (column + 0.5) * 8, top + (row + 0.5) * 8);
      if (all) return { adequate: true, width: rect.width, height: rect.height };
    }
    const box = {
      left: Math.max(rect.left - MARGIN, 0), top: Math.max(rect.top - MARGIN, 0),
      right: Math.min(rect.right + MARGIN, viewportWidth), bottom: Math.min(rect.bottom + MARGIN, viewportHeight),
    };
    if (!(box.right > box.left && box.bottom > box.top)) return null;
    let step = 2;
    while ((box.right - box.left) / step * ((box.bottom - box.top) / step) > MAX_POINTS) step += 1;
    const columns = Math.floor((box.right - box.left) / step), rows = Math.floor((box.bottom - box.top) / step);
    if (!columns || !rows) return null;
    const need = Math.ceil(MIN / step);
    const mask = [];
    const first = { column: columns, row: rows }, last = { column: -1, row: -1 };
    let any = false;
    for (let row = 0; row < rows; row += 1) {
      const line = new Array(columns).fill(0);
      for (let column = 0; column < columns; column += 1) {
        if (hits(box.left + (column + 0.5) * step, box.top + (row + 0.5) * step)) {
          line[column] = 1; any = true;
          first.column = Math.min(first.column, column); last.column = Math.max(last.column, column);
          first.row = Math.min(first.row, row); last.row = Math.max(last.row, row);
        }
      }
      mask.push(line);
    }
    if (!any) return null;
    // Groesstes zusammenhaengendes Rechteck (Histogramm je Zeile) = gemeldete Groesse.
    const heights = new Array(columns).fill(0);
    let bestArea = 0, bestWidth = 0, bestHeight = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) heights[column] = mask[row][column] ? heights[column] + 1 : 0;
      const stack = [];
      for (let column = 0; column <= columns; column += 1) {
        const height = column === columns ? 0 : heights[column];
        let start = column;
        while (stack.length && stack[stack.length - 1].height >= height) {
          const top = stack.pop();
          const area = top.height * (column - top.start);
          if (area > bestArea) { bestArea = area; bestWidth = column - top.start; bestHeight = top.height; }
          start = top.start;
        }
        stack.push({ start, height });
      }
    }
    // Bestehen: jede Achse mindestens MIN - 1 px und ein MIN x MIN-Fenster zu 85 % treffbar (runde Ecken,
    // Teilpixel ja; fehlende Achse oder Kreuzflaeche aus schmalen Streifen nie). Summentabelle statt Einzelzaehlen.
    const spanOk = (last.column - first.column + 1) * step >= MIN - 1 && (last.row - first.row + 1) * step >= MIN - 1;
    const sums = Array.from({ length: rows + 1 }, () => new Array(columns + 1).fill(0));
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
      sums[row + 1][column + 1] = mask[row][column] + sums[row][column + 1] + sums[row + 1][column] - sums[row][column];
    }
    let adequate = false;
    for (let row = 0; spanOk && row + need <= rows && !adequate; row += 1) for (let column = 0; column + need <= columns; column += 1) {
      const filled = sums[row + need][column + need] - sums[row][column + need] - sums[row + need][column] + sums[row][column];
      if (filled >= 0.85 * need * need) { adequate = true; break; }
    }
    return { adequate, width: bestWidth * step, height: bestHeight * step };
  };

  try {
    const elements = [...document.querySelectorAll('main button, main input, main select, main textarea, main a.button, main a[role="button"], main a[class*="button"], main summary')]
      .filter(visible);
    const measure = element => {
      const candidates = [element];
      if (element.matches('input[type="checkbox"], input[type="radio"]')) candidates.push(...(element.labels || []));
      const areas = candidates.filter(visible).map(candidate => size(candidate, candidate === element ? null : element)).filter(Boolean);
      if (!areas.length) return null;
      const adequate = areas.some(rect => rect.adequate);
      const largest = areas.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      const name = [element.getAttribute('aria-label'), element.getAttribute('title'), ...Array.from(element.labels || [], label => label.textContent), element.innerText, element.textContent]
        .map(value => String(value || '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
      return { adequate, name: name.slice(0, 80), tag: element.tagName, width: Math.round(largest.width), height: Math.round(largest.height) };
    };
    // Erst ohne Eingriff messen; ein Overlay kann Treffer nur wegnehmen, "ausreichend" bleibt also gueltig.
    // Nur fuer auffaellige oder nicht messbare Ziele werden Overlays durchlaessig gemacht (einmal, Scan der Seite) und neu gemessen.
    const results = elements.map(measure);
    const suspicious = result => !result || !result.adequate;
    if (results.some(suspicious)) {
      releaseOverlays(elements);
      results.forEach((result, index) => { if (suspicious(result)) results[index] = measure(elements[index]); });
    }
    return results
      .filter(target => target && !target.adequate)
      .slice(0, 12)
      .map(({ adequate, ...target }) => target);
  } finally {
    for (const node of changed) node.removeAttribute(MARKER);
    if (temporaryStyle) temporaryStyle.remove();
    if (scrollBefore) window.scrollTo({ left: scrollBefore[0], top: scrollBefore[1], behavior: 'instant' });
  }
}

/** Dieselbe Modul-URL wird vom Browser einmal ausgefuehrt; klassische Tags je Einbindung. */
export function duplicateExecutableScripts(scripts, baseUrl) {
  const origin = new URL(baseUrl).origin;
  const byUrl = new Map();
  for (const script of scripts) {
    if (!script.src) continue;
    const url = new URL(script.src, baseUrl);
    if (url.origin !== origin) continue;
    const type = String(script.type || '').trim().toLowerCase();
    if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue;
    const entries = byUrl.get(url.href) || { classic: 0, module: false };
    if (type === 'module') entries.module = true;
    else entries.classic += 1;
    byUrl.set(url.href, entries);
  }
  return [...byUrl].filter(([, entry]) => entry.classic + Number(entry.module) > 1).map(([url]) => url);
}
