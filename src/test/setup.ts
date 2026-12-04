import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

afterEach(() => {
  cleanup();
});

// O Jogar lê o backup de saves antes de abrir: sem jogos com backup e sem espera, ele abre na hora, como antes.
// Importado aqui dentro para respeitar os `vi.mock` de cada arquivo de teste.
beforeEach(async () => {
  const [{ loadLang }, { setSavesProvider }, { sampleSaves }] = await Promise.all([
    import("../data/i18n"),
    import("../data/saves"),
    import("./savesSample"),
  ]);
  await Promise.all([loadLang("pt-BR"), loadLang("en")]);
  setSavesProvider(sampleSaves({ empty: true, delay: 0 }));
});
