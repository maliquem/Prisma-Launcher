import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleSocialEvent, resetSocialState, setRemoteConversation, setSelf, useUnread } from "../../data/social/events";
import { convFromHash } from "./FriendsWindow";
import type { Conversation, Friend, PresenceView } from "../../data/social/types";

const api = vi.hoisted(() => ({
  socialStatus: vi.fn(),
  socialEnable: vi.fn(),
  socialFriends: vi.fn(),
  socialPresence: vi.fn(),
  socialConversations: vi.fn(),
  socialMyCode: vi.fn(),
  socialAdd: vi.fn(),
  socialAnswer: vi.fn(),
  socialAnswerGroup: vi.fn(),
  socialMessages: vi.fn(),
  socialSend: vi.fn(),
  socialTyping: vi.fn(),
  socialInvitePrisma: vi.fn(),
  socialOpenInvite: vi.fn(),
  socialCreateGroup: vi.fn(),
  socialVoiceJoin: vi.fn(async () => {}),
  socialVoiceLeave: vi.fn(async () => {}),
  socialVoiceMute: vi.fn(async () => {}),
  socialVoiceDeafen: vi.fn(async () => {}),
  socialAudioDevices: vi.fn(async () => ({ inputs: [], outputs: [], echoCancel: true })),
  socialSettingsGet: vi.fn(async () => ({ status: "busy", note: "em reunião" })),
  socialSettingsSet: vi.fn(async () => {}),
  socialOpenFriends: vi.fn(async () => {}),
  socialReconnect: vi.fn(async () => true),
  socialInviteGroup: vi.fn(async () => {}),
  socialRemoveFromGroup: vi.fn(async (_conv?: string, _node?: string) => {}),
  socialPeerAddrs: vi.fn(async (): Promise<string[]> => []),
  socialSetPeerAddrs: vi.fn(async () => {}),
  socialRemove: vi.fn(async () => {}),
  socialBlock: vi.fn(async () => {}),
  socialLeaveGroup: vi.fn(async () => {}),
}));
const prismaState = vi.hoisted(() => ({
  status: { installed: false, connected: false, appVersion: null as string | null, caps: [] as string[], protocolMismatch: false },
}));
const appApi = vi.hoisted(() => ({
  prismaFilesStatus: vi.fn(async () => ({ active: true, peers: [], transfers: [] })),
  prismaFilesSetActive: vi.fn(async () => {}),
  prismaFilesAdd: vi.fn(async () => {}),
  prismaFilesRemove: vi.fn(async () => {}),
  prismaFilesDownload: vi.fn(async () => 1),
  prismaFilesCancel: vi.fn(async () => {}),
  pickFiles: vi.fn(async () => []),
  pickFolders: vi.fn(async () => []),
  pickFolder: vi.fn(async () => null),
  prismaOpenPage: vi.fn(async () => {}),
}));
vi.mock("../../data/api", async (orig) => ({
  ...(await orig<typeof import("../../data/api")>()),
  ...appApi,
}));
vi.mock("../../data/social/api", () => api);
vi.mock("../../data/queries", () => ({
  usePrisma: () => ({ data: prismaState.status }),
  useSetting: (_k: string, def: string) => ({ value: def }),
  useSetSetting: () => ({ mutate: () => {} }),
  useGames: () => ({ data: [] }),
}));

import FriendsPage from "./FriendsPage";
import { FriendsNavButton } from "./FriendsNav";
import { AddFriend } from "../../social/AddFriend";
import { requestOpen } from "../../data/social/notices";

const friend = (nodeId: string, name: string, lastSeen: number | null = null): Friend => ({
  nodeId,
  name,
  avatar: null,
  relay: null,
  state: "friend",
  lastSeen,
});
const on = (game: string | null = null): PresenceView => ({ online: true, status: "online", note: null, game, since: null, voice: null });
const direct = (id: string, peer: string): Conversation => ({
  id,
  kind: "direct",
  name: "",
  owner: null,
  members: ["me", peer],
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSocialState();
  prismaState.status = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
  appApi.prismaFilesStatus.mockResolvedValue({ active: true, peers: [], transfers: [] });
  api.socialStatus.mockResolvedValue({
    enabled: true,
    online: true,
    nodeId: "me",
    name: "Jael",
    maxGroup: 8,
    myGame: null,
    localOnly: false,
    localAddrs: ["10.254.0.10:51234"],
  });
  api.socialFriends.mockResolvedValue([
    friend("ana", "Ana"),
    friend("bia", "Bia", 100),
    friend("leo", "Leo"),
  ]);
  api.socialPresence.mockResolvedValue({ ana: on("Hades"), leo: on() });
  api.socialConversations.mockResolvedValue([direct("c-ana", "ana"), direct("c-bia", "bia"), direct("c-leo", "leo")]);
  api.socialMessages.mockResolvedValue([]);
  api.socialMyCode.mockResolvedValue({
    code: "K7QM-2XR4",
    expiresAt: Date.now() / 1000 + 1800,
    link: "prisma-launcher://add/abc",
    qrSvg: "<svg></svg>",
  });
  api.socialAdd.mockResolvedValue(undefined);
  api.socialEnable.mockResolvedValue(undefined);
});

describe("página Amigos", () => {
  it("friends_grouped_by_presence", async () => {
    wrap(<FriendsPage />);
    // Quem está jogando ganha a seção de cima (Vitrine); online e offline seguem abaixo.
    const playing = await screen.findByRole("group", { name: /playing now/i });
    const online = screen.getByRole("group", { name: /^online$/i });
    const offline = screen.getByRole("group", { name: /offline/i });
    expect(within(playing).getByText("Ana")).toBeTruthy();
    expect(within(playing).getByText(/Hades/)).toBeTruthy();
    expect(within(online).getByText("Leo")).toBeTruthy();
    expect(within(online).queryByText("Ana")).toBeNull();
    expect(within(offline).getByText("Bia")).toBeTruthy();
    expect(within(offline).queryByText("Ana")).toBeNull();
  });

  it("my_card_shows_status_and_opens_profile", async () => {
    wrap(<FriendsPage />);
    const card = await screen.findByRole("button", { name: /profile/i });
    await waitFor(() => expect(card.textContent).toMatch(/em reunião/));
    fireEvent.click(card);
    expect(await screen.findByRole("radiogroup")).toBeTruthy();
  });

  it("add_friend_accepts_code_or_link", async () => {
    wrap(<AddFriend />);
    expect(await screen.findByText("K7QM-2XR4")).toBeTruthy();
    const box = screen.getByRole("textbox", { name: /code or link/i });
    for (const input of ["AB12-CD34", "prisma-launcher://add/xyz"]) {
      fireEvent.change(box, { target: { value: `  ${input} ` } });
      fireEvent.click(screen.getByRole("button", { name: /^add$/i }));
      await waitFor(() => expect(api.socialAdd).toHaveBeenLastCalledWith(input));
    }
    expect(api.socialAdd).toHaveBeenCalledTimes(2);
  });

  it("friend_link_opens_add_filled_and_waits_for_click", async () => {
    wrap(<FriendsPage />);
    await screen.findByText("Ana");
    const link = "prisma-launcher://amigo/abc?nome=Bia";
    act(() => requestOpen({ kind: "add", link }));
    const box = await screen.findByRole("textbox", { name: /code or link/i });
    expect((box as HTMLInputElement).value).toBe(link);
    expect(api.socialAdd).not.toHaveBeenCalled();
    fireEvent.click(within(box.closest(".addf") as HTMLElement).getByRole("button", { name: /^add$/i }));
    await waitFor(() => expect(api.socialAdd).toHaveBeenCalledWith(link));
  });

  it("block_friend_asks_then_closes_conversation", async () => {
    wrap(<FriendsPage />);
    fireEvent.click(await screen.findByText("Ana"));
    fireEvent.click(await screen.findByRole("button", { name: "More options" }));
    expect(screen.getByRole("menuitem", { name: "Remove friend" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Block" }));
    const dialog = await screen.findByRole("dialog", { name: "Block Ana?" });
    expect(api.socialBlock).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(api.socialBlock).toHaveBeenCalledWith("ana"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "More options" })).toBeNull());
  });

  it("group_offers_only_leave", async () => {
    api.socialConversations.mockResolvedValue([
      { id: "g1", kind: "group", name: "Turma", owner: "ana", members: ["me", "ana", "leo"] },
    ]);
    wrap(<FriendsPage />);
    fireEvent.click(await screen.findByText("Turma"));
    fireEvent.click(await screen.findByRole("button", { name: "More options" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Leave group"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave group" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave Turma?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Leave group" }));
    await waitFor(() => expect(api.socialLeaveGroup).toHaveBeenCalledWith("g1"));
  });

  it("first_run_asks_name", async () => {
    api.socialStatus.mockResolvedValue({ enabled: false, nodeId: null, name: "" });
    wrap(<FriendsPage />);
    const name = await screen.findByRole("textbox", { name: /nickname/i });
    expect(screen.getByText(/relay/i)).toBeTruthy();
    expect(api.socialFriends).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "Jael" } });
    fireEvent.click(screen.getByRole("button", { name: /turn on social/i }));
    await waitFor(() => expect(api.socialEnable).toHaveBeenCalledWith("Jael"));
  });

  it("topbar_shows_unread", () => {
    const qc = new QueryClient();
    setSelf("me");
    render(<FriendsNavButton onClick={() => {}} />);
    expect(screen.getByRole("button", { name: /friends/i }).textContent).not.toMatch(/\d/);
    handleSocialEvent(qc, { type: "message", conv: "c-ana", id: "m1", author: "ana" });
    handleSocialEvent(qc, { type: "message", conv: "c-bia", id: "m2", author: "bia" });
    // A minha não conta.
    handleSocialEvent(qc, { type: "message", conv: "c-bia", id: "m3", author: "me" });
    return waitFor(() =>
      expect(screen.getByRole("button", { name: /friends/i }).textContent).toMatch(/2/),
    );
  });

  it("remote_open_conversation_is_not_unread", () => {
    const qc = new QueryClient();
    setSelf("me");
    let seen: Record<string, number> = {};
    function Probe() {
      seen = useUnread();
      return null;
    }
    render(<Probe />);
    act(() => handleSocialEvent(qc, { type: "message", conv: "c-ana", id: "m1", author: "ana" }));
    expect(seen["c-ana"]).toBe(1);
    // A janela de Amigos abriu essa conversa: zera e as próximas não contam.
    act(() => setRemoteConversation("c-ana"));
    act(() => handleSocialEvent(qc, { type: "message", conv: "c-ana", id: "m2", author: "ana" }));
    expect(seen["c-ana"]).toBeUndefined();
    act(() => setRemoteConversation(null));
    act(() => handleSocialEvent(qc, { type: "message", conv: "c-ana", id: "m3", author: "ana" }));
    expect(seen["c-ana"]).toBe(1);
  });

  it("friends_window_reads_conv_from_hash", () => {
    expect(convFromHash("#conv=abc-12")).toBe("abc-12");
    expect(convFromHash("")).toBeNull();
    expect(convFromHash("#conv=<script>")).toBeNull();
    expect(convFromHash("#conv=" + "a".repeat(129))).toBeNull();
  });

  it("offline_net_banner_shows_and_retries", async () => {
    const { qc } = wrap(<FriendsPage />);
    await screen.findByText("Ana");
    act(() => handleSocialEvent(qc, { type: "netStatus", online: false }));
    expect(await screen.findByText("No connection to the social network.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try now" }));
    await waitFor(() => expect(api.socialReconnect).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText("No connection to the social network.")).toBeNull());
  });

  it("group_members_dialog_invites_and_owner_removes", async () => {
    api.socialConversations.mockResolvedValue([
      { id: "g1", kind: "group", name: "Turma", owner: "me", members: ["me", "ana"] },
    ]);
    wrap(<FriendsPage />);
    fireEvent.click(await screen.findByText("Turma"));
    fireEvent.click(await screen.findByRole("button", { name: "Members (2)" }));
    const dialog = await screen.findByRole("dialog", { name: "Turma members" });
    expect(within(dialog).getByText("Owner")).toBeTruthy();
    // Convidar Bia e Leo (ainda fora do grupo).
    const inviteBtns = within(dialog).getAllByRole("button", { name: "Invite" });
    fireEvent.click(inviteBtns[0]);
    await waitFor(() => expect(api.socialInviteGroup).toHaveBeenCalledWith("g1", "bia"));
    // Remover Ana (como dono): pede confirmação antes.
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove Ana from group" }));
    const confirm = await screen.findByRole("dialog", { name: "Remove from group?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.socialRemoveFromGroup).toHaveBeenCalledWith("g1", "ana"));
  });

  it("dm_shows_via_and_saves_peer_addrs", async () => {
    api.socialPresence.mockResolvedValue({
      ana: { ...on("Hades"), via: "ZeroTier" },
      leo: on(),
    });
    api.socialPeerAddrs.mockResolvedValue(["10.254.0.9:5000"]);
    wrap(<FriendsPage />);
    expect((await screen.findAllByText(/Via: ZeroTier/)).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByText("Ana"));
    fireEvent.click(await screen.findByRole("button", { name: "More options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Direct addresses (IP)" }));
    const dialog = await screen.findByRole("dialog", { name: "Ana's addresses" });
    const box = within(dialog).getByRole("textbox");
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("10.254.0.9:5000"));
    fireEvent.change(box, { target: { value: "10.254.0.12:51234\n192.168.1.50:51234" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.socialSetPeerAddrs).toHaveBeenCalledWith("ana", ["10.254.0.12:51234", "192.168.1.50:51234"]),
    );
  });

  it("disabled_social_does_not_latch_offline_and_seeds_once_enabled", async () => {
    api.socialStatus.mockResolvedValue({ enabled: false, online: false, nodeId: null, name: "" });
    const { qc } = wrap(<FriendsPage />);
    expect(await screen.findByText("Play together with your friends")).toBeTruthy();
    expect(screen.queryByText("No connection to the social network.")).toBeNull();
    // Mesmo depois de ficar habilitado e offline, o banner aparece corretamente.
    api.socialStatus.mockResolvedValue({ enabled: true, online: false, nodeId: "me", name: "Eu" });
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ["social", "status"] });
    });
    expect(await screen.findByText("No connection to the social network.")).toBeTruthy();
  });

  it("group_members_reinvite_clears_when_removed", async () => {
    let convs = [{ id: "g1", kind: "group" as const, name: "Turma", owner: "me", members: ["me", "ana"] }];
    api.socialConversations.mockImplementation(async () => convs);
    api.socialRemoveFromGroup.mockImplementation(async (_conv?: string, node?: string) => {
      convs = [{ ...convs[0], members: convs[0].members.filter((m) => m !== node) }];
    });
    const { qc } = wrap(<FriendsPage />);
    fireEvent.click(await screen.findByText("Turma"));
    fireEvent.click(await screen.findByRole("button", { name: "Members (2)" }));
    const dialog = await screen.findByRole("dialog", { name: "Turma members" });
    // Convida Bia, depois Bia entra no grupo e é removida: pode ser convidada de novo (não fica presa em "Convidado").
    const [biaInvite] = within(dialog).getAllByRole("button", { name: "Invite" });
    fireEvent.click(biaInvite);
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Invited" })).toBeTruthy());
    convs = [{ ...convs[0], members: ["me", "ana", "bia"] }];
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ["social", "conversations"] });
    });
    const removeBia = await within(dialog).findByRole("button", { name: "Remove Bia from group" });
    fireEvent.click(removeBia);
    const confirm = await screen.findByRole("dialog", { name: "Remove from group?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(dialog).queryByRole("button", { name: "Invited" })).toBeNull());
    expect(within(dialog).getAllByRole("button", { name: "Invite" }).length).toBeGreaterThanOrEqual(1);
  });

  it("opens_prisma_files_panel_with_files_cap_even_when_social_disabled", async () => {
    prismaState.status = { installed: true, connected: true, appVersion: "2.5.3", caps: ["files"], protocolMismatch: false };
    api.socialStatus.mockResolvedValue({ enabled: false, online: false, nodeId: null, name: "" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <FriendsPage />
      </QueryClientProvider>,
    );
    const openBtn = await screen.findByRole("button", { name: "P2P Files" });
    fireEvent.click(openBtn);
    expect(await screen.findByTestId("prisma-files-panel")).toBeInTheDocument();

    prismaState.status = { installed: true, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    rerender(
      <QueryClientProvider client={qc}>
        <FriendsPage />
      </QueryClientProvider>,
    );
    const backBtn = await screen.findByRole("button", { name: "Back" });
    fireEvent.click(backBtn);
    expect(await screen.findByText("Play together with your friends")).toBeInTheDocument();
  });
});
