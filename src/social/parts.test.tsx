import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLang, t } from "../data/i18n";
import type { Message, MessageRow } from "../data/social/types";
import { InviteCard } from "./InviteCard";
import { buildRows, MessageView } from "./MessageList";
import { typingText } from "./Typing";

const msg = (id: string, author: string, at: number, text = id): Message => ({
  id,
  conv: "c",
  author,
  text,
  at,
  kind: { type: "text" },
});

beforeEach(() => setLang("pt-BR"));
afterEach(() => setLang("en"));

describe("escrevendo", () => {
  it("typing_text_rules", () => {
    expect(typingText([], t)).toBe("");
    expect(typingText(["Ana"], t)).toBe("Ana está escrevendo");
    expect(typingText(["Ana", "Léo"], t)).toBe("Ana e Léo estão escrevendo");
    expect(typingText(["Ana", "Léo", "Rafa"], t)).toBe("Ana, Léo e Rafa estão escrevendo");
    expect(typingText(["Ana", "Léo", "Rafa", "Bia"], t)).toBe("Várias pessoas estão escrevendo");
  });
});

describe("mensagens", () => {
  it("consecutive_messages_group", () => {
    const day = 1_800_000_000;
    const rows: MessageRow[] = [
      [msg("1", "ana", day), []],
      [msg("2", "ana", day + 10), []],
      [msg("3", "eu", day + 20), [["ana", "sent"]]],
      [msg("4", "ana", day + 30), []],
      [msg("5", "ana", day + 86_400 * 2), []],
    ];
    const items = buildRows(rows, "eu");
    const shape = items.map((i) => (i.kind !== "msg" ? i.kind : `${i.row[0].id}${i.cont ? "+" : ""}${i.mine ? "m" : ""}`));
    // Dia novo quebra o grupo mesmo com o mesmo autor.
    expect(shape).toEqual(["day", "1", "2+", "3m", "4", "day", "5"]);
  });

  it("queued_state_shows_label", () => {
    const rows: MessageRow[] = [[msg("1", "eu", 1_800_000_000, "oi"), [["bia", "queued"]]]];
    render(<MessageView rows={rows} me="eu" names={{ bia: "Bia" }} size="desk" prismaInstalled />);
    expect(screen.getByText("Na fila · sai quando Bia entrar")).toBeInTheDocument();
  });
});

describe("convite", () => {
  const invite = (link: string): Message => ({
    ...msg("i", "ana", 1_800_000_000, ""),
    kind: { type: "invite", link, game: "Hades II" },
  });

  it("invite_card_hides_actions_without_prisma", () => {
    const { rerender } = render(<InviteCard msg={invite("prisma://x")} from="Ana" prismaInstalled />);
    expect(screen.getByRole("button", { name: "Assistir" })).toBeInTheDocument();
    rerender(
      <InviteCard
        msg={{ ...invite("prisma://x"), kind: { type: "invite", link: "prisma://x", game: "Hades II", mode: "play" } }}
        from="Ana"
        prismaInstalled
      />,
    );
    expect(screen.getByRole("button", { name: "Entrar para jogar" })).toBeInTheDocument();
    rerender(<InviteCard msg={invite("prisma://x")} from="Ana" prismaInstalled={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Prisma não instalado")).toBeInTheDocument();
    rerender(<InviteCard msg={invite("")} from="Ana" prismaInstalled />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Preparando convite…")).toBeInTheDocument();
  });
});
