import { useLayoutEffect, useMemo, useRef } from "react";
import nome from "../../docs/logo/nome.svg?raw";
import "./logoMotion.css";

/** "open": abertura com o nome; "enter"/"exit": entrar e sair da tela cheia, só a Gema. */
export type LogoMotionKind = "open" | "enter" | "exit";

/** Duração da abertura inteira, em ms (o fim da linha do tempo de "open" abaixo). */
export const OPEN_MS = 2770;
const OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const IN = "cubic-bezier(0.64, 0, 0.78, 0)";
const VEIL_OFF = { backdropFilter: "blur(0px)", backgroundColor: "rgba(5, 9, 13, 0)" };
const VEIL_ON = { backdropFilter: "blur(14px)", backgroundColor: "rgba(5, 9, 13, 0.55)" };

// Cores e movimento: os do protótipo docs/logo/animacoes.html (opções 4 e B). A conta é a de docs/logo/gerar.py.
const HUES = [20, 55, 85, 145, 235, 300]; // vermelho, laranja, amarelo, verde, azul, roxo
const FACE = [0, 2, 2, 1, 1, 0]; // fatia -> face do cubo: 0 topo, 1 esquerda, 2 direita
const FACET = [0.025, 0.025, -0.025, 0.025, -0.025, -0.025];
const AJUSTE: Record<number, number[]> = { 20: [-0.07, 0.06], 300: [-0.03, 0.04] };

function oklch(L: number, C: number, h: number): string {
  for (;;) {
    const a = C * Math.cos((h * Math.PI) / 180);
    const b = C * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (rgb.every((v) => v >= -0.001 && v <= 1.001)) {
      const enc = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
      return "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, enc(v))) * 255).toString(16).padStart(2, "0")).join("");
    }
    C -= 0.005;
  }
}

/** light-dark() segue o color-scheme do tema, inclusive se ele só for aplicado com a animação já tocando. */
const themed = (light: string, dark: string) => `light-dark(${light}, ${dark})`;
/** Gema colorida: cada fatia com a sua cor. */
export const RAINBOW = HUES.map((h, i) => {
  const f = FACE[i];
  return themed(oklch([0.88, 0.79, 0.7][f], [0.08, 0.11, 0.14][f], h), oklch([0.92, 0.84, 0.76][f], [0.07, 0.1, 0.13][f], h));
});
/** Gema de uma cor: MONO[k] são as seis fatias no matiz k. */
export const MONO = HUES.map((h) => {
  const [dl, dc] = AJUSTE[h] ?? [0, 0];
  return FACE.map((f, i) => {
    const l = FACET[i] + dl;
    return themed(
      oklch([0.86, 0.76, 0.66][f] + l, [0.11, 0.14, 0.16][f] + dc, h),
      oklch([0.92, 0.82, 0.72][f] + l, [0.1, 0.13, 0.15][f] + dc, h),
    );
  });
});

const HEX = [[32, 6], [54.5, 19], [54.5, 45], [32, 58], [9.5, 45], [9.5, 19]];
const SLICES = HEX.map((p, i) => `M32,32 L${p} L${HEX[(i + 1) % 6]} Z`);
// Hexágono de fundo um pouco menor que as fatias (0,94), para não fazer halo na borda.
const BACK = `M${HEX.map(([x, y]) => [32 + (x - 32) * 0.94, 32 + (y - 32) * 0.94].join(",")).join(" L")} Z`;
// O wordmark segue o texto do tema: PRISMA em --text (herdado) e LAUNCHER em --text-2. Sem o <title>, que viraria
// dica do mouse em cima da abertura.
const WORDMARK = nome
  .replace(/<title>.*?<\/title>/, "")
  .replace('stroke="#e6eaf0"', 'stroke="currentColor"')
  .replace('stroke="#aeb8c5"', 'class="lm-sub"');

/** Cor da última entrada na tela cheia: a saída parte dela. */
let lastEnter: number | undefined;

export const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface Props {
  kind: LogoMotionKind;
  /** Hora de trocar a tela por baixo (entrar/sair da tela cheia; na abertura, montar o app). */
  onSwap?: () => void;
  onDone: () => void;
}

/** Sobreposição com a Gema por cima do app: a abertura e as trocas de tela cheia. */
export function LogoMotion({ kind, onSwap, onDone }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const cb = useRef({ onSwap, onDone });
  cb.current = { onSwap, onDone };
  /** A cor que domina (ou a de partida), sorteada a cada vez. */
  const k = useMemo(() => (kind === "exit" ? lastEnter : undefined) ?? Math.floor(Math.random() * 6), [kind]);
  const mono = MONO[k];
  const start = kind === "enter" ? RAINBOW : mono;

  // Antes da pintura: um quadro sem as animações mostraria a Gema inteira piscando.
  useLayoutEffect(() => {
    const el = root.current!;
    const swap = () => cb.current.onSwap?.();
    const done = () => cb.current.onDone();
    if (kind === "enter") lastEnter = k;
    // Sem Web Animations (testes no jsdom): troca e termina na hora.
    if (typeof el.animate !== "function") {
      swap();
      done();
      return;
    }
    const anims: Animation[] = [];
    const timers: number[] = [];
    // fill "both" só nas entradas escalonadas: antes do atraso já mostram o estado inicial. As outras usam
    // "forwards" para não cobrir, antes de começar, uma animação anterior da mesma propriedade.
    const A = (t: Element, kf: Keyframe[], dur: number, delay = 0, easing = "linear", fill: FillMode = "forwards") =>
      anims.push(t.animate(kf, { duration: dur, delay, easing, fill }));
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

    const svg = el.querySelector(".lm-gem")!;
    const back = el.querySelector(".lm-back")!;
    const slices = [...el.querySelectorAll(".lm-slice")];
    const pulse = (scale: number) => [{ transform: "scale(1)" }, { transform: `scale(${scale})`, offset: 0.4 }, { transform: "scale(1)" }];
    /** Vizinhas a 1, 2 e 3 fatias de k (a oposta é uma só). */
    const ring = [1, 2, 3].map((d) => [...new Set([(k + d) % 6, (k - d + 6) % 6])]);

    // Uma cor toma a Gema: a fatia dela pulsa e a cor corre pelos dois lados do anel até a fatia oposta.
    const dominate = (t: number, step: number, dur: number) => {
      const paint = (i: number, delay: number) => A(slices[i], [{ fill: RAINBOW[i] }, { fill: mono[i] }], dur, delay, OUT);
      A(slices[k], pulse(1.07), dur + step, t, OUT);
      paint(k, t);
      ring.forEach((pair, d) => pair.forEach((i) => paint(i, t + (d + 1) * step)));
      A(back, [{ fill: RAINBOW[4] }, { fill: mono[4] }], dur, t + 2 * step, OUT);
      return t + 3 * step + dur;
    };
    // O contrário: a Gema de uma cor, e as cores de cada fatia voltam a partir da fatia daquela cor.
    const liberate = (t: number, step: number, dur: number) => {
      const paint = (i: number, delay: number) => A(slices[i], [{ fill: mono[i] }, { fill: RAINBOW[i] }], dur, delay, OUT);
      paint(k, t);
      ring.forEach((pair, d) =>
        pair.forEach((i) => {
          paint(i, t + (d + 1) * step);
          A(slices[i], pulse(1.05), dur, t + (d + 1) * step, OUT);
        }),
      );
      A(back, [{ fill: mono[4] }, { fill: RAINBOW[4] }], dur, t + 2 * step, OUT);
      return t + 3 * step + dur;
    };
    // Leque: as fatias abrem do centro uma a uma, como ponteiro de relógio.
    const fanIn = (t: number, dur: number, stagger: number) => {
      slices.forEach((s, i) =>
        A(s, [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], dur, t + i * stagger, OUT, "both"),
      );
      A(back, [{ opacity: 0 }, { opacity: 1 }], 1, t + 5 * stagger + dur, "linear", "both");
      return t + 5 * stagger + dur;
    };
    const popIn = (t: number, dur: number) =>
      A(svg, [{ transform: "scale(0.7)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], dur, t, OUT, "both");
    const veilOn = (dur: number) => A(el, [VEIL_OFF, VEIL_ON], dur, 0, "ease-out");
    const fadeOut = (t: number, dur: number, easing: string) => A(el, [{ opacity: 1 }, { opacity: 0 }], dur, t, easing);

    if (kind === "open") {
      let t = fanIn(100, 260, 80);
      t = liberate(t + 150, 110, 280) + 50;
      A(el.querySelector(".lm-wm")!, [
        { opacity: 0, transform: "translateY(8px)", filter: "blur(6px)", clipPath: "inset(0 100% 0 0)" },
        { opacity: 1, transform: "none", filter: "blur(0px)", clipPath: "inset(0 0 0 0)" },
      ], 300, t, OUT);
      // O app monta por baixo só com o desenho pronto: montado junto, travava o começo da animação.
      at(t + 300, swap);
      t += 900;
      A(el.querySelector(".lm-stack")!, [{ transform: "scale(1)" }, { transform: "scale(0.92)" }], 300, t, IN);
      fadeOut(t, 300, IN);
      at(t + 300, done);
    } else if (kind === "enter") {
      veilOn(220);
      popIn(80, 260);
      // A tela troca quando a Gema começa a crescer.
      const t = dominate(300, 90, 220);
      A(svg, [{ transform: "scale(1)" }, { transform: "scale(1.6)" }], 420, t, IN);
      fadeOut(t, 420, IN);
      at(t, swap);
      at(t + 420, done);
    } else {
      veilOn(200);
      popIn(0, 220);
      const t = liberate(260, 90, 220);
      A(svg, [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0.6)", opacity: 0 }], 260, t, IN);
      fadeOut(t, 360, OUT);
      at(t, swap);
      at(t + 360, done);
    }
    return () => {
      anims.forEach((a) => a.cancel());
      timers.forEach(clearTimeout);
    };
  }, [kind, k, mono]);

  return (
    <div ref={root} className="lm" data-kind={kind} aria-hidden="true">
      <div className="lm-stack">
        {/* key: nós novos a cada troca, senão a transição de cor global (tokens.css) cobriria as animações. */}
        <svg key={kind} className="lm-gem" viewBox="0 0 64 64">
          <path className="lm-back" d={BACK} style={{ fill: start[4] }} />
          {SLICES.map((d, i) => (
            <path key={i} className="lm-slice" d={d} style={{ fill: start[i] }} />
          ))}
        </svg>
        {kind === "open" && <div className="lm-wm" dangerouslySetInnerHTML={{ __html: WORDMARK }} />}
      </div>
    </div>
  );
}
