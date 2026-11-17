import { act, renderHook } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement } from "react";
import { handleSocialEvent, resetTypers, useTypers } from "./events";
import { pickRoot, NoticeWindow, VoiceHudWindow } from "../../windows";
import { OverlayWindow } from "../../overlay/OverlayWindow";
import App from "../../App";
import type { SocialEvent } from "./types";

function invalidated(e: SocialEvent): unknown[][] {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  handleSocialEvent(qc, e);
  return spy.mock.calls.map((c) => [...(c[0]?.queryKey as unknown[])]);
}

describe("escrevendo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetTypers();
  });
  afterEach(() => vi.useRealTimers());

  it("typing_expires_after_5s", () => {
    const qc = new QueryClient();
    const { result } = renderHook(() => useTypers("c1"));
    act(() => handleSocialEvent(qc, { type: "typing", conv: "c1", nodeId: "ana" }));
    expect(result.current).toEqual(["ana"]);
    act(() => vi.advanceTimersByTime(4900));
    expect(result.current).toEqual(["ana"]);
    // Um sinal novo renova o prazo.
    act(() => handleSocialEvent(qc, { type: "typing", conv: "c1", nodeId: "ana" }));
    act(() => vi.advanceTimersByTime(4900));
    expect(result.current).toEqual(["ana"]);
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toEqual([]);
  });

  it("message_clears_typer", () => {
    const qc = new QueryClient();
    const { result } = renderHook(() => useTypers("c1"));
    act(() => {
      handleSocialEvent(qc, { type: "typing", conv: "c1", nodeId: "ana" });
      handleSocialEvent(qc, { type: "typing", conv: "c1", nodeId: "bia" });
      handleSocialEvent(qc, { type: "typing", conv: "c2", nodeId: "ana" });
    });
    expect(result.current).toEqual(["ana", "bia"]);
    act(() => handleSocialEvent(qc, { type: "message", conv: "c1", id: "m", author: "ana" }));
    expect(result.current).toEqual(["bia"]);
  });
});

describe("handleSocialEvent", () => {
  beforeEach(resetTypers);

  it("social_event_invalidates_messages", () => {
    expect(invalidated({ type: "message", conv: "c1", id: "m", author: "ana" })).toEqual([
      ["social", "messages", "c1"],
      ["social", "conversations"],
    ]);
    expect(invalidated({ type: "delivery", id: "m", peer: "ana", state: "delivered" })).toEqual([
      ["social", "messages"],
    ]);
    expect(invalidated({ type: "inviteReady", conv: "c1", msgId: "m" })).toEqual([
      ["social", "messages", "c1"],
    ]);
  });

  it.each<[SocialEvent, unknown[][]]>([
    [{ type: "friendsChanged" }, [["social", "friends"], ["social", "conversations"]]],
    [{ type: "friendRequest", nodeId: "n", name: "Ana" }, [["social", "friends"]]],
    [
      { type: "presence", nodeId: "n", online: true, status: "online", note: null, game: null, since: null, voice: null },
      [["social", "presence"]],
    ],
    [{ type: "conversationsChanged" }, [["social", "conversations"]]],
    [{ type: "typing", conv: "c", nodeId: "n" }, []],
    [{ type: "error", code: "x" }, []],
  ])("%j", (e, expected) => {
    expect(invalidated(e)).toEqual(expected);
  });
});

describe("janelas", () => {
  it("pickRoot_by_label", () => {
    const root = (label: string) => {
      const el = pickRoot(label);
      expect(isValidElement(el)).toBe(true);
      return el.type;
    };
    expect(root("main")).toBe(App);
    expect(root("avisos")).toBe(NoticeWindow);
    expect(root("hud-voz")).toBe(VoiceHudWindow);
    expect(root("overlay")).toBe(OverlayWindow);
    expect(root("qualquer")).toBe(App);
  });
});
