import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";

const store = new Map<string, string>();
const fakeUpdate = {
  version: "0.2.0",
  body: "Novidades",
};
let found: typeof fakeUpdate | null = fakeUpdate;

vi.mock("../data/updates", async (orig) => ({
  ...(await orig<typeof import("../data/updates")>()),
  checkNow: vi.fn(async () => found),
  install: vi.fn(async () => {}),
}));
vi.mock("../data/api", () => ({
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

import { checkNow as check, install, setPendingUpdate, shouldCheck } from "../data/updates";
import UpdateWatcher from "./UpdateDialog";

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });

beforeEach(() => {
  store.clear();
  found = fakeUpdate;
  visibility = "visible";
  vi.clearAllMocks();
  setPendingUpdate(null);
  setLang("pt-BR");
});

describe("shouldCheck", () => {
  it("uma vez por dia, e nunca com a busca automática desligada", () => {
    const day = 24 * 60 * 60;
    expect(shouldCheck(1000, null, null)).toBe(true);
    expect(shouldCheck(1000 + day - 1, "true", "1000")).toBe(false);
    expect(shouldCheck(1000 + day, "true", "1000")).toBe(true);
    expect(shouldCheck(1000 + day, "false", "1000")).toBe(false);
    expect(shouldCheck(1000, null, "lixo")).toBe(true);
  });
});

describe("UpdateWatcher", () => {
  it("abre o diálogo com versão nova e grava a hora da busca", async () => {
    render(<UpdateWatcher />);
    expect(await screen.findByTestId("update-dialog")).toHaveTextContent("0.2.0");
    expect(store.get("updates.last_check")).toMatch(/^\d+$/);
  });

  it("não procura com a busca automática desligada", async () => {
    store.set("updates.auto_check", "false");
    render(<UpdateWatcher />);
    await act(async () => {});
    expect(check).not.toHaveBeenCalled();
  });

  it("com a janela escondida espera ficar visível", async () => {
    visibility = "hidden";
    render(<UpdateWatcher />);
    await waitFor(() => expect(check).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("update-dialog")).toBeNull();
    visibility = "visible";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("update-dialog")).toBeInTheDocument();
  });

  it("agora não fecha; atualizar chama a instalação", async () => {
    render(<UpdateWatcher />);
    fireEvent.click(await screen.findByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("update-dialog")).toBeNull();
    act(() => setPendingUpdate(fakeUpdate as never));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar agora" }));
    await waitFor(() => expect(install).toHaveBeenCalledWith(fakeUpdate, expect.any(Function)));
  });
});
