import { useEffect, useRef } from "react";
import "./logoMotion.css";

/** "open": abertura com o nome; "enter"/"exit": entrar e sair da tela cheia, só o hexágono. */
export type LogoMotionKind = "open" | "enter" | "exit";

/** Ritmo aprovado no mockup (docs/superpowers/specs/assets/2026-11-16-abertura-mock.html):
 *  os tempos abaixo são os do mockup a 1x; ×0,65 dá abertura ~1,95 s e tela cheia ~1,2 s. */
const RITMO = 0.65;
/** Duração da abertura inteira, em ms. */
export const OPEN_MS = 3000 * RITMO;
const OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const IN = "cubic-bezier(0.64, 0, 0.78, 0)";
const VEIL_OFF = { backdropFilter: "blur(0px)", backgroundColor: "rgba(5, 9, 13, 0)" };
const VEIL_ON = { backdropFilter: "blur(14px)", backgroundColor: "rgba(5, 9, 13, 0.55)" };

// As 6 bordas na ordem em que são desenhadas, e os 3 traços do centro como 6 metades que saem do meio.
const EDGES = [
  [12, 2.5, 20.5, 7.5],
  [20.5, 7.5, 20.5, 16.5],
  [20.5, 16.5, 12, 21.5],
  [12, 21.5, 3.5, 16.5],
  [3.5, 16.5, 3.5, 7.5],
  [3.5, 7.5, 12, 2.5],
];
const SPOKES = [
  [12, 2.5],
  [12, 21.5],
  [3.5, 7.5],
  [20.5, 16.5],
  [20.5, 7.5],
  [3.5, 16.5],
];

export const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface Props {
  kind: LogoMotionKind;
  /** Hora de trocar a tela por baixo (entrar/sair da tela cheia; na abertura, montar o app). */
  onSwap?: () => void;
  onDone: () => void;
}

/** Sobreposição que desenha (ou desdesenha) o hexágono do Prisma por cima do app. */
export function LogoMotion({ kind, onSwap, onDone }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const cb = useRef({ onSwap, onDone });
  cb.current = { onSwap, onDone };

  useEffect(() => {
    const el = root.current!;
    const swap = () => cb.current.onSwap?.();
    const done = () => cb.current.onDone();
    // Sem Web Animations (testes no jsdom): troca e termina na hora.
    if (typeof el.animate !== "function") {
      swap();
      done();
      return;
    }
    const anims: Animation[] = [];
    const timers: number[] = [];
    const A = (t: Element, kf: Keyframe[], dur: number, at = 0, easing = "linear") =>
      anims.push(t.animate(kf, { duration: dur * RITMO, delay: at * RITMO, easing, fill: "forwards" }));
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms * RITMO));

    const svg = el.querySelector("svg")!;
    const edges = [...el.querySelectorAll(".lm-e")];
    const spokes = [...el.querySelectorAll(".lm-s")];
    const dot = el.querySelector(".lm-dot")!;
    const DRAW = [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }];
    const UNDRAW = [{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }];

    // Bordas uma a uma; depois o ponto no centro; dele saem os traços até as pontas.
    const draw = (t: number, edge: number, dotDur: number, spoke: number) => {
      edges.forEach((e, i) => A(e, DRAW, edge, t + i * edge));
      t += 6 * edge;
      A(dot, [{ opacity: 0, transform: "scale(0)" }, { opacity: 1, transform: "scale(1.5)", offset: 0.5 }, { opacity: 1, transform: "scale(1)" }], dotDur, t, "ease-out");
      t += dotDur;
      spokes.forEach((s) => A(s, DRAW, spoke, t, OUT));
      A(dot, [{ opacity: 1 }, { opacity: 0 }], spoke, t, "ease-in");
      return t + spoke;
    };
    // O inverso: o centro volta ao ponto, o ponto some, as bordas somem da última à primeira.
    const undraw = (t: number, spoke: number, dotDur: number, edge: number) => {
      spokes.forEach((s) => A(s, UNDRAW, spoke, t, IN));
      A(dot, [{ opacity: 0 }, { opacity: 1 }], spoke, t, "ease-out");
      t += spoke;
      A(dot, [{ opacity: 1, transform: "scale(1)" }, { opacity: 1, transform: "scale(1.5)", offset: 0.4 }, { opacity: 0, transform: "scale(0)" }], dotDur, t, "ease-in");
      t += dotDur;
      [...edges].reverse().forEach((e, i) => A(e, UNDRAW, edge, t + i * edge));
      return t + 6 * edge;
    };

    if (kind === "open") {
      const t = draw(150, 200, 150, 450);
      const wm = el.querySelector(".lm-wm")!;
      A(wm, [
        { opacity: 0, transform: "translateY(8px)", filter: "blur(6px)", clipPath: "inset(0 100% 0 0)" },
        { opacity: 1, transform: "none", filter: "blur(0px)", clipPath: "inset(0 0 0 0)" },
      ], 270, t, OUT);
      // O app monta por baixo só com o desenho pronto: montado junto, travava os primeiros traços.
      at(t + 270, swap);
      A(el.querySelector(".lm-stack")!, [{ transform: "scale(1)" }, { transform: "scale(0.92)" }], 450, 2550, IN);
      A(el, [{ opacity: 1 }, { opacity: 0 }], 450, 2550, IN);
      at(3000, done);
    } else if (kind === "enter") {
      A(el, [VEIL_OFF, VEIL_ON], 250, 0, "ease-out");
      const t = draw(200, 100, 100, 300);
      at(t + 100, swap);
      A(svg, [{ transform: "scale(1)" }, { transform: "scale(1.6)" }], 500, t + 100, IN);
      A(el, [{ opacity: 1 }, { opacity: 0 }], 500, t + 100, IN);
      at(t + 600, done);
    } else {
      A(el, [VEIL_OFF, VEIL_ON], 200, 0, "ease-out");
      A(svg, [{ opacity: 0, transform: "scale(1.15)" }, { opacity: 1, transform: "scale(1)" }], 200, 0, OUT);
      const t = undraw(250, 300, 100, 100);
      at(t - 50, swap);
      A(el, [{ opacity: 1 }, { opacity: 0 }], 400, t - 50, OUT);
      at(t + 350, done);
    }
    return () => {
      anims.forEach((a) => a.cancel());
      timers.forEach(clearTimeout);
    };
  }, [kind]);

  return (
    <div ref={root} className="lm" data-kind={kind} aria-hidden="true">
      <div className="lm-stack">
        <svg viewBox="0 0 24 24">
          {EDGES.map(([x1, y1, x2, y2], i) => (
            <line key={i} className="lm-ln lm-e" x1={x1} y1={y1} x2={x2} y2={y2} pathLength={1} />
          ))}
          <g opacity={0.5}>
            {SPOKES.map(([x2, y2], i) => (
              <line key={i} className="lm-ln lm-s" x1={12} y1={12} x2={x2} y2={y2} pathLength={1} />
            ))}
          </g>
          <circle className="lm-dot" cx={12} cy={12} r={1.1} />
        </svg>
        {kind === "open" && (
          <div className="lm-wm">
            <span className="lm-p">Prisma</span>
            <span className="lm-l">Launcher</span>
          </div>
        )}
      </div>
    </div>
  );
}
