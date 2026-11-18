import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/social/api", () => ({
  socialStatus: vi.fn(async () => ({ enabled: true, nodeId: "me", name: "Eu" })),
  socialSettingsGet: vi.fn(async () => ({ relay: "", showGame: true, name: "Eu", notify: {}, dnd: false })),
  socialSettingsSet: vi.fn(async () => {}),
  socialDisable: vi.fn(async () => {}),
  socialFriends: vi.fn(async () => []),
  socialAudioDevices: vi.fn(async () => ({ inputs: [], outputs: [], echoCancel: true })),
}));

import * as api from "../../data/social/api";
import { setLang } from "../../data/i18n";
import SocialSettings, { isRelayUrl, RelaySettings } from "./SocialSettings";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SocialSettings />
      <RelaySettings />
    </QueryClientProvider>,
  );
}

const WARN = /todos os seus amigos precisam usar o mesmo relay/i;

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("configurações do social", () => {
  test("custom_relay_requires_https_url", async () => {
    expect(isRelayUrl("https://relay.example.com")).toBe(true);
    expect(isRelayUrl("http://relay.example.com")).toBe(false);
    expect(isRelayUrl("relay.example.com")).toBe(false);
    mount();
    fireEvent.click(await screen.findByRole("radio", { name: "Próprio" }));
    const input = screen.getByLabelText("Endereço do relay");
    fireEvent.change(input, { target: { value: "http://relay.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByText(/https:\/\//)).toBeTruthy();
    expect(api.socialSettingsSet).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "https://relay.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(api.socialSettingsSet).toHaveBeenCalledWith({ relay: "https://relay.example.com" }),
    );
  });

  test("relay_warning_always_visible", async () => {
    mount();
    expect(await screen.findByText(WARN)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Próprio" }));
    expect(screen.getByText(WARN)).toBeTruthy();
  });
});
