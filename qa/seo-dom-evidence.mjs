/**
 * Sichtbare Touch-Ziele inklusive zugeordnetem Label und aktiver Trefferflaeche.
 * Die Trefferflaeche ist das Elementrechteck, vereinigt mit dem Rechteck eines
 * ::before/::after (position:absolute, Element nicht static, Pointer-Events an),
 * soweit ein Hit-Test es belegt. Vor der Messung wird jedes Ziel in die
 * Fenstermitte gescrollt; unsichtbare Ziele (display none, geschlossene
 * details, Groesse 0) werden uebersprungen statt mit 0 px gemeldet.
 */
export function collectSmallTouchTargets() {
  const MIN = 40;
  const px = value => Number.parseFloat(value);
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const scrollBefore = typeof window !== 'undefined' && window.scrollTo ? [window.scrollX, window.scrollY] : null;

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

  // Lage eines Pseudoelements auf einer Achse relativ zur Padding-Box des Elements: [Anfang, Ende] oder null.
  const axis = (start, end, size, padding) => {
    const s = px(start), e = px(end), z = px(size);
    if (Number.isFinite(s) && Number.isFinite(e)) return [s, padding - e];
    if (Number.isFinite(s) && Number.isFinite(z)) return [s, s + z];
    if (Number.isFinite(e) && Number.isFinite(z)) return [padding - e - z, padding - e];
    return null;
  };

  const fixedOverlay = hit => {
    for (let node = hit; node; node = node.parentElement) if (getComputedStyle(node).position === 'fixed') return true;
    return false;
  };

  // Zusammenhaengende, per Hit-Test belegte Flaeche: Raster ueber Elementrechteck plus gueltige Pseudoflaechen.
  // Rueckgabe: { width, height } der groessten zusammenhaengenden Rechtecks-Flaeche, adequate = ein MIN x MIN-Quadrat ist treffbar.
  // null = gar kein Punkt treffbar (nicht sichtbar/verdeckt): nicht messbar, nicht melden.
  const size = (candidate, control) => {
    // Nur das Fenster scrollen (nicht scrollIntoView): Das wuerde auch overflow:hidden-Container verschieben.
    const before = candidate.getBoundingClientRect();
    if (typeof window !== 'undefined' && window.scrollBy) window.scrollBy({ top: before.top + before.height / 2 - viewportHeight / 2, behavior: 'instant' });
    const rect = candidate.getBoundingClientRect();
    // Sichtbare Zielflaeche nach Eltern-Overflow; nur dort darf ein fixes Overlay als Treffer des Ziels gelten.
    let visibleArea = null;
    const hits = (x, y) => {
      if (x < 0 || y < 0 || x >= viewportWidth || y >= viewportHeight) return false;
      const hit = document.elementFromPoint(x, y);
      if (!hit) return false;
      if (hit === candidate || candidate.contains(hit) || hit === control) return true;
      return Boolean(visibleArea && x >= visibleArea.left && x < visibleArea.right && y >= visibleArea.top && y < visibleArea.bottom && fixedOverlay(hit));
    };
    const clipAncestors = area => {
      const result = { ...area };
      for (let parent = candidate.parentElement; parent && parent.getBoundingClientRect; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const parentRect = parent.getBoundingClientRect();
        if (style.overflowX && style.overflowX !== 'visible') { result.left = Math.max(result.left, parentRect.left); result.right = Math.min(result.right, parentRect.right); }
        if (style.overflowY && style.overflowY !== 'visible') { result.top = Math.max(result.top, parentRect.top); result.bottom = Math.min(result.bottom, parentRect.bottom); }
      }
      return result;
    };
    visibleArea = clipAncestors({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    // Schnellweg: grosses Rechteck, Mitte und vier Ecken treffbar.
    if (rect.width >= MIN && rect.height >= MIN
      && [[0.5, 0.5], [0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]].every(([fx, fy]) => hits(rect.left + rect.width * fx, rect.top + rect.height * fy))) {
      return { adequate: true, width: rect.width, height: rect.height };
    }
    const box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    const own = getComputedStyle(candidate);
    if (own.position !== 'static') {
      const borderLeft = px(own.borderLeftWidth) || 0, borderTop = px(own.borderTopWidth) || 0;
      const paddingWidth = rect.width - borderLeft - (px(own.borderRightWidth) || 0);
      const paddingHeight = rect.height - borderTop - (px(own.borderBottomWidth) || 0);
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(candidate, pseudo);
        if (!style.content || ['none', 'normal'].includes(style.content) || style.position !== 'absolute' || style.pointerEvents === 'none') continue;
        const horizontal = axis(style.left, style.right, style.width, paddingWidth);
        const vertical = axis(style.top, style.bottom, style.height, paddingHeight);
        if (!horizontal || !vertical) continue;
        box.left = Math.min(box.left, rect.left + borderLeft + horizontal[0]);
        box.right = Math.max(box.right, rect.left + borderLeft + horizontal[1]);
        box.top = Math.min(box.top, rect.top + borderTop + vertical[0]);
        box.bottom = Math.max(box.bottom, rect.top + borderTop + vertical[1]);
      }
    }
    visibleArea = clipAncestors(box);
    box.left = Math.max(box.left, 0); box.top = Math.max(box.top, 0);
    box.right = Math.min(box.right, viewportWidth); box.bottom = Math.min(box.bottom, viewportHeight);
    if (!(box.right > box.left && box.bottom > box.top)) return null;
    let step = 2;
    while ((box.right - box.left) / step * ((box.bottom - box.top) / step) > 8000) step += 1;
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
    // Groesstes zusammenhaengendes Rechteck (Histogramm je Zeile), nur fuer die gemeldete Groesse.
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
    // Ausreichend: ein MIN x MIN-Fenster, dessen Punkte zu mindestens 85 % treffbar sind (runde Knoepfe
    // bestehen, eine Kreuzflaeche aus schmalen Streifen nicht). Summentabelle statt Einzelzaehlen.
    const sums = Array.from({ length: rows + 1 }, () => new Array(columns + 1).fill(0));
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
      sums[row + 1][column + 1] = mask[row][column] + sums[row][column + 1] + sums[row + 1][column] - sums[row][column];
    }
    // Jede Achse braucht MIN (abzueglich 1 px Messunschaerfe) Ausdehnung: Die Toleranz faengt nur runde Ecken und Teilpixel ab, nie eine fehlende Achse.
    const spanOk = (last.column - first.column + 1) * step >= MIN - 1 && (last.row - first.row + 1) * step >= MIN - 1;
    let adequate = false;
    for (let row = 0; spanOk && row + need <= rows && !adequate; row += 1) for (let column = 0; column + need <= columns; column += 1) {
      const filled = sums[row + need][column + need] - sums[row][column + need] - sums[row + need][column] + sums[row][column];
      if (filled >= 0.85 * need * need) { adequate = true; break; }
    }
    return { adequate, width: bestWidth * step, height: bestHeight * step };
  };

  const targets = [...document.querySelectorAll('main button, main input, main select, main textarea, main a.button, main a[role="button"], main a[class*="button"], main summary')]
    .filter(visible)
    .map(element => {
      const candidates = [element];
      if (element.matches('input[type="checkbox"], input[type="radio"]')) candidates.push(...(element.labels || []));
      const areas = candidates.filter(visible).map(candidate => size(candidate, element)).filter(Boolean);
      if (!areas.length) return null;
      const adequate = areas.some(rect => rect.adequate);
      const largest = areas.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      const name = [element.getAttribute('aria-label'), element.getAttribute('title'), ...Array.from(element.labels || [], label => label.textContent), element.innerText, element.textContent]
        .map(value => String(value || '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
      return { adequate, name: name.slice(0, 80), tag: element.tagName, width: Math.round(largest.width), height: Math.round(largest.height) };
    })
    .filter(target => target && !target.adequate)
    .slice(0, 12)
    .map(({ adequate, ...target }) => target);
  if (scrollBefore) window.scrollTo(scrollBefore[0], scrollBefore[1]);
  return targets;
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
