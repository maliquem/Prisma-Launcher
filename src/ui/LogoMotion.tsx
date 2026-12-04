import { useLayoutEffect, useMemo, useRef } from "react";
import nome from "../../docs/logo/nome.svg?raw";
import { BACK, MONO, RAINBOW, SLICES } from "./gem";
import { EASE_CSS_IN, EASE_CSS_OUT } from "./motion";
import "./logoMotion.css";

export { MONO, RAINBOW };

/** "open": abertura com o nome; "enter"/"exit": entrar e sair da tela cheia, só a Gema. */
export type LogoMotionKind = "open" | "enter" | "exit";

/** Duração da abertura inteira, em ms (o fim da linha do tempo de "open" abaixo). */
export const OPEN_MS = 2770;
const OUT = EASE_CSS_OUT;
const IN = EASE_CSS_IN;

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
    const veil = el.querySelector(".lm-veil");
    const veilOn = (dur: number) => (veil ? A(veil, [{ opacity: 0 }, { opacity: 1 }], dur, 0, OUT) : undefined);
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
      {kind !== "open" && <div className="lm-veil" />}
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
