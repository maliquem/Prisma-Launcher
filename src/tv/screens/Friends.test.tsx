import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

const appApi = vi.hoisted(() => ({
  prismaStatus: vi.fn(async () => ({
    installed: true,
    connected: false,
    appVersion: null as string | null,
    caps: [] as string[],
    protocolMismatch: false,
  })),
  prismaFilesStatus: vi.fn(async () => ({ active: true, peers: [] as any[], transfers: [] as any[] })),
  prismaFilesSetActive: vi.fn(async (_active: boolean) => {}),
  prismaFilesDownload: vi.fn(async () => 88),
  prismaFilesCancel: vi.fn(async () => {}),
}));
vi.mock("../../data/api", async (orig) => ({
  ...(await orig<typeof import("../../data/api")>()),
  ...appApi,
}));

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
  socialSettingsGet: vi.fn(async () => ({ name: "Eu", status: "away", note: "" })),
  socialSettingsSet: vi.fn(async () => {}),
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

const onSection = vi.fn();
function mount(initialConv: string | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FocusProvider>
        <Grab />
        <Friends initialConv={initialConv} onBack={vi.fn()} onSection={onSection} />
      </FocusProvider>
    </QueryClientProvider>,
  );
}

const title = () => document.querySelector(".ta-chat .ta-head h2")?.textContent;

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

  test("lb_rb_switch_tab_and_dpad_picks_conversation", async () => {
    mount();
    await waitFor(() => expect(title()).toBe("Ana"));
    act(() => void focus.act("next"));
    expect(onSection).toHaveBeenCalledWith(1);
    act(() => void focus.act("prev"));
    expect(onSection).toHaveBeenCalledWith(-1);
    expect(title()).toBe("Ana");
    act(() => focus.setFocus(document.querySelector<HTMLElement>('[data-conv="c-bia"]')));
    await waitFor(() => expect(title()).toBe("Bia"));
  });

  test("profile_sets_status_and_note_by_pad", async () => {
    mount();
    const me = await screen.findByRole("listitem", { name: "Editar perfil" });
    await waitFor(() => expect(me).toHaveTextContent("Ausente"));
    act(() => focus.setFocus(me));
    act(() => void focus.act("confirm"));
    act(() => focus.setFocus(screen.getByRole("button", { name: "Ocupado" })));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ status: "busy" }));
    // X no recado apaga.
    act(() => focus.setFocus(document.querySelectorAll<HTMLElement>(".tvf-field")[1]));
    act(() => void focus.act("details"));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ note: "" }));
  });

  test("first_focus_is_the_notice_conversation", async () => {
    mount("c-bia");
    await waitFor(() => expect(focus.focused?.dataset.conv).toBe("c-bia"));
    expect(title()).toBe("Bia");
  });

  test("clear_note_hint_only_on_note_field", async () => {
    mount();
    const me = await screen.findByRole("listitem", { name: "Editar perfil" });
    act(() => focus.setFocus(me));
    act(() => void focus.act("confirm"));
    act(() => focus.setFocus(screen.getByRole("button", { name: "Ocupado" })));
    expect(screen.queryByText("Apagar recado")).toBeNull();
    act(() => focus.setFocus(document.querySelector<HTMLElement>("[data-note]")));
    expect(screen.getByText("Apagar recado")).toBeTruthy();
  });

  test("files_mode_downloads_to_default_and_toggles_by_pad", async () => {
    appApi.prismaStatus.mockResolvedValue({
      installed: true,
      connected: true,
      appVersion: "2.5.3",
      caps: ["files"],
      protocolMismatch: false,
    });
    appApi.prismaFilesStatus.mockResolvedValue({
      active: true,
      peers: [
        {
          id: "peer-tv",
          name: "PC da Sala",
          online: true,
          inSession: true,
          role: "Anfitrião",
          route: "direto",
          allowed: true,
          items: [{ id: 9, name: "save-coop.zip", isDir: false, bytes: 4096, fileCount: 1 }],
        },
      ],
      transfers: [
        {
          id: 88,
          peerId: "peer-tv",
          shareId: 9,
          name: "ativo-tv.zip",
          upload: false,
          state: "running",
          doneBytes: 1024,
          totalBytes: 4096,
          rateBps: 512,
          dest: null,
          error: null,
        },
      ],
    });
    mount("files");
    expect(await screen.findByText("save-coop.zip")).toBeInTheDocument();
    act(() => focus.setFocus(screen.getByRole("button", { name: "Desligar arquivos" })));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(appApi.prismaFilesSetActive).toHaveBeenCalledWith(false));

    act(() => focus.setFocus(screen.getByRole("button", { name: "Baixar" })));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(appApi.prismaFilesDownload).toHaveBeenCalledWith("peer-tv", 9, null));

    act(() => focus.setFocus(screen.getByRole("button", { name: "Cancelar" })));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(appApi.prismaFilesCancel).toHaveBeenCalledWith(88));
  });

  test("files_mode_with_social_off_hides_y_hint_and_focuses_when_prisma_arrives", async () => {
    vi.mocked(api.socialStatus).mockResolvedValueOnce({ enabled: false, online: false, nodeId: null, name: "" } as any);
    let resolvePrisma!: (v: any) => void;
    appApi.prismaStatus.mockReturnValueOnce(
      new Promise((r) => {
        resolvePrisma = r;
      }),
    );
    appApi.prismaFilesStatus.mockResolvedValue({ active: true, peers: [], transfers: [] });
    mount("files");
    expect(await screen.findByText("Arquivos P2P")).toBeInTheDocument();
    expect(screen.queryByText("Escolher apelido")).toBeNull();
    act(() => void focus.act("filters"));
    expect(document.querySelector(".tv-kb")).toBeNull();

    await act(async () => {
      resolvePrisma({ installed: true, connected: true, appVersion: "2.5.3", caps: ["files"], protocolMismatch: false });
    });
    await waitFor(() => expect(focus.focused?.dataset.conv).toBe("files"));
    expect(await screen.findByText("Nenhum computador pareado conectado.")).toBeInTheDocument();
  });
});
