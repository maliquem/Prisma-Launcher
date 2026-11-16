// Saneador da descrição (spec §8): lista de permissões com DOMParser, sem dependência nova.

const KEEP = new Set(["p", "br", "b", "strong", "i", "em", "u", "h2", "h3", "ul", "ol", "li", "a", "img"]);
/** Saem com o conteúdo; o resto das tags desconhecidas sai e deixa o texto. */
const DROP = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "head", "title"]);

function clean(node: Node, doc: Document): Node[] {
  if (node.nodeType === Node.TEXT_NODE) return [doc.createTextNode(node.textContent ?? "")];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP.has(tag)) return [];
  const kids = () => Array.from(el.childNodes).flatMap((c) => clean(c, doc));
  if (!KEEP.has(tag)) return kids();
  if (tag === "img") {
    const src = el.getAttribute("src")?.trim() ?? "";
    if (!/^https:\/\//i.test(src)) return [];
    const img = doc.createElement("img");
    img.setAttribute("src", src);
    const alt = el.getAttribute("alt");
    if (alt) img.setAttribute("alt", alt);
    return [img];
  }
  if (tag === "a") {
    const href = el.getAttribute("href")?.trim() ?? "";
    // Link sem http(s) vira só o texto.
    if (!/^https?:\/\//i.test(href)) return kids();
    const a = doc.createElement("a");
    a.setAttribute("href", href);
    a.append(...kids());
    return [a];
  }
  const out = doc.createElement(tag);
  out.append(...kids());
  return [out];
}

/** Mantém só as tags da spec §8, sem atributos além de `a[href^=http]` e `img[src^=https]`. */
export function sanitizeHtml(html: string): string {
  const src = new DOMParser().parseFromString(html, "text/html");
  const doc = document.implementation.createHTMLDocument("");
  const box = doc.createElement("div");
  box.append(...Array.from(src.body.childNodes).flatMap((c) => clean(c, doc)));
  return box.innerHTML;
}

/** Texto que já é HTML (das lojas) passa pelo saneador; texto puro vira parágrafos. */
export function descriptionHtml(text: string): string {
  if (/<[a-z][\s\S]*>/i.test(text)) return sanitizeHtml(text);
  const box = document.createElement("div");
  for (const para of text.split(/\n{2,}/)) {
    const p = document.createElement("p");
    para.split("\n").forEach((line, i) => {
      if (i) p.append(document.createElement("br"));
      p.append(line);
    });
    box.append(p);
  }
  return box.innerHTML;
}
