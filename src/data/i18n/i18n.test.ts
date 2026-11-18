import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLang, dictionaries, setLang, t } from "./index";

describe("i18n", () => {
  afterEach(() => setLang("en"));

  it("pt-BR.json e en.json têm as mesmas chaves", () => {
    const pt = Object.keys(dictionaries["pt-BR"]).sort();
    const en = Object.keys(dictionaries.en).sort();
    expect(pt).toEqual(en);
  });

  it("interpola {nome}", () => {
    setLang("pt-BR");
    expect(t("format.daysAgo", { n: 3 })).toBe("há 3 dias");
    setLang("en");
    expect(t("format.daysAgo", { n: 3 })).toBe("3 days ago");
  });

  it("count 1 usa a chave _one; 0 e 2 ficam no plural", () => {
    setLang("pt-BR");
    expect(t("emu.profileCount", { count: 1 })).toBe("1 perfil ativo");
    expect(t("emu.profileCount", { count: 0 })).toBe("0 perfis ativos");
    setLang("en");
    expect(t("emu.profileCount", { count: 1 })).toBe("1 active profile");
    expect(t("emu.profileCount", { count: 2 })).toBe("2 active profiles");
  });

  it("chave ausente mostra a chave e avisa", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(t("nao.existe")).toBe("nao.existe");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("escolhe o idioma por navigator.language", () => {
    expect(detectLang("pt-PT")).toBe("pt-BR");
    expect(detectLang("pt-BR")).toBe("pt-BR");
    expect(detectLang("de")).toBe("en");
    expect(detectLang("en-US")).toBe("en");
    expect(detectLang(undefined)).toBe("en");
  });
});
