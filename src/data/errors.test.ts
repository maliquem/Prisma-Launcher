import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorText, isCommandError } from "./errors";
import { setLang } from "./i18n";

describe("errorText", () => {
  beforeEach(() => setLang("pt-BR"));
  afterEach(() => setLang("en"));

  it("isCommandError reconhece só {code, params}", () => {
    expect(isCommandError({ code: "io", params: {} })).toBe(true);
    expect(isCommandError(new Error("x"))).toBe(false);
    expect(isCommandError("io")).toBe(false);
    expect(isCommandError(null)).toBe(false);
  });

  it("código conhecido usa a tradução e os params", () => {
    expect(errorText({ code: "prisma_failed", params: { reason: "sem rede" } })).toBe(
      "O Prisma falhou: sem rede",
    );
    expect(errorText({ code: "not_found", params: { id: 7 } })).toBe("Jogo não encontrado.");
  });

  it("código desconhecido e erro comum caem em error.unknown", () => {
    expect(errorText({ code: "zzz", params: {} })).toBe("Erro inesperado.");
    expect(errorText(new Error("boom"))).toBe("Erro inesperado.");
    expect(errorText(undefined)).toBe("Erro inesperado.");
  });

  it("nunca mostra params.message", () => {
    const secret = "C:\caminho\secreto\erro";
    expect(errorText({ code: "io", params: { message: secret } })).not.toContain(secret);
    expect(errorText({ code: "zzz", params: { message: secret } })).not.toContain(secret);
  });
});
