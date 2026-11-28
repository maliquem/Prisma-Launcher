import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

afterEach(() => {
  cleanup();
});

// O Jogar lê o backup de saves antes de abrir: sem jogos com backup e sem espera, ele abre na hora, como antes.
// Importado aqui dentro para respeitar os `vi.mock` de cada arquivo de teste.
beforeEach(async () => {
  const [{ setSavesProvider }, { sampleSaves }] = await Promise.all([import("../data/saves"), import("../data/savesSample")]);
  setSavesProvider(sampleSaves({ empty: true, delay: 0 }));
});
