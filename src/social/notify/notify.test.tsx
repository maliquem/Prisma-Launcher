import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../data/i18n";
import { pushNotice, resetNotices } from "../../data/social/notices";
import type { Notice, SocialEvent } from "../../data/social/types";
import { NotificationCenter } from "./NotificationCenter";
import { noticeFor, type NoticeCtx } from "./rules";

vi.mock("../../data/social/api", () => ({
  socialNotices: vi.fn().mockResolvedValue(undefined),
  socialNoticeOpen: vi.fn().mockResolvedValue(undefined),
}));

const ctx = (over: Partial<NoticeCtx> = {}): NoticeCtx => ({
  settings: {},
  names: { ana: "Ana" },
  groups: {},
  me: "me",
  openConv: null,
  focused: false,
  wasOnline: () => false,
  ...over,
});
const msg: SocialEvent = { type: "message", conv: "c-ana", id: "m1", author: "ana" };
const req: SocialEvent = { type: "friendRequest", nodeId: "bia", name: "Bia" };
const online: SocialEvent = { type: "presence", nodeId: "ana", online: true, status: "online", note: null, game: null, since: null, voice: null };

describe("regras dos avisos", () => {
  it("rules_respect_dnd_and_toggles", () => {
    expect(noticeFor(msg, ctx(), t)?.kind).toBe("message");
    expect(noticeFor(req, ctx(), t)?.kind).toBe("request");
    expect(noticeFor(online, ctx(), t)?.kind).toBe("online");
    // Não perturbe cala tudo.
    for (const e of [msg, req, online]) expect(noticeFor(e, ctx({ settings: { dnd: true } }), t)).toBeNull();
    // Ocupado silencia como o Não perturbe.
    for (const e of [msg, req, online]) expect(noticeFor(e, ctx({ settings: { status: "busy" } }), t)).toBeNull();
    // Cada tipo tem a sua chave.
    expect(noticeFor(msg, ctx({ settings: { notify: { message: false } } }), t)).toBeNull();
    expect(noticeFor(req, ctx({ settings: { notify: { friendRequest: false } } }), t)).toBeNull();
    expect(noticeFor(online, ctx({ settings: { notify: { online: false } } }), t)).toBeNull();
    expect(noticeFor(req, ctx({ settings: { notify: { message: false } } }), t)?.kind).toBe("request");
    // Minha própria mensagem e presença sem estado anterior conhecido não avisam.
    expect(noticeFor({ ...msg, author: "me" } as SocialEvent, ctx(), t)).toBeNull();
    expect(noticeFor(online, ctx({ wasOnline: () => undefined }), t)).toBeNull();
    expect(noticeFor(online, ctx({ wasOnline: () => true }), t)).toBeNull();
  });

  it("no_notice_for_open_conversation", () => {
    expect(noticeFor(msg, ctx({ openConv: "c-ana", focused: true }), t)).toBeNull();
    // Aberta mas sem foco (launcher atrás do jogo): avisa.
    expect(noticeFor(msg, ctx({ openConv: "c-ana", focused: false }), t)).not.toBeNull();
    // Outra conversa aberta: avisa.
    expect(noticeFor(msg, ctx({ openConv: "c-bia", focused: true }), t)).not.toBeNull();
  });
});

describe("centro de avisos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetNotices();
  });
  afterEach(() => vi.useRealTimers());

  it("center_caps_at_three", () => {
    render(<NotificationCenter placement="desk" onOpen={() => {}} />);
    const n = (i: number): Notice => ({
      id: `n${i}`,
      kind: "message",
      title: `Aviso ${i}`,
      body: "",
      avatarOf: "ana",
      avatarName: "Ana",
      target: null,
    });
    act(() => {
      for (let i = 1; i <= 5; i++) pushNotice(n(i));
    });
    const shown = () => screen.queryAllByRole("status").map((e) => e.querySelector("b")?.textContent);
    expect(shown()).toEqual(["Aviso 1", "Aviso 2", "Aviso 3"]);
    act(() => vi.advanceTimersByTime(5000));
    expect(shown()).toEqual(["Aviso 4", "Aviso 5"]);
    act(() => vi.advanceTimersByTime(5000));
    expect(shown()).toEqual([]);
  });

  it("ponteiro em cima segura o aviso", () => {
    const { container } = render(<NotificationCenter placement="desk" onOpen={() => {}} />);
    act(() => {
      pushNotice({ id: "p1", kind: "message", title: "Fica", body: "", avatarOf: "ana", avatarName: "Ana", target: null });
    });
    const stack = container.querySelector(".ntf-stack")!;
    fireEvent.mouseEnter(stack);
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByText("Fica")).toBeInTheDocument();
    fireEvent.mouseLeave(stack);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryAllByRole("status")).toEqual([]);
  });
});
