import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RaMatch, RaMode } from "../data/types";
import { setLang, t } from "../data/i18n";

let match: RaMatch;
let mode: RaMode | null;

vi.mock("../data/api", () => ({
  raMatch: vi.fn(async () => match),
  raMode: vi.fn(async () => mode),
}));

import * as api from "../data/api";
import RaModeNote from "./RaModeNote";

const matched: RaMatch = {
  state: "matched",
  console: "PlayStation",
  method: "hash",
  game: { id: 7, title: "Sonic", iconUrl: null, achievements: 12, points: 300 },
  candidates: [],
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RaModeNote id={1} />
    </QueryClientProvider>,
  );
}

describe("RaModeNote", () => {
  beforeEach(() => {
    setLang("en");
    match = matched;
    mode = "hardcore";
    vi.clearAllMocks();
  });

  it.each<[RaMode, string]>([
    ["hardcore", "ra.hc.hardcore"],
    ["softcore", "ra.hc.softcore"],
    ["off", "ra.hc.off"],
  ])("shows the %s badge and its explanation", async (m, key) => {
    mode = m;
    show();
    const note = await screen.findByTestId("ra-mode");
    expect(note.querySelector(".ra-mode-badge")?.textContent).toBe(t(key));
    expect(note.textContent).toContain(t(`${key}.hint`));
    expect(note.className).toContain(`is-${m}`);
  });

  it("shows nothing when the emulator is unknown", async () => {
    mode = null;
    show();
    await vi.waitFor(() => expect(api.raMode).toHaveBeenCalled());
    expect(screen.queryByTestId("ra-mode")).toBeNull();
  });

  it("does not even ask when the game has no RetroAchievements set", async () => {
    match = { ...matched, state: "none", game: null };
    show();
    await vi.waitFor(() => expect(api.raMatch).toHaveBeenCalled());
    expect(api.raMode).not.toHaveBeenCalled();
    expect(screen.queryByTestId("ra-mode")).toBeNull();
  });
});
