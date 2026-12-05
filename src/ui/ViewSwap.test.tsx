import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ViewSwap from "./ViewSwap";

function reduceMotion(on: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (q: string) =>
      ({
        matches: on && q.includes("reduce"),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("ViewSwap", () => {
  it("aplica fade por padrão e zoom-in/zoom-out preservando a origem e bloqueando cliques na saída", async () => {
    reduceMotion(false);
    const { container, rerender } = render(
      <ViewSwap view="grid">
        <div>Grade</div>
      </ViewSwap>,
    );

    rerender(
      <ViewSwap view="page" kind="zoom-in" origin="120px 240px">
        <div>Detalhe</div>
      </ViewSwap>,
    );

    const layers = [...container.querySelectorAll<HTMLElement>(".view-swap")];
    expect(layers).toHaveLength(2);
    const exitingGrid = layers.find((el) => el.textContent === "Grade");
    const enteringPage = layers.find((el) => el.textContent === "Detalhe");
    expect(exitingGrid).toBeDefined();
    expect(enteringPage).toBeDefined();
    expect(exitingGrid!.style.pointerEvents).toBe("none");
    expect(enteringPage!.style.transformOrigin).toBe("120px 240px");
    expect(enteringPage!.style.pointerEvents).not.toBe("none");
    await waitFor(() => expect(exitingGrid!.style.transformOrigin).toBe("120px 240px"));

    await waitFor(() => expect(screen.queryByText("Grade")).toBeNull(), { timeout: 2000 });
    expect(screen.getByText("Detalhe")).toBeInTheDocument();

    rerender(
      <ViewSwap view="grid" kind="zoom-out" origin="120px 240px">
        <div>Grade</div>
      </ViewSwap>,
    );

    const layersBack = [...container.querySelectorAll<HTMLElement>(".view-swap")];
    expect(layersBack).toHaveLength(2);
    const exitingPage = layersBack.find((el) => el.textContent === "Detalhe");
    const enteringGrid = layersBack.find((el) => el.textContent === "Grade");
    expect(exitingPage!.style.pointerEvents).toBe("none");
    expect(enteringGrid!.style.transformOrigin).toBe("120px 240px");
    await waitFor(() => expect(exitingPage!.style.transformOrigin).toBe("120px 240px"));

    await waitFor(() => expect(screen.queryByText("Detalhe")).toBeNull(), { timeout: 2000 });
    expect(screen.getByText("Grade")).toBeInTheDocument();
  });

  it("com prefers-reduced-motion troca sem animação de escala e conclui de imediato", async () => {
    reduceMotion(true);
    const { container, rerender } = render(
      <ViewSwap view="grid">
        <div>Grade</div>
      </ViewSwap>,
    );

    rerender(
      <ViewSwap view="page" kind="zoom-in" origin="80px 90px">
        <div>Detalhe</div>
      </ViewSwap>,
    );

    await waitFor(() => expect(screen.queryByText("Grade")).toBeNull());
    const active = container.querySelector<HTMLElement>(".view-swap");
    expect(active).toHaveTextContent("Detalhe");
    expect(active!.style.transform).not.toContain("scale(");
  });
});
