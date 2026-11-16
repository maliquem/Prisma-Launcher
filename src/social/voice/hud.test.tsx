import { act, render } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { handleSocialEvent } from "../../data/social/events";
import { resetVoice } from "../../data/social/voice";

vi.mock("../../data/social/api", () => ({}));
import { VoiceHud } from "./VoiceHud";

const qc = new QueryClient();
beforeEach(() => resetVoice());

it("hud_lights_speaker", () => {
  const { container } = render(<VoiceHud names={{ me: "Eu", b: "Bia" }} />);
  expect(container.querySelector(".vhud")).toBeNull(); // fora da chamada, nada
  act(() =>
    handleSocialEvent(qc, {
      type: "voiceRoster",
      conv: "g",
      members: [
        { nodeId: "me", muted: false, path: null, rttMs: null },
        { nodeId: "b", muted: true, path: "direct", rttMs: 20 },
      ],
    }),
  );
  const dots = container.querySelectorAll<HTMLElement>(".vhud .hd");
  expect(dots.length).toBe(2);
  expect(dots[1].querySelector(".vmute")).not.toBeNull();
  act(() => handleSocialEvent(qc, { type: "voiceLevels", levels: [{ nodeId: "me", level: 0.8 }] }));
  expect(dots[0].hasAttribute("data-speaking")).toBe(true);
  expect(dots[1].hasAttribute("data-speaking")).toBe(false);
  expect(dots[0].textContent).toContain("Eu");
});
