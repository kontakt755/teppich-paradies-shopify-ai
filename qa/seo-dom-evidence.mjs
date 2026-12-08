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

  // Wie weit die Flaeche ab einer Kante nach aussen tatsaechlich dieses Ziel trifft (Hit-Test, 1-px-Schritte).
  const reachedExtension = (limit, point, owner, control) => {
    let reached = 0;
    for (let step = 1; step <= Math.ceil(limit); step += 1) {
      const [x, y] = point(step - 0.5);
      if (x < 0 || y < 0 || x >= viewportWidth || y >= viewportHeight) break;
      const hit = document.elementFromPoint(x, y);
      // Ein fest stehendes Overlay (Cookie-Banner, Leiste) verdeckt nur zeitweise und verkleinert das Ziel nicht.
      if (!(hit && (hit === owner || owner.contains(hit) || hit === control || fixedOverlay(hit)))) break;
      reached = Math.min(step, limit);
    }
    return reached;
  };

  const size = (candidate, control) => {
    // Nur das Fenster scrollen (nicht scrollIntoView): Das wuerde auch overflow:hidden-Container verschieben und das Ziel dort verschieben.
    const before = candidate.getBoundingClientRect();
    if (typeof window !== 'undefined' && window.scrollBy) window.scrollBy({ top: before.top + before.height / 2 - viewportHeight / 2, behavior: 'instant' });
    const rect = candidate.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Auch nach dem Scrollen ausserhalb des Fensters (z. B. in einem Karussell): nicht antippbar, nicht messbar.
    if (cx < 0 || cy < 0 || cx >= viewportWidth || cy >= viewportHeight) return null;
    const plain = { width: rect.width, height: rect.height };
    const center = document.elementFromPoint(cx, cy);
    // Mitte von etwas anderem verdeckt: nur das eigene Rechteck zaehlt.
    if (!(center && (center === candidate || candidate.contains(center) || center === control))) return plain;
    // Real treffbarer Teil des Elements selbst: von der Mitte nach aussen, bis Ueberlauf (hidden/clip) oder Nachbarn es abschneiden.
    const inner = {
      up: reachedExtension(cy - rect.top, d => [cx, cy - d], candidate, control),
      down: reachedExtension(rect.bottom - cy, d => [cx, cy + d], candidate, control),
      left: reachedExtension(cx - rect.left, d => [cx - d, cy], candidate, control),
      right: reachedExtension(rect.right - cx, d => [cx + d, cy], candidate, control),
    };
    const clipped = { width: inner.left + inner.right, height: inner.up + inner.down };
    const own = getComputedStyle(candidate);
    if (own.position === 'static') return clipped;
    const borderLeft = px(own.borderLeftWidth) || 0, borderTop = px(own.borderTopWidth) || 0;
    const paddingWidth = rect.width - borderLeft - (px(own.borderRightWidth) || 0);
    const paddingHeight = rect.height - borderTop - (px(own.borderBottomWidth) || 0);
    const extension = { up: 0, down: 0, left: 0, right: 0 };
    for (const pseudo of ['::before', '::after']) {
      const style = getComputedStyle(candidate, pseudo);
      if (!style.content || ['none', 'normal'].includes(style.content) || style.position !== 'absolute' || style.pointerEvents === 'none') continue;
      const horizontal = axis(style.left, style.right, style.width, paddingWidth);
      const vertical = axis(style.top, style.bottom, style.height, paddingHeight);
      if (!horizontal || !vertical) continue;
      const left = rect.left + borderLeft + horizontal[0], right = rect.left + borderLeft + horizontal[1];
      const top = rect.top + borderTop + vertical[0], bottom = rect.top + borderTop + vertical[1];
      // Verlaengerung zaehlt nur, wenn das Element bis zur Kante selbst treffbar ist.
      extension.up = Math.max(extension.up, inner.up < cy - rect.top ? 0 : reachedExtension(rect.top - top, d => [cx, rect.top - d], candidate, control));
      extension.down = Math.max(extension.down, inner.down < rect.bottom - cy ? 0 : reachedExtension(bottom - rect.bottom, d => [cx, rect.bottom + d], candidate, control));
      extension.left = Math.max(extension.left, inner.left < cx - rect.left ? 0 : reachedExtension(rect.left - left, d => [rect.left - d, cy], candidate, control));
      extension.right = Math.max(extension.right, inner.right < rect.right - cx ? 0 : reachedExtension(right - rect.right, d => [rect.right + d, cy], candidate, control));
    }
    return { width: clipped.width + extension.left + extension.right, height: clipped.height + extension.up + extension.down };
  };

  const targets = [...document.querySelectorAll('main button, main input, main select, main textarea, main a.button, main a[role="button"], main a[class*="button"], main summary')]
    .filter(visible)
    .map(element => {
      const candidates = [element];
      if (element.matches('input[type="checkbox"], input[type="radio"]')) candidates.push(...(element.labels || []));
      const areas = candidates.filter(visible).map(candidate => size(candidate, element)).filter(Boolean);
      if (!areas.length) return null;
      const adequate = areas.some(rect => rect.width >= MIN && rect.height >= MIN);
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
