import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/social/api", () => ({
  socialStatus: vi.fn(async () => ({
    enabled: true,
    online: true,
    nodeId: "me",
    name: "Eu",
    maxGroup: 8,
    myGame: null,
    localOnly: false,
    localAddrs: ["10.254.0.5:51234"],
  })),
  socialSettingsGet: vi.fn(async () => ({
    relay: "",
    localOnly: false,
    showGame: true,
    name: "Eu",
    notify: {},
    dnd: false,
    networks: ["direto", "ZeroTier", "rele"],
    netsOff: ["Hamachi"],
    noiseSuppress: true,
    echoCancel: true,
  })),
  socialSettingsSet: vi.fn(async () => {}),
  socialDisable: vi.fn(async () => {}),
  socialFriends: vi.fn(async () => []),
  socialAudioDevices: vi.fn(async () => ({ inputs: [], outputs: [], echoCancel: true })),
}));

import * as api from "../../data/social/api";
import { setLang } from "../../data/i18n";
import SocialSettings, { isRelayUrl, netList, parseRelayList, RelaySettings, toggleNet } from "./SocialSettings";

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
const DEFAULT_WARN = /público para testes e costuma ser lento.*relay próprio ou uma VPN/i;

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("configurações do social", () => {
  test("custom_relay_requires_https_url", async () => {
    expect(isRelayUrl("https://relay.example.com")).toBe(true);
    expect(isRelayUrl("http://relay.example.com")).toBe(false);
    expect(isRelayUrl("relay.example.com")).toBe(false);
    expect(parseRelayList("https://a.example.com, https://b.example.com\nhttps://a.example.com")).toEqual([
      "https://a.example.com",
      "https://b.example.com",
    ]);
    mount();
    fireEvent.click(await screen.findByRole("radio", { name: "Próprio" }));
    const input = screen.getByLabelText("Endereço do relay");
    fireEvent.change(input, { target: { value: "http://relay.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByText(/https:\/\//)).toBeTruthy();
    expect(api.socialSettingsSet).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "https://relay.example.com\nhttps://backup.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(api.socialSettingsSet).toHaveBeenCalledWith({
        relay: "https://relay.example.com\nhttps://backup.example.com",
        localOnly: false,
      }),
    );
  });

  test("local_only_relay_mode_saves_and_shows_local_addrs", async () => {
    mount();
    fireEvent.click(await screen.findByRole("radio", { name: "Só ZeroTier / LAN (sem servidores n0)" }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ localOnly: true }));
    expect(screen.getByText("10.254.0.5:51234")).toBeTruthy();
  });

  test("voice_dsp_toggles_save_aec_and_ns", async () => {
    mount();
    const aec = await screen.findByRole("checkbox", { name: "Cancelamento de eco (AEC)" });
    const ns = screen.getByRole("checkbox", { name: "Supressão de ruído" });
    fireEvent.click(aec);
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ echoCancel: false }));
    fireEvent.click(ns);
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ noiseSuppress: false }));
  });

  test("per_friend_volume_is_omitted_from_general_settings", async () => {
    vi.mocked(api.socialFriends).mockResolvedValueOnce([
      { nodeId: "ana", name: "Ana", avatar: null, relay: null, state: "friend", lastSeen: null },
    ]);
    mount();
    await screen.findByRole("checkbox", { name: "Cancelamento de eco (AEC)" });
    expect(screen.getByText("Boost de volume e microfone")).toBeTruthy();
    expect(screen.queryByText("Volume de cada amigo")).toBeNull();
    expect(screen.queryByLabelText("Volume de Ana")).toBeNull();
  });

  test("relay_warning_always_visible", async () => {
    mount();
    expect(await screen.findByText(DEFAULT_WARN)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Próprio" }));
    expect(screen.getByText(WARN)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Só ZeroTier / LAN (sem servidores n0)" }));
    expect(screen.getByText(/mDNS/)).toBeTruthy();
  });

  test("networks_in_order_and_toggle_saves_list", async () => {
    expect(netList({ networks: ["direto", "ZeroTier", "rele"], netsOff: ["Hamachi", "rele"] })).toEqual([
      { key: "direto", gone: false },
      { key: "ZeroTier", gone: false },
      { key: "Hamachi", gone: true },
      { key: "rele", gone: false },
    ]);
    expect(toggleNet(["rele"], "rele", true)).toEqual([]);
    expect(toggleNet(["rele"], "ZeroTier", false)).toEqual(["rele", "ZeroTier"]);
    mount();
    expect(await screen.findByText(/Não está neste PC/)).toBeTruthy();
    // Dois cliques seguidos, antes de a leitura voltar: o segundo não desfaz o primeiro.
    fireEvent.click(screen.getByRole("checkbox", { name: "Relé" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Hamachi" }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenLastCalledWith({ netsOff: ["rele"] }));
    expect(api.socialSettingsSet).toHaveBeenCalledWith({ netsOff: ["Hamachi", "rele"] });
  });

  test("all_networks_blocked_warns", async () => {
    // As duas partes da tela leem as configurações: vale para todas as leituras deste teste.
    const get = vi.mocked(api.socialSettingsGet);
    const prev = get.getMockImplementation()!;
    get.mockResolvedValue({ networks: ["direto", "rele"], netsOff: ["direto", "rele"] });
    try {
      mount();
      expect(await screen.findByText(/nada chega aos seus amigos/)).toBeTruthy();
      expect(screen.getByText(/Nenhuma VPN neste PC/)).toBeTruthy();
    } finally {
      get.mockImplementation(prev);
    }
  });
});
