import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ControllersState, PrismaStatus } from "../data/types";

let status: PrismaStatus;
let state: ControllersState;
vi.mock("../data/api", () => ({
  prismaStatus: vi.fn(async () => status),
  prismaControllers: vi.fn(async () => state),
}));

import * as api from "../data/api";
import { setLang } from "../data/i18n";
import { ControllersHud, formatControllerText } from "./ControllersHud";

function mount(active = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ControllersHud active={active} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  status = { installed: true, connected: true, appVersion: "2.0", caps: ["controllers"], protocolMismatch: false };
  state = { pads: [], pad: null };
});

describe("ControllersHud", () => {
  it("formata link USB/BT, bateria quando presente e taxa em Hz", () => {
    expect(
      formatControllerText({
        name: "DualSense",
        link: "bluetooth",
        battery: 67,
        charging: false,
        wired: false,
        rateHz: 250,
        p99Us: 4000,
      }),
    ).toBe("BT · 67% · 250 Hz");
    expect(
      formatControllerText({
        name: "Xbox",
        link: "usb",
        battery: null,
        charging: false,
        wired: true,
        rateHz: 125,
        p99Us: null,
      }),
    ).toBe("USB · 125 Hz");
  });

  it("limita os crachás no cabeçalho a 2 + contador e omite sem cap controllers", async () => {
    state = {
      pads: [
        { name: "Pad 1", link: "bluetooth", battery: 90, charging: true, wired: false, rateHz: 500, p99Us: null },
        { name: "Pad 2", link: "usb", battery: null, charging: false, wired: true, rateHz: 1000, p99Us: null },
        { name: "Pad 3", link: "bluetooth", battery: 33, charging: false, wired: false, rateHz: null, p99Us: null },
      ],
      pad: null,
    };
    mount(true);
    const hud = await screen.findByRole("status", { name: "Controles conectados" });
    expect(hud.textContent).toContain("BT · 90% · 500 Hz");
    expect(hud.textContent).toContain("USB · 1000 Hz");
    expect(hud.textContent).toContain("+1");
    expect(document.querySelectorAll(".pad-chg")).toHaveLength(1);

    status = { ...status, caps: ["options"] };
    mount(true);
    expect(api.prismaControllers).toHaveBeenCalledTimes(1);
  });
});
