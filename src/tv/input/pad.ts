/** Entrada do controle: tipo pelo fabricante, botões → ações, repetição ao segurar. */

export type PadKind = "xbox" | "ps" | "nin";
export type Dir = "up" | "down" | "left" | "right";
export type Action = Dir | "confirm" | "back" | "filters" | "details" | "menu" | "view" | "prev" | "next" | "prevGame" | "nextGame";

const VENDORS: [RegExp, PadKind][] = [
  [/045e/i, "xbox"],
  [/054c/i, "ps"],
  [/057e/i, "nin"],
];

/** O `id` da Gamepad API não tem formato padrão; vale o primeiro fabricante conhecido. */
export function padKind(id: string): PadKind {
  let best: [number, PadKind] = [Infinity, "xbox"];
  for (const [re, kind] of VENDORS) {
    const at = id.search(re);
    if (at >= 0 && at < best[0]) best = [at, kind];
  }
  return best[1];
}

// Mapeamento "standard": 0 sul, 1 leste, 2 oeste, 3 norte, 4/5 ombros, 6/7 gatilhos, 8 select/share, 9 start, 12–15 direcional.
const BUTTONS: Record<number, Action> = {
  2: "details",
  3: "filters",
  4: "prev",
  5: "next",
  6: "prevGame",
  7: "nextGame",
  8: "view",
  9: "menu",
  12: "up",
  13: "down",
  14: "left",
  15: "right",
};
const DEAD = 0.5;

export function padActions(kind: PadKind, buttons: readonly boolean[], axes: readonly number[]): Set<Action> {
  const out = new Set<Action>();
  // No Nintendo, confirmar é o leste e voltar o sul, como no console.
  const [confirm, back] = kind === "nin" ? [1, 0] : [0, 1];
  if (buttons[confirm]) out.add("confirm");
  if (buttons[back]) out.add("back");
  for (const [i, a] of Object.entries(BUTTONS)) if (buttons[+i]) out.add(a);
  const [x = 0, y = 0] = axes;
  if (x <= -DEAD) out.add("left");
  if (x >= DEAD) out.add("right");
  if (y <= -DEAD) out.add("up");
  if (y >= DEAD) out.add("down");
  return out;
}

const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** Dispara na descida; as direções seguradas repetem depois de `delay`, a cada `rate`. */
export class Repeater {
  private held = new Map<Action, number>();
  constructor(
    private delay = 350,
    private rate = 90,
  ) {}

  step(now: Set<Action>, t: number): Action[] {
    const fire: Action[] = [];
    for (const a of [...this.held.keys()]) if (!now.has(a)) this.held.delete(a);
    for (const a of now) {
      const next = this.held.get(a);
      if (next === undefined) {
        fire.push(a);
        this.held.set(a, DIRS.has(a) ? t + this.delay : Infinity);
      } else if (t >= next) {
        fire.push(a);
        this.held.set(a, next + this.rate);
      }
    }
    return fire;
  }
}
