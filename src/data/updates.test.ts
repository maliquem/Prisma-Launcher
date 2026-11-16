import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn(async () => {}) }));

import { relaunch } from "@tauri-apps/plugin-process";
import { install } from "./updates";

describe("install", () => {
  it("soma o progresso e reabre no fim", async () => {
    const update = {
      downloadAndInstall: vi.fn(async (cb: (e: unknown) => void) => {
        cb({ event: "Started", data: { contentLength: 10 } });
        cb({ event: "Progress", data: { chunkLength: 4 } });
        cb({ event: "Progress", data: { chunkLength: 6 } });
        cb({ event: "Finished" });
      }),
    };
    const seen: [number, number][] = [];
    await install(update as never, (got, total) => seen.push([got, total]));
    expect(seen.at(-1)).toEqual([10, 10]);
    expect(seen).toContainEqual([4, 10]);
    expect(relaunch).toHaveBeenCalled();
  });
});
