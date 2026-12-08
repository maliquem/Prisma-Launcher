import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRef, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleSocialEvent } from "../../data/social/events";
import type { VoiceMember } from "../../data/social/types";
import { resetVoice } from "../../data/social/voice";
import { t } from "../../data/i18n";

const api = vi.hoisted(() => ({
  socialVoiceJoin: vi.fn(async () => {}),
  socialVoiceLeave: vi.fn(async () => {}),
  socialVoiceMute: vi.fn(async () => {}),
  socialVoiceDeafen: vi.fn(async () => {}),
  socialPttTyping: vi.fn(async () => {}),
  socialAudioDevices: vi.fn(async () => ({ inputs: ["Mic USB"], outputs: ["Fone"], echoCancel: true })),
  socialSettingsGet: vi.fn(async () => ({
    echoCancel: true,
    noiseSuppress: true,
    hud: false,
    masterVolume: 1,
    micGain: 1,
    volumes: { b: 1.5 },
    peerMutes: {},
  })),
  socialSettingsSet: vi.fn(async () => {}),
  socialFriends: vi.fn(async () => [
    { nodeId: "b", name: "Bia", avatar: null, relay: null, state: "friend" as const, lastSeen: null },
  ]),
  socialStatus: vi.fn(async () => ({
    enabled: true,
    online: true,
    nodeId: "me",
    name: "Eu",
    maxGroup: 8,
    myGame: null,
    localOnly: false,
    localAddrs: [],
  })),
  socialInvitePrisma: vi.fn(async () => {}),
}));
vi.mock("../../data/social/api", () => api);

import { usePushToTalk } from "./usePushToTalk";
import { useVoiceLevels } from "./useVoiceLevels";
import { VoicePane } from "./VoicePane";
import { VoiceTile } from "./VoiceTile";
import { FriendList } from "../FriendList";

const mem = (nodeId: string, path: VoiceMember["path"] = "direct", rttMs: number | null = 18): VoiceMember => ({
  nodeId,
  muted: false,
  path,
  rttMs,
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const evQc = new QueryClient();
const roster = (members: VoiceMember[], conv = "g") =>
  act(() => handleSocialEvent(evQc, { type: "voiceRoster", conv, members }));

beforeEach(() => {
  vi.clearAllMocks();
  resetVoice();
});

describe("voz", () => {
  it("tile_shows_relay_label", () => {
    render(
      <>
        <VoiceTile member={mem("b", "relay", 64)} me={false} name="Bia" />
        <VoiceTile member={mem("c", "direct", 18)} me={false} name="Caio" />
        <VoiceTile member={mem("d", null, null)} me={false} name="Duda" />
        <VoiceTile member={mem("a", null, null)} me name="Eu" />
      </>,
    );
    const relay = screen.getByText(t("social.voice.relay", { ms: 64 }));
    expect(relay.closest(".cn")?.classList.contains("r")).toBe(true);
    expect(screen.getByText(t("social.voice.direct", { ms: 18 })).closest(".cn")?.classList.contains("r")).toBe(false);
    expect(screen.getByText(t("social.voice.connecting"))).toBeTruthy();
    expect(screen.getByText(t("social.voice.you"))).toBeTruthy();
  });

  it("levels_write_css_var_without_rerender", () => {
    let renders = 0;
    function Probe() {
      renders++;
      const ref = useRef<HTMLDivElement>(null);
      useVoiceLevels("b", ref);
      return <div ref={ref} data-testid="p" />;
    }
    render(<Probe />);
    const before = renders;
    for (const level of [0.2, 0.8, 0.05]) {
      act(() => handleSocialEvent(evQc, { type: "voiceLevels", levels: [{ nodeId: "b", level }] }));
    }
    const el = screen.getByTestId("p");
    expect(el.style.getPropertyValue("--lvl")).toBe("0.05");
    expect(el.hasAttribute("data-speaking")).toBe(false);
    act(() => handleSocialEvent(evQc, { type: "voiceLevels", levels: [{ nodeId: "b", level: 0.8 }] }));
    expect(el.style.getPropertyValue("--lvl")).toBe("0.80");
    expect(el.hasAttribute("data-speaking")).toBe(true);
    expect(renders).toBe(before);
  });

  it("push_to_talk_tracks_launcher_typing_and_clears_on_blur", async () => {
    function P({ k }: { k: string | null }) {
      usePushToTalk(k);
      return <input aria-label="caixa" />;
    }
    const { rerender } = render(<P k="KeyV" />);
    expect(api.socialPttTyping).not.toHaveBeenCalled(); // fora da chamada, nada
    await roster([mem("me", null, null), mem("b")]);
    expect(api.socialPttTyping).toHaveBeenLastCalledWith(false);
    const input = screen.getByLabelText("caixa");
    input.focus();
    fireEvent.focusIn(input);
    expect(api.socialPttTyping).toHaveBeenLastCalledWith(true);
    fireEvent.blur(window); // Alt+Tab para o jogo: libera PTT global
    expect(api.socialPttTyping).toHaveBeenLastCalledWith(false);
    rerender(<P k={null} />);
    expect(api.socialPttTyping).toHaveBeenLastCalledWith(false);
  });

  it("no_aec_shows_headphone_hint", async () => {
    api.socialAudioDevices.mockResolvedValueOnce({ inputs: [], outputs: [], echoCancel: false });
    await roster([mem("me", null, null), mem("b")]);
    wrap(<VoicePane conv="g" title="Turma" names={{ me: "Eu", b: "Bia" }} onChat={() => {}} />);
    expect(await screen.findByText(t("social.voice.headphones"))).toBeTruthy();
    expect(screen.getByText(t("social.voice.count", { n: 2, max: 8 }))).toBeTruthy();
    expect(screen.getByText("Bia")).toBeTruthy();
  });

  it("tile_shows_vpn_via_and_pane_shows_own_game_art", async () => {
    await roster([
      mem("me", null, null),
      { ...mem("z", "direct", 12), via: "ZeroTier" },
      { ...mem("l", "direct", 3), via: "lan" },
    ]);
    const { container } = wrap(
      <VoicePane conv="g" title="Turma" names={{ me: "Eu", z: "Zé", l: "Léo" }} myGame="Chrono Trigger" onChat={() => {}} />,
    );
    expect(await screen.findByText("ZeroTier · 12 ms")).toBeTruthy();
    expect(screen.getByText(`${t("social.via.lan")} · 3 ms`)).toBeTruthy();
    const myTile = container.querySelector('[data-key="me"]');
    expect(myTile?.querySelector(".bgart")).toBeTruthy();
  });

  it("voice_settings_dialog_in_friends_shows_all_controls_and_friend_volumes", async () => {
    wrap(
      <FriendList
        me={{ nodeId: "me", name: "Eu" }}
        friends={[{ nodeId: "b", name: "Bia", avatar: null, relay: null, state: "friend", lastSeen: null }]}
        presence={{}}
        convs={[]}
        selected={null}
        onOpen={() => {}}
        onAdd={() => {}}
        onNewGroup={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: t("social.voice.settings") }));
    const dlg = await screen.findByRole("dialog", { name: t("social.voice.settings") });
    expect(await within(dlg).findByLabelText(t("social.set.voiceMic"))).toBeTruthy();
    expect(within(dlg).getByLabelText(t("social.set.voiceSpeaker"))).toBeTruthy();
    expect(within(dlg).getByRole("radiogroup", { name: t("social.set.voiceMode") })).toBeTruthy();
    expect(within(dlg).getByRole("checkbox", { name: t("social.set.voiceAec") })).toBeTruthy();
    expect(within(dlg).getByRole("checkbox", { name: t("social.set.voiceNs") })).toBeTruthy();
    expect(within(dlg).getByRole("checkbox", { name: t("social.set.voiceHud") })).toBeTruthy();
    expect(within(dlg).getByText(t("social.set.voiceBoostGroup"))).toBeTruthy();
    expect(within(dlg).getByText(t("social.set.voiceVolumes"))).toBeTruthy();
    expect(within(dlg).getByLabelText(t("social.set.voiceVolumeOf", { name: "Bia" }))).toHaveValue("150");

    fireEvent.click(within(dlg).getByRole("button", { name: t("social.ctx.muteFriend") }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ peerMutes: { b: true } }));
  });

  it("voice_pane_opens_voice_settings_dialog", async () => {
    await roster([mem("me", null, null), mem("b")]);
    wrap(<VoicePane conv="g" title="Turma" names={{ me: "Eu", b: "Bia" }} onChat={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: t("social.voice.settings") }));
    const dlg = await screen.findByRole("dialog", { name: t("social.voice.settings") });
    expect(await within(dlg).findByText(t("social.set.voiceVolumes"))).toBeTruthy();
  });
});
