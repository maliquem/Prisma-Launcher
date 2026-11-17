import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";

// Barramento de eventos falso, comum às duas "janelas" (cada uma é uma cópia nova do módulo).
type H = (ev: { payload: unknown }) => void;
type G = { __bus: Map<string, Set<H>> };
(globalThis as unknown as G).__bus ??= new Map();
vi.mock("@tauri-apps/api/event", () => {
  const bus = () => (globalThis as unknown as G).__bus;
  return {
    listen: async (name: string, h: H) => {
      if (!bus().has(name)) bus().set(name, new Set());
      bus().get(name)!.add(h);
      return () => bus().get(name)!.delete(h);
    },
    emit: async (name: string, payload?: unknown) => bus().get(name)?.forEach((h) => h({ payload })),
  };
});

async function windowModule() {
  vi.resetModules();
  return import("./events");
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const msg = (conv: string) => ({ type: "message", conv, author: "ana", id: "m", text: "oi", at: 0 }) as never;

afterEach(() => (globalThis as unknown as G).__bus.clear());

test("amigos_mirrors_unread_and_invites_from_main", async () => {
  const qc = new QueryClient();
  const main = await windowModule();
  const friends = await windowModule();
  main.shareSocialState(qc);
  // A principal contou antes de a janela de Amigos abrir.
  main.handleSocialEvent(qc, msg("c1"));
  main.handleSocialEvent(qc, { type: "groupInvite", conv: "g1", name: "Time", from: "ana" } as never);
  friends.mirrorSocialState(qc);
  await settle();
  expect(friends.sharedSnapshot()).toEqual(main.sharedSnapshot());

  // Mesma mensagem chega às duas: só a principal conta, e a cópia segue.
  friends.handleSocialEvent(qc, msg("c1"));
  expect(friends.sharedSnapshot().unread).toEqual({ c1: 1 });
  main.handleSocialEvent(qc, msg("c1"));
  await settle();
  expect(friends.sharedSnapshot().unread).toEqual({ c1: 2 });

  // Responder o convite na janela de Amigos tira da principal também.
  friends.dropGroupInvite("g1");
  await settle();
  expect(main.sharedSnapshot().invites).toEqual([]);
  expect(friends.sharedSnapshot().invites).toEqual([]);

  // A conversa na frente da janela de Amigos zera na principal, e a cópia segue.
  main.setRemoteConversation("c1");
  await settle();
  expect(friends.sharedSnapshot().unread).toEqual({});
});

test("settings_saved_in_one_window_refresh_the_other", async () => {
  const main = await windowModule();
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  main.shareSocialState(qc);
  await settle();
  const bus = await import("./noticeBus");
  bus.send("social-settings-changed");
  await settle();
  expect(spy).toHaveBeenCalled();
});
