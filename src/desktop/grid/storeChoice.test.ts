import { describe, expect, it } from "vitest";
import type { StoreRef } from "../../data/types";
import { storePlan, type Entry } from "./storeChoice";

const store = (id: number, source: StoreRef["source"], installed: boolean, off = false): StoreRef => ({
  id,
  source,
  installed,
  off,
});
const entry = (stores: StoreRef[], storeDefault: number | null = null): Entry => ({
  id: stores[0].id,
  name: "Hades",
  source: stores[0].source,
  installed: stores.some((s) => s.installed && !s.off),
  stores,
  storeDefault,
});

describe("storePlan", () => {
  it("jogo sozinho: abre, ou instala se for de loja", () => {
    expect(storePlan({ id: 3, name: "x", source: "manual", installed: true })).toEqual({ kind: "launch", id: 3 });
    expect(storePlan({ id: 3, name: "x", source: "steam", installed: false })).toEqual({ kind: "install", id: 3 });
    expect(storePlan({ id: 3, name: "x", source: "manual", installed: false })).toEqual({ kind: "launch", id: 3 });
  });

  it("pergunta só entre as lojas ligadas e instaladas; a padrão decide", () => {
    const s = [store(1, "steam", true), store(2, "gog", true), store(3, "epic", true, true)];
    expect(storePlan(entry(s))).toEqual({ kind: "ask", mode: "launch", options: s.slice(0, 2) });
    expect(storePlan(entry(s, 2))).toEqual({ kind: "launch", id: 2 });
    // Padrão desligada não vale.
    expect(storePlan(entry(s, 3)).kind).toBe("ask");
  });

  it("nenhuma instalada: instala na padrão, na única que instala ou pergunta", () => {
    const s = [store(1, "steam", false), store(2, "xbox", false)];
    expect(storePlan(entry(s))).toEqual({ kind: "install", id: 1 });
    const two = [store(1, "steam", false), store(2, "gog", false)];
    expect(storePlan(entry(two))).toEqual({ kind: "ask", mode: "install", options: two });
    expect(storePlan(entry(two, 2))).toEqual({ kind: "install", id: 2 });
  });
});
