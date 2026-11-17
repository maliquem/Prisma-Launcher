import { describe, expect, it } from "vitest";
import { adjustable, clock, nudge, tabsFor, typing, wrapTab } from "./nav";

describe("abas do overlay", () => {
  it("Principal e Social primeiro; sem o Prisma a aba dele some", () => {
    expect(tabsFor(true)).toEqual(["home", "social", "prisma", "achievements", "captures", "browser"]);
    expect(tabsFor(false)).not.toContain("prisma");
  });
  it("dão a volta nas duas pontas", () => {
    const tabs = tabsFor(true);
    expect(wrapTab(tabs, "browser", 1)).toBe("home");
    expect(wrapTab(tabs, "home", -1)).toBe("browser");
    expect(wrapTab(tabs, "home", 1)).toBe("social");
  });
});

describe("ajustes pelo controle", () => {
  it("o volume anda um passo e respeita os limites", () => {
    const el = document.createElement("input");
    el.type = "range";
    el.min = "0";
    el.max = "100";
    el.step = "5";
    el.value = "98";
    let fired = 0;
    el.addEventListener("input", () => fired++);
    nudge(el, 1);
    expect(el.value).toBe("100");
    nudge(el, -1);
    expect(el.value).toBe("95");
    expect(fired).toBe(2);
  });
  it("a lista dá a volta", () => {
    const sel = document.createElement("select");
    for (const v of ["a", "b"]) sel.append(new Option(v, v));
    nudge(sel, -1);
    expect(sel.value).toBe("b");
  });
  it("`data-adjust` recebe o passo como evento", () => {
    const el = document.createElement("div");
    el.dataset.adjust = "";
    const got: number[] = [];
    el.addEventListener("adjust", (e) => got.push((e as CustomEvent<number>).detail));
    expect(adjustable(el)).toBe(true);
    nudge(el, -1);
    expect(got).toEqual([-1]);
  });
});

describe("miudezas", () => {
  it("relógio da sessão", () => {
    expect(clock(0)).toBe("0:00:00");
    expect(clock(3725)).toBe("1:02:05");
  });
  it("digitando num campo de texto", () => {
    expect(typing(document.createElement("input"))).toBe(true);
    expect(typing(document.createElement("button"))).toBe(false);
  });
});
