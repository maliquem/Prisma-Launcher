import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/social/api", () => ({
  socialStatus: vi.fn(async () => ({ enabled: true, nodeId: "me", name: "Eu" })),
  socialFriends: vi.fn(async () => [
    { nodeId: "ana", name: "Ana", state: "friend", lastSeen: null },
    { nodeId: "bia", name: "Bia", state: "friend", lastSeen: null },
  ]),
  socialPresence: vi.fn(async () => ({})),
  socialConversations: vi.fn(async () => [
    { id: "c-ana", kind: "direct", name: "", owner: null, members: ["me", "ana"] },
    { id: "c-bia", kind: "direct", name: "", owner: null, members: ["me", "bia"] },
  ]),
  socialMessages: vi.fn(async () => []),
  socialSend: vi.fn(async () => ({})),
  socialMyCode: vi.fn(async () => ({ code: "ABCD-1234", link: "x", qrSvg: "", expiresAt: 0 })),
  socialSettingsGet: vi.fn(async () => ({})),
}));

import * as api from "../../data/social/api";
import { setLang } from "../../data/i18n";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { Friends } from "./Friends";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FocusProvider>
        <Grab />
        <Friends onBack={vi.fn()} />
      </FocusProvider>
    </QueryClientProvider>,
  );
}

const title = () => document.querySelector(".tvf-head h1")?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("Amigos (tela cheia)", () => {
  test("quick_reply_sends", async () => {
    mount();
    await waitFor(() => expect(title()).toBe("Ana"));
    fireEvent.click(screen.getByRole("button", { name: "Bora!" }));
    await waitFor(() => expect(api.socialSend).toHaveBeenCalledWith("c-ana", "Bora!"));
  });

  test("y_opens_keyboard", async () => {
    mount();
    await waitFor(() => expect(title()).toBe("Ana"));
    expect(document.querySelector(".tv-kb")).toBeNull();
    act(() => void focus.act("filters"));
    expect(document.querySelector(".tv-kb")).not.toBeNull();
  });

  test("lb_rb_switch_conversation", async () => {
    mount();
    await waitFor(() => expect(title()).toBe("Ana"));
    act(() => void focus.act("next"));
    expect(title()).toBe("Bia");
    act(() => void focus.act("prev"));
    expect(title()).toBe("Ana");
  });
});
