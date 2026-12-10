/**
 * Sichtbare Touch-Ziele inklusive zugeordnetem Label und aktiver Trefferflaeche.
 * Gemessen wird nur, was der Browser selbst als Treffer liefert: Um jedes Ziel
 * liegt ein Suchfenster (Rechteck plus Rand, 32 px bzw. 16 px bei Zielen ab 40 x 40), ein 2-px-Raster fragt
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

  const visible = element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (!(rect.width > 0 && rect.height > 0) || style.display === 'none' || style.visibility === 'hidden' || !(Number(style.opacity) > 0)) return false;
    if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ checkVisibilityCSS: true })) return false;
    // Ausserhalb des Dokuments nach links/rechts (z. B. Skip-Link bei left:-99999px, Karussell-Folie): nicht erreichbar.
    if (rect.right <= 0 || rect.left >= viewportWidth) return false;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      // Inhalt eines geschlossenen details ist nicht bedienbar; nur dessen eigenes summary ist es.
      if (parent.tagName === 'DETAILS' && !parent.open && !(element.tagName === 'SUMMARY' && element.parentElement === parent)) return false;
      // Von einem Eltern-Ueberlauf hidden/clip vollstaendig abgeschnitten: nicht sichtbar und nicht erreichbar (scroll/auto
      // dagegen ist per Wischen erreichbar und wird gemessen). Reine Sichtbarkeitsregel, die Groessenentscheidung bleibt beim Raster.
      if (parent.getBoundingClientRect) {
        const style = getComputedStyle(parent);
        const clips = value => value === 'hidden' || value === 'clip';
        const box = parent.getBoundingClientRect();
        if ((clips(style.overflowX) && (rect.right <= box.left || rect.left >= box.right)) || (clips(style.overflowY) && (rect.bottom <= box.top || rect.top >= box.bottom))) return false;
      }
    }
    return true;
  };

  // Overlays (fixed/sticky): Liste einmal je Seite. Je gemessenem Ziel werden alle Overlays durchlaessig, die das Ziel
  // (oder sein Label) weder enthalten noch darin liegen; Marker-Attribut plus ein temporaeres Stylesheet, das
  // style-Attribut der Seite bleibt unberuehrt. Nach jeder Messung wird der Marker wieder entfernt.
  const MARKER = 'data-tp-durchlaessig';
  let temporaryStyle = null;
  let overlays = null;
  const withOverlaysReleased = (candidates, work) => {
    if (!overlays) {
      overlays = [...document.querySelectorAll('*')].filter(node => ['fixed', 'sticky'].includes(getComputedStyle(node).position));
      if (overlays.length) {
        temporaryStyle = document.createElement('style');
        temporaryStyle.textContent = `[${MARKER}], [${MARKER}] * { pointer-events: none !important; }`;
        document.head.appendChild(temporaryStyle);
      }
    }
    const marked = overlays.filter(node => !candidates.some(candidate => node.contains(candidate) || candidate.contains(node)));
    try {
      for (const node of marked) node.setAttribute(MARKER, '');
      return work();
    } finally {
      for (const node of marked) node.removeAttribute(MARKER);
    }
  };

  // Treffbare Flaeche eines Ziels: { adequate, width, height } oder null, wenn kein Punkt treffbar ist.
  const measureArea = (candidate, control) => {
    const rect = candidate.getBoundingClientRect();
    const hits = (x, y) => {
      if (x < 0 || y < 0 || x >= viewportWidth || y >= viewportHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (hit === candidate || candidate.contains(hit) || hit === control));
    };
    // Suchfenster: kleine Ziele brauchen Platz fuer Verlaengerungen (32 px), Ziele ab 40 x 40 nur einen schmalen Rand.
    const margin = rect.width >= MIN && rect.height >= MIN ? 16 : MARGIN;
    const box = {
      left: Math.max(rect.left - margin, 0), top: Math.max(rect.top - margin, 0),
      right: Math.min(rect.right + margin, viewportWidth), bottom: Math.min(rect.bottom + margin, viewportHeight),
    };
    // null (hier und unten) heisst "kein treffbarer Punkt"; measure() meldet das Ziel dann als 0 x 0, es faellt nie still weg.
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

  // Reihenfolge: (1) Ausgangszustand der Ueberlauf-Vorfahren merken, (2) Ziel per scrollIntoView sichtbar machen
  // (macht auch content-visibility:auto-Inhalte trefferfaehig), (3) MESSEN, solange es sichtbar ist,
  // (4) erst danach die Container zuruecksetzen (instant, auch im Fehlerfall). Das Fenster setzt der aeussere finally zurueck.
  const size = (candidate, control) => {
    const scrolled = [];
    for (let parent = candidate.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
      if (parent.scrollTop || parent.scrollLeft || parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) scrolled.push([parent, parent.scrollLeft, parent.scrollTop]);
    }
    try {
      if (candidate.scrollIntoView) candidate.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      return measureArea(candidate, control);
    } finally {
      for (const [parent, left, top] of scrolled) parent.scrollTo ? parent.scrollTo({ left, top, behavior: 'instant' }) : (parent.scrollLeft = left, parent.scrollTop = top);
    }
  };

  try {
    const elements = [...document.querySelectorAll('main button, main input, main select, main textarea, main a.button, main a[role="button"], main a[class*="button"], main summary')]
      .filter(visible);
    const measure = (element, releaseOverlays) => {
      const candidates = [element];
      if (element.matches('input[type="checkbox"], input[type="radio"]')) candidates.push(...(element.labels || []));
      const visibleCandidates = candidates.filter(visible);
      const run = () => visibleCandidates.map(candidate => size(candidate, candidate === element ? null : element)).filter(Boolean);
      const areas = releaseOverlays ? withOverlaysReleased(candidates, run) : run();
      // Kein Punkt treffbar: nur ein vorlaeufiges Ergebnis, bis die Overlays frei sind (dann als "nicht treffbar" gemeldet).
      const adequate = areas.some(rect => rect.adequate);
      const largest = areas.sort((a, b) => b.width * b.height - a.width * a.height)[0] || { width: 0, height: 0 };
      const name = [element.getAttribute('aria-label'), element.getAttribute('title'), ...Array.from(element.labels || [], label => label.textContent), element.innerText, element.textContent]
        .map(value => String(value || '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
      return { adequate, name: name.slice(0, 80), tag: element.tagName, width: Math.round(largest.width), height: Math.round(largest.height) };
    };
    // Erst ohne Eingriff messen; ein Overlay kann Treffer nur wegnehmen, "ausreichend" bleibt also gueltig.
    // Nur auffaellige Ziele (auch voellig verdeckte, 0 x 0) werden mit freigeschalteten Overlays neu gemessen.
    const results = elements.map(element => measure(element, false));
    results.forEach((result, index) => { if (!result.adequate) results[index] = measure(elements[index], true); });
    return results
      .filter(target => !target.adequate)
      .slice(0, 12)
      .map(({ adequate, ...target }) => target);
  } finally {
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
