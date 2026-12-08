import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
}));

import { setLang } from "../../data/i18n";
import { CLOCK_FORMAT_KEY, formatClockTime, parseClockFormat, TvClock } from "./Clock";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TvClock />
    </QueryClientProvider>,
  );
}

describe("TvClock", () => {
  beforeEach(() => {
    store.clear();
    setLang("pt-BR");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats 24h and 12h edge cases cleanly", () => {
    expect(formatClockTime(new Date(2026, 0, 1, 0, 0), "24h")).toBe("00:00");
    expect(formatClockTime(new Date(2026, 0, 1, 9, 5), "24h")).toBe("09:05");
    expect(formatClockTime(new Date(2026, 0, 1, 14, 30), "24h")).toBe("14:30");
    expect(formatClockTime(new Date(2026, 0, 1, 23, 59), "24h")).toBe("23:59");

    expect(formatClockTime(new Date(2026, 0, 1, 0, 0), "12h")).toBe("12:00 AM");
    expect(formatClockTime(new Date(2026, 0, 1, 9, 5), "12h")).toBe("9:05 AM");
    expect(formatClockTime(new Date(2026, 0, 1, 12, 0), "12h")).toBe("12:00 PM");
    expect(formatClockTime(new Date(2026, 0, 1, 13, 5), "12h")).toBe("1:05 PM");
    expect(formatClockTime(new Date(2026, 0, 1, 23, 59), "12h")).toBe("11:59 PM");

    expect(parseClockFormat("12h")).toBe("12h");
    expect(parseClockFormat("24h")).toBe("24h");
    expect(parseClockFormat(null)).toBe("24h");
    expect(parseClockFormat("invalid")).toBe("24h");
  });

  it("renders 24h by default and updates on minute boundary", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 14, 5, 45, 0));
    mount();

    const el = screen.getByLabelText("Hora atual");
    expect(el.tagName).toBe("TIME");
    expect(el).toHaveClass("tv-clock", "mono");
    expect(el).toHaveTextContent("14:05");
    expect(el).toHaveAttribute("datetime", "14:05");

    // 14 seconds later: still 14:05.
    act(() => {
      vi.advanceTimersByTime(14_000);
    });
    expect(el).toHaveTextContent("14:05");

    // 1 second later (minute boundary): updates to 14:06.
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(el).toHaveTextContent("14:06");
    expect(el).toHaveAttribute("datetime", "14:06");
  });

  it("respects fullscreen.clock_format=12h setting", async () => {
    store.set(CLOCK_FORMAT_KEY, "12h");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 5, 10, 15, 7, 10, 0));
    mount();

    await vi.waitFor(() => {
      expect(screen.getByLabelText("Hora atual")).toHaveTextContent("3:07 PM");
    });
  });
});
