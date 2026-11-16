import { act, fireEvent, render, screen } from "@testing-library/react";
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
  socialAudioDevices: vi.fn(async () => ({ inputs: [], outputs: [], echoCancel: true })),
  socialInvitePrisma: vi.fn(async () => {}),
}));
vi.mock("../../data/social/api", () => api);

import { usePushToTalk } from "./usePushToTalk";
import { useVoiceLevels } from "./useVoiceLevels";
import { VoicePane } from "./VoicePane";
import { VoiceTile } from "./VoiceTile";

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

  it("push_to_talk_toggles_mute", async () => {
    function P() {
      usePushToTalk("KeyV");
      return <input aria-label="caixa" />;
    }
    render(<P />);
    fireEvent.keyDown(window, { code: "KeyV" });
    expect(api.socialVoiceMute).not.toHaveBeenCalled(); // fora da chamada, nada
    await roster([mem("me", null, null), mem("b")]);
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(true); // começa mudo
    fireEvent.keyDown(window, { code: "KeyV" });
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(false);
    const n = api.socialVoiceMute.mock.calls.length;
    fireEvent.keyDown(window, { code: "KeyV", repeat: true });
    fireEvent.keyDown(window, { code: "KeyB" });
    expect(api.socialVoiceMute.mock.calls.length).toBe(n);
    fireEvent.keyUp(window, { code: "KeyV" });
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(screen.getByLabelText("caixa"), { code: "KeyV" }); // digitando: não abre o microfone
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(true);
  });

  it("push_to_talk_closes_on_blur_and_reopens_when_turned_off", async () => {
    function P({ k }: { k: string | null }) {
      usePushToTalk(k);
      return null;
    }
    const { rerender } = render(<P k="KeyV" />);
    await roster([mem("me", null, null), mem("b")]);
    fireEvent.keyDown(window, { code: "KeyV" });
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(false);
    fireEvent.blur(window); // Alt+Tab para o jogo com a tecla apertada
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(true);
    rerender(<P k={null} />); // tirou o aperte-para-falar no meio da chamada
    expect(api.socialVoiceMute).toHaveBeenLastCalledWith(false);
  });

  it("no_aec_shows_headphone_hint", async () => {
    api.socialAudioDevices.mockResolvedValueOnce({ inputs: [], outputs: [], echoCancel: false });
    await roster([mem("me", null, null), mem("b")]);
    wrap(<VoicePane conv="g" title="Turma" names={{ me: "Eu", b: "Bia" }} onChat={() => {}} />);
    expect(await screen.findByText(t("social.voice.headphones"))).toBeTruthy();
    expect(screen.getByText(t("social.voice.count", { n: 2, max: 8 }))).toBeTruthy();
    expect(screen.getByText("Bia")).toBeTruthy();
  });
});
