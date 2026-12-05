import { useRef } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Popover from "./Popover";

function Demo({ placement }: { placement?: "bottom-start" | "bottom-end" | "top-start" | "top-end" }) {
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div style={{ position: "relative" }}>
      <button ref={anchorRef} type="button">
        Anchor
      </button>
      <Popover open onClose={() => {}} anchorRef={anchorRef} placement={placement}>
        <div data-testid="body">Menu</div>
      </Popover>
    </div>
  );
}

describe("Popover", () => {
  afterEach(() => vi.restoreAllMocks());

  it("vira horizontal e verticalmente ao encostar nas bordas da janela", () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(900);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.tagName === "BUTTON") {
        return { left: 650, right: 740, top: 450, bottom: 480, width: 90, height: 30, x: 650, y: 450, toJSON: () => ({}) };
      }
      return { left: 650, right: 1018, top: 488, bottom: 688, width: 368, height: 200, x: 650, y: 488, toJSON: () => ({}) };
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(368);

    render(<Demo placement="bottom-start" />);
    const pop = screen.getByTestId("body").closest(".popover");
    expect(pop).toHaveAttribute("data-placement", "top-end");
  });

  it("vira horizontalmente de end para start quando estoura à esquerda", () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(900);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.tagName === "BUTTON") {
        return { left: 40, right: 130, top: 40, bottom: 70, width: 90, height: 30, x: 40, y: 40, toJSON: () => ({}) };
      }
      return { left: -238, right: 130, top: 78, bottom: 200, width: 368, height: 122, x: -238, y: 78, toJSON: () => ({}) };
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(368);

    render(<Demo placement="bottom-end" />);
    const pop = screen.getByTestId("body").closest(".popover");
    expect(pop).toHaveAttribute("data-placement", "bottom-start");
  });
});
