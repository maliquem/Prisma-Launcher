import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../data/social/api";
import { resetNotices } from "../../data/social/notices";
import { notifyFor, resetFeed, seedPresence } from "./feed";

vi.mock("../../data/social/api", () => ({
  socialSettingsGet: vi.fn().mockResolvedValue({}),
  socialStatus: vi.fn().mockResolvedValue({ enabled: true, nodeId: "me" }),
  socialFriends: vi.fn().mockResolvedValue([{ nodeId: "ana", name: "Ana" }]),
  socialConversations: vi.fn().mockResolvedValue([]),
  socialPresence: vi.fn().mockResolvedValue({}),
  socialMessages: vi.fn().mockResolvedValue([
    [{ id: "m1", conv: "c", author: "ana", text: "oi", at: 1, kind: { type: "text" } }, []],
  ]),
  socialNotice: vi.fn().mockResolvedValue("inApp"),
}));

describe("alimentação dos avisos", () => {
  beforeEach(() => {
    resetFeed();
    resetNotices();
    vi.mocked(api.socialNotice).mockClear();
  });

  it("message_notice_carries_text", async () => {
    await notifyFor(new QueryClient(), { type: "message", conv: "c", id: "m1", author: "ana" });
    expect(api.socialNotice).toHaveBeenCalledWith(expect.objectContaining({ title: "Ana", body: "oi" }));
  });

  it("presence_quiet_until_seeded", async () => {
    const on = { type: "presence", nodeId: "ana", online: true, status: "online", note: null, game: null, since: null, voice: null } as const;
    await notifyFor(new QueryClient(), on);
    expect(api.socialNotice).not.toHaveBeenCalled();
    resetFeed();
    await seedPresence();
    await notifyFor(new QueryClient(), on);
    expect(api.socialNotice).toHaveBeenCalledWith(expect.objectContaining({ kind: "online" }));
  });

  it("busy_set_in_other_window_silences_at_once", async () => {
    const qc = new QueryClient();
    await notifyFor(qc, { type: "message", conv: "c", id: "m1", author: "ana" });
    expect(api.socialNotice).toHaveBeenCalledTimes(1);
    // A janela de Amigos marcou Ocupado: o cache daqui ainda diz Disponível.
    vi.mocked(api.socialSettingsGet).mockResolvedValueOnce({ status: "busy" });
    await notifyFor(qc, { type: "message", conv: "c", id: "m2", author: "ana" });
    expect(api.socialNotice).toHaveBeenCalledTimes(1);
  });
});
