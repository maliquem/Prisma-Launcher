import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AnimatedNumber from "./AnimatedNumber";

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

describe("AnimatedNumber", () => {
  it("mostra o valor formatado", () => {
    reduceMotion(false);
    const { container } = render(<AnimatedNumber value={1234} format={(n) => `${n} h`} />);
    expect(container.textContent).toBe("1234 h");
  });

  it("com reduced motion o valor novo aparece sem elemento de saída", () => {
    reduceMotion(true);
    const { container, rerender } = render(<AnimatedNumber value={12} />);
    rerender(<AnimatedNumber value={13} />);
    expect(container.textContent).toBe("13");
    const digits = container.querySelectorAll(".anum-char");
    expect(digits).toHaveLength(2);
    digits.forEach((d) => expect((d as HTMLElement).style.opacity).not.toBe("0"));
  });

  it("só o dígito que mudou remonta", () => {
    reduceMotion(false);
    const { container, rerender } = render(<AnimatedNumber value={12} />);
    const first = container.querySelectorAll(".anum-char")[0];
    rerender(<AnimatedNumber value={13} />);
    const now = container.querySelectorAll(".anum-char");
    expect(now[0]).toBe(first);
    expect(container.textContent).toBe("13");
  });
});
