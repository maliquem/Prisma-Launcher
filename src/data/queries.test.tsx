import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  setCredential: vi.fn(async () => {}),
  clearCredential: vi.fn(async () => {}),
  metadataCandidates: vi.fn(async () => []),
  saveGameEdit: vi.fn(async () => {}),
}));

import * as api from "./api";
import { useCandidates, useClearCredential, useSaveGameEdit, useSetCredential } from "./queries";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe("candidatos depois de mudar uma chave", () => {
  it("salvar a chave da IGDB refaz a lista de candidatos guardada", async () => {
    const { wrapper } = setup();
    const hook = renderHook(
      () => ({ cands: useCandidates(5), set: useSetCredential() }),
      { wrapper },
    );
    await waitFor(() => expect(hook.result.current.cands.isSuccess).toBe(true));
    expect(api.metadataCandidates).toHaveBeenCalledTimes(1);
    await act(async () => {
      await hook.result.current.set.mutateAsync({ key: "igdb.client_id", value: "x" });
    });
    await waitFor(() => expect(api.metadataCandidates).toHaveBeenCalledTimes(2));
  });

  it("remover a chave invalida todas as listas de candidatos", async () => {
    const { qc, wrapper } = setup();
    qc.setQueryData(["candidates", 9], []);
    const hook = renderHook(() => useClearCredential(), { wrapper });
    await act(async () => {
      await hook.result.current.mutateAsync("igdb.client_secret");
    });
    expect(qc.getQueryState(["candidates", 9])?.isInvalidated).toBe(true);
  });
});

describe("editar jogo", () => {
  it("useSaveGameEdit invalida jogo, lista e edição", async () => {
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const hook = renderHook(() => useSaveGameEdit(), { wrapper });
    await act(async () => {
      await hook.result.current.mutateAsync({ id: 3, patch: { name: "X" } });
    });
    expect(api.saveGameEdit).toHaveBeenCalledWith(3, { name: "X" });
    const invalidated = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(invalidated).toEqual(
      expect.arrayContaining(['["games"]', '["game",3]', '["gameEdit",3]']),
    );
  });
});
