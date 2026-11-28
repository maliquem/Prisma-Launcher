import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";

const store = new Map<string, string>();
let kindDelay = 0;
vi.mock("../data/api", () => ({
  getSetting: vi.fn(async (key: string) => {
    // O tipo chega depois do caminho: o aviso tem de esperar por ele.
    if (key === "library.recovered_kind") await new Promise((r) => setTimeout(r, kindDelay));
    return store.get(key) ?? null;
  }),
  setSetting: vi.fn(async (key: string, value: string) => void store.set(key, value)),
}));

import { ToastProvider } from "./Toast";
import { useRecoveredNotice } from "./useRecoveredNotice";

function Probe() {
  useRecoveredNotice();
  return null;
}

function renderProbe() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Probe />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  kindDelay = 0;
});

describe("useRecoveredNotice", () => {
  it("só o -wal saiu: avisa que a biblioteca está inteira, mesmo com o tipo chegando depois", async () => {
    store.set("library.recovered_from", "C:\\d\\library.db.corrompido-1-wal");
    store.set("library.recovered_kind", "wal");
    kindDelay = 30;
    renderProbe();
    expect(await screen.findByText(/Sua biblioteca está inteira/)).toBeInTheDocument();
    expect(screen.queryByText(/começou um novo/)).toBeNull();
    await waitFor(() => expect(store.get("library.recovered_from")).toBe(""));
  });

  it("voltou à cópia de segurança", async () => {
    store.set("library.recovered_from", "C:\\d\\library.db.corrompido-1");
    store.set("library.recovered_kind", "copy");
    renderProbe();
    expect(await screen.findByText(/voltou à cópia de segurança/)).toBeInTheDocument();
  });

  it("sem tipo (banco de antes da mudança): biblioteca nova", async () => {
    store.set("library.recovered_from", "C:\\d\\library.db.corrompido-1");
    renderProbe();
    expect(await screen.findByText(/começou um novo/)).toBeInTheDocument();
  });
});
