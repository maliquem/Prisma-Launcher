import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang, t } from "../data/i18n";
import type { PresenceView, SocialSettings } from "../data/social/types";

const api = vi.hoisted(() => ({
  socialStatus: vi.fn(async () => ({ enabled: true, nodeId: "me", name: "Jael" })),
  socialSettingsGet: vi.fn(async (): Promise<SocialSettings> => ({ name: "Jael", status: "online", note: "", avatar: "" })),
  socialSettingsSet: vi.fn(async () => {}),
}));
vi.mock("../data/social/api", () => api);
const photo = vi.hoisted(() => ({ toAvatarPng: vi.fn(async () => "iVBORw0KGgo=") }));
vi.mock("./photo", async (orig) => ({ ...(await orig<typeof import("./photo")>()), ...photo }));

import { centerSquare } from "./photo";
import { dotOf, myDot, statusText } from "./presence";
import { ProfileEditor } from "./ProfileEditor";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const pres = (p: Partial<PresenceView>): PresenceView => ({
  online: true,
  status: "online",
  note: null,
  game: null,
  since: null,
  voice: null,
  ...p,
});

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
});
afterEach(() => setLang("en"));

describe("status", () => {
  it("dot_follows_status_game_and_offline", () => {
    expect(dotOf(undefined)).toBe("off");
    expect(dotOf(pres({ online: false, status: "busy" }))).toBe("off");
    expect(dotOf(pres({ game: "Hades", status: "away" }))).toBe("game");
    expect(dotOf(pres({ status: "away" }))).toBe("away");
    expect(dotOf(pres({ status: "busy" }))).toBe("busy");
    expect(dotOf(pres({}))).toBe("on");
    expect(myDot("invisible")).toBe("off");
  });

  it("status_text_shows_note", () => {
    expect(statusText(pres({ status: "busy", note: "em reunião" }), "No launcher", t)).toBe("Ocupado · em reunião");
    expect(statusText(pres({ game: "Hades" }), "No launcher", t)).toBe("Jogando Hades");
    expect(statusText(pres({}), "No launcher", t)).toBe("No launcher");
  });

  it("photo_crop_is_center_square", () => {
    expect(centerSquare(400, 200)).toEqual({ sx: 100, sy: 0, side: 200 });
    expect(centerSquare(120, 300)).toEqual({ sx: 0, sy: 90, side: 120 });
  });
});

describe("editor de perfil", () => {
  it("status_click_saves", async () => {
    wrap(<ProfileEditor />);
    fireEvent.click(await screen.findByRole("radio", { name: "Ocupado" }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ status: "busy" }));
  });

  it("name_and_note_save_on_submit", async () => {
    const done = vi.fn();
    wrap(<ProfileEditor onDone={done} />);
    const name = await screen.findByLabelText("Apelido");
    await waitFor(() => expect((name as HTMLInputElement).value).toBe("Jael"));
    fireEvent.change(name, { target: { value: "  Jael B " } });
    fireEvent.change(screen.getByLabelText("Recado"), { target: { value: "já volto" } });
    expect(api.socialSettingsSet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ name: "Jael B", note: "já volto" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
  });

  it("empty_name_is_not_saved", async () => {
    wrap(<ProfileEditor />);
    const name = await screen.findByLabelText("Apelido");
    await waitFor(() => expect((name as HTMLInputElement).value).toBe("Jael"));
    fireEvent.change(name, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect((name as HTMLInputElement).value).toBe("Jael"));
    expect(api.socialSettingsSet).not.toHaveBeenCalled();
  });

  it("photo_pick_saves_png", async () => {
    wrap(<ProfileEditor />);
    const input = await screen.findByLabelText("Escolher foto", { selector: "input" });
    fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ avatar: "iVBORw0KGgo=" }));
  });

  it("bad_photo_shows_error", async () => {
    photo.toAvatarPng.mockRejectedValueOnce(new Error("too big"));
    wrap(<ProfileEditor />);
    const input = await screen.findByLabelText("Escolher foto", { selector: "input" });
    fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Não deu para usar essa imagem");
    expect(api.socialSettingsSet).not.toHaveBeenCalled();
  });

  it("remove_photo_only_with_photo", async () => {
    api.socialSettingsGet.mockResolvedValueOnce({ name: "Jael", status: "away", note: "", avatar: "iVBORw0KGgo=" });
    wrap(<ProfileEditor />);
    fireEvent.click(await screen.findByRole("button", { name: "Tirar foto" }));
    await waitFor(() => expect(api.socialSettingsSet).toHaveBeenCalledWith({ avatar: "" }));
  });
});
