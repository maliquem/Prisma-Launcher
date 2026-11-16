import { renderHook } from "@testing-library/react";
import { MotionConfig } from "motion/react";
import { describe, expect, it } from "vitest";
import { diffIds, MORPH_CROSSFADE, MORPH_MAX_EXIT, useMorph } from "./useMorph";

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

describe("diffIds", () => {
  it("separa quem entrou, ficou e saiu", () => {
    const m = diffIds([1, 2, 3], [3, 4, 2, 5]);
    expect(m.mode).toBe("morph");
    expect([...m.entered]).toEqual([
      [4, 0],
      [5, 1],
    ]);
    expect([...m.left]).toEqual([1]);
  });

  it("sem mudança fica parado", () => {
    expect(diffIds([1, 2], [2, 1]).mode).toBe("still");
  });

  it("só os primeiros que saem animam", () => {
    const m = diffIds(range(0, 40), []);
    expect(m.left.size).toBe(MORPH_MAX_EXIT);
  });

  it("mudança grande vira crossfade", () => {
    expect(diffIds([], range(0, MORPH_CROSSFADE + 1)).mode).toBe("fade");
    expect(diffIds([], range(0, MORPH_CROSSFADE)).mode).toBe("morph");
  });
});

describe("useMorph", () => {
  it("primeira vez parado, depois compara com o último commit", () => {
    const { result, rerender } = renderHook(({ ids }) => useMorph(ids), {
      initialProps: { ids: [1, 2] },
    });
    expect(result.current.mode).toBe("still");
    rerender({ ids: [2, 3] });
    expect([...result.current.entered.keys()]).toEqual([3]);
    expect([...result.current.left]).toEqual([1]);
  });

  it("com movimento reduzido, sempre parado", () => {
    const { result, rerender } = renderHook(({ ids }) => useMorph(ids), {
      initialProps: { ids: [1] },
      wrapper: ({ children }) => <MotionConfig reducedMotion="always">{children}</MotionConfig>,
    });
    rerender({ ids: [2] });
    expect(result.current.mode).toBe("still");
  });
});
