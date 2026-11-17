// Controle dentro do navegador do overlay (Plano 11). Roda em toda página aberta na janela
// "navegador", que não tem acesso ao launcher: para trocar de aba ou voltar ao overlay ela navega
// para um endereço que o launcher intercepta (`EXIT`), e a navegação não acontece.
(() => {
  if (window.top !== window || window.__prismaPad) return;
  window.__prismaPad = true;
  const EXIT = "https://pad.prisma-overlay.invalid/";
  const SEL =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';
  const FIRST = 380;
  const EVERY = 110;
  const held = new Map();
  let cur = null;

  const style = document.createElement("style");
  style.textContent =
    ".__prisma-pad{outline:3px solid #7ab8ff!important;outline-offset:2px!important;border-radius:4px;box-shadow:0 0 0 6px rgba(122,184,255,.25)!important}";
  (document.head || document.documentElement).appendChild(style);

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && !el.disabled;
  }

  function mark(el) {
    if (cur) cur.classList.remove("__prisma-pad");
    cur = el;
    if (!el) return;
    el.classList.add("__prisma-pad");
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // O mais perto na direção, pesando o desvio lateral; nada na tela → rola a página.
  function move(dx, dy) {
    const all = [...document.querySelectorAll(SEL)].filter(visible);
    if (!cur || !cur.isConnected || !visible(cur)) {
      const first = all.find((el) => el.getBoundingClientRect().top >= 0);
      if (first) return mark(first);
      return scrollBy({ top: dy * innerHeight * 0.6, left: dx * innerWidth * 0.6, behavior: "smooth" });
    }
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = null;
    let score = Infinity;
    for (const el of all) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width / 2;
      const by = b.top + b.height / 2;
      const main = dx ? (bx - ax) * dx : (by - ay) * dy;
      if (main <= 4) continue;
      const side = dx ? Math.abs(by - ay) : Math.abs(bx - ax);
      const s = main + side * 2.5;
      if (s < score) [best, score] = [el, s];
    }
    if (best) return mark(best);
    scrollBy({ top: dy * innerHeight * 0.6, left: dx * innerWidth * 0.6, behavior: "smooth" });
  }

  function act(name) {
    if (name === "up") move(0, -1);
    else if (name === "down") move(0, 1);
    else if (name === "left") move(-1, 0);
    else if (name === "right") move(1, 0);
    else if (name === "confirm") cur && cur.isConnected ? cur.click() : move(0, 1);
    else if (name === "back") history.length > 1 ? history.back() : (location.href = EXIT + "back");
    else location.href = EXIT + name;
  }

  // Mapa padrão do Gamepad API: 0 A, 1 B, 4 LB, 5 RB, 8 View, 12-15 direcional.
  // shortcut: no Nintendo A e B ficam trocados aqui; ler o fabricante como a tela cheia se incomodar.
  const BTN = { 0: "confirm", 1: "back", 4: "prev", 5: "next", 8: "overlay", 12: "up", 13: "down", 14: "left", 15: "right" };
  const REPEAT = new Set(["up", "down", "left", "right"]);
  let primed = false;

  function frame(now) {
    requestAnimationFrame(frame);
    if (!document.hasFocus()) {
      primed = false;
      return;
    }
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const down = new Set();
    for (const p of pads) {
      for (const [i, name] of Object.entries(BTN)) if (p.buttons[i] && p.buttons[i].pressed) down.add(name);
      const [lx = 0, ly = 0, , ry = 0] = p.axes;
      if (ly < -0.5) down.add("up");
      if (ly > 0.5) down.add("down");
      if (lx < -0.5) down.add("left");
      if (lx > 0.5) down.add("right");
      if (Math.abs(ry) > 0.2) scrollBy({ top: ry * 28 });
    }
    for (const name of [...held.keys()]) if (!down.has(name)) held.delete(name);
    for (const name of down) {
      const next = held.get(name);
      if (next === undefined) {
        held.set(name, now + FIRST);
        // O aperto que trouxe o foco para cá não vira ação.
        if (primed) act(name);
      } else if (REPEAT.has(name) && now >= next) {
        held.set(name, now + EVERY);
        act(name);
      }
    }
    primed = true;
  }
  requestAnimationFrame(frame);
})();
