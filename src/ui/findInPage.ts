/**
 * Procurar na página (Ctrl+Shift+F): o Ctrl+F é da busca da biblioteca, e o WebView2 não deixa
 * remapear a busca dele, então esta usa o CSS Custom Highlight API (`::highlight`).
 */

/** Um intervalo por ocorrência de `query` no texto visível de `root`, sem diferenciar maiúsculas. */
export function findRanges(root: Node, query: string, skip?: Element | null): Range[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const out: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest("script, style, [aria-hidden='true']") || skip?.contains(parent)) continue;
    // shortcut: acha só dentro de um nó de texto (não atravessa tags), e toLowerCase assume o mesmo
    // tamanho; trocar por um buscador de texto corrido se isso incomodar.
    const text = (n.textContent ?? "").toLowerCase();
    let at = text.indexOf(q);
    if (at < 0) continue;
    // Escondido (display: none, visibility) não conta; `checkVisibility` falta só em motor antigo.
    if (parent.checkVisibility && !parent.checkVisibility({ visibilityProperty: true })) continue;
    for (; at >= 0; at = text.indexOf(q, at + q.length)) {
      const r = document.createRange();
      r.setStart(n, at);
      r.setEnd(n, at + q.length);
      out.push(r);
    }
  }
  return out;
}

/** Pinta todas as ocorrências e destaca a atual; sem o recurso no motor, só não pinta. */
export function paintRanges(ranges: Range[], current: number): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return;
  CSS.highlights.set("find-all", new Highlight(...ranges));
  const cur = ranges[current];
  if (cur) CSS.highlights.set("find-current", new Highlight(cur));
  else CSS.highlights.delete("find-current");
}

export function clearRanges(): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  CSS.highlights.delete("find-all");
  CSS.highlights.delete("find-current");
}
