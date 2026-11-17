import { act, render, screen } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FocusProvider, reveal, useFocus, type FocusApi } from "./Focus";

// jsdom não faz layout: a caixa vem de data-x/data-y (100×100).
beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    const x = Number(el.dataset.x ?? 0),
      y = Number(el.dataset.y ?? 0);
    const w = el.dataset.x === undefined ? 0 : Number(el.dataset.w ?? 100);
    const h = el.dataset.x === undefined ? 0 : Number(el.dataset.h ?? w);
    return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON() {} } as DOMRect;
  });
});
afterEach(() => vi.restoreAllMocks());

let api: FocusApi;
function Grab() {
  api = useFocus();
  return null;
}

function Row({ items }: { items: string[] }) {
  return (
    <>
      {items.map((n, i) => (
        <button key={n} data-f data-x={i * 200} data-y={0}>
          {n}
        </button>
      ))}
    </>
  );
}

describe("foco", () => {
  test("camada prende e restaura", () => {
    function Overlay() {
      const ref = useRef<HTMLDivElement>(null);
      const { pushLayer } = useFocus();
      const [open, setOpen] = useState(true);
      useEffect(() => (open && ref.current ? pushLayer(ref.current) : undefined), [open, pushLayer]);
      return open ? (
        <div ref={ref}>
          <button data-f data-x={0} data-y={500} onClick={() => setOpen(false)}>
            O1
          </button>
          <button data-f data-x={0} data-y={700}>
            O2
          </button>
        </div>
      ) : null;
    }
    function App() {
      const [ov, setOv] = useState(false);
      return (
        <FocusProvider>
          <Grab />
          <Row items={["B1", "B2"]} />
          <button onClick={() => setOv(true)}>abrir</button>
          {ov && <Overlay />}
        </FocusProvider>
      );
    }
    render(<App />);
    act(() => api.setFocus(screen.getByText("B1")));
    act(() => screen.getByText("abrir").click());
    expect(api.focused?.textContent).toBe("O1");
    act(() => void api.move("right"));
    expect(api.focused?.textContent).toBe("O1");
    act(() => void api.move("down"));
    expect(api.focused?.textContent).toBe("O2");
    act(() => screen.getByText("O1").click());
    expect(api.focused?.textContent).toBe("B1");
  });

  test("cima vai à fileira de cima do mesmo contêiner, mesmo rolada para fora", () => {
    render(
      <FocusProvider>
        <Grab />
        <button data-f data-x={0} data-y={200}>
          herói
        </button>
        <div data-sy data-x={0} data-y={400} data-w={1000} data-h={300}>
          <button data-f data-x={0} data-y={50}>
            fileira 1
          </button>
          <button data-f data-x={0} data-y={450}>
            fileira 2
          </button>
        </div>
      </FocusProvider>,
    );
    act(() => api.setFocus(screen.getByText("fileira 2")));
    act(() => void api.move("up"));
    expect(api.focused?.textContent).toBe("fileira 1");
  });

  test("de fora do contêiner, item rolado para fora da vista não recebe foco", () => {
    render(
      <FocusProvider>
        <Grab />
        <button data-f data-x={0} data-y={150}>
          herói
        </button>
        <div data-sy data-x={0} data-y={400} data-w={1000} data-h={300}>
          <button data-f data-x={0} data-y={300}>
            fileira 1
          </button>
          <button data-f data-x={0} data-y={450}>
            fileira 2
          </button>
        </div>
      </FocusProvider>,
    );
    act(() => api.setFocus(screen.getByText("herói")));
    act(() => void api.move("down"));
    expect(api.focused?.textContent).toBe("fileira 2");
  });

  test('data-sy="start" leva o topo da fileira (data-snap) ao topo do contêiner', () => {
    render(
      <FocusProvider>
        <Grab />
        <div data-testid="rows" data-sy="start" data-pad="0" data-x={0} data-y={400} data-w={1000} data-h={300}>
          <section data-snap data-x={0} data-y={800} data-w={1000} data-h={200}>
            <button data-f data-x={0} data-y={830}>
              cartão
            </button>
          </section>
        </div>
      </FocusProvider>,
    );
    const rows = screen.getByTestId("rows");
    rows.scrollBy = vi.fn();
    act(() => api.setFocus(screen.getByText("cartão")));
    expect(rows.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ top: 400 }));
  });

  test("foco removido vai para o vizinho", async () => {
    function App() {
      const [items, setItems] = useState(["A", "B", "C"]);
      return (
        <FocusProvider>
          <Grab />
          <Row items={items} />
          <button onClick={() => setItems(["A", "C"])}>tirar</button>
        </FocusProvider>
      );
    }
    render(<App />);
    act(() => api.setFocus(screen.getByText("B")));
    await act(async () => screen.getByText("tirar").click());
    expect(["A", "C"]).toContain(api.focused?.textContent);
  });

  test("lista vazia: mover devolve false e o foco fica", () => {
    render(
      <FocusProvider>
        <Grab />
        <Row items={["Voltar"]} />
      </FocusProvider>,
    );
    act(() => api.setFocus(screen.getByText("Voltar")));
    let moved = true;
    act(() => void (moved = api.move("down")));
    expect(moved).toBe(false);
    expect(api.focused?.textContent).toBe("Voltar");
    expect(api.focused).toHaveClass("is-f");
  });

  test("ação do elemento em foco é consumida antes do motor", () => {
    function Btn() {
      const ref = useRef<HTMLButtonElement>(null);
      const { registerAction } = useFocus();
      useEffect(() => (ref.current ? registerAction(ref.current, (a) => a === "right") : undefined), [registerAction]);
      return (
        <button ref={ref} data-f data-x={0} data-y={0}>
          X
        </button>
      );
    }
    render(
      <FocusProvider>
        <Grab />
        <Btn />
      </FocusProvider>,
    );
    act(() => api.setFocus(screen.getByText("X")));
    expect(api.act("right")).toBe(true);
    expect(api.act("left")).toBe(false);
  });

  test("ação sobe para o handler do contêiner", () => {
    function Box() {
      const ref = useRef<HTMLDivElement>(null);
      const { registerAction } = useFocus();
      useEffect(() => (ref.current ? registerAction(ref.current, (a) => a === "next") : undefined), [registerAction]);
      return (
        <div ref={ref}>
          <button data-f data-x={0} data-y={0}>
            Y
          </button>
        </div>
      );
    }
    render(
      <FocusProvider>
        <Grab />
        <Box />
      </FocusProvider>,
    );
    act(() => api.setFocus(screen.getByText("Y")));
    expect(api.act("next")).toBe(true);
    expect(api.act("prev")).toBe(false);
  });
});

test("segurar o direcional rola na hora em vez de reiniciar a rolagem suave", () => {
  const box = document.createElement("div");
  box.dataset.sy = "";
  const item = document.createElement("div");
  box.append(item);
  const scrollBy = vi.fn();
  box.scrollBy = scrollBy as never;
  box.getBoundingClientRect = () => ({ top: 0, bottom: 500, left: 0, right: 500 }) as DOMRect;
  item.getBoundingClientRect = () => ({ top: 600, bottom: 700, left: 0, right: 100, height: 100 }) as DOMRect;
  const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
  reveal(item);
  now.mockReturnValue(10_100);
  reveal(item);
  now.mockReturnValue(20_000);
  reveal(item);
  expect(scrollBy.mock.calls.map(([o]) => o.behavior)).toEqual(["smooth", "instant", "smooth"]);
  now.mockRestore();
});
