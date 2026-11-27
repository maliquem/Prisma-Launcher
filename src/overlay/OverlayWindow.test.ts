import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { keys } from "../data/keys";
import { refreshOnOpen } from "./OverlayWindow";

it("abrir o overlay relê o jogo, o Prisma, o social e as configurações, e deixa o resto", () => {
  const qc = new QueryClient();
  const stale = [
    keys.game(7),
    keys.achievements(7),
    keys.prisma,
    [...keys.prismaOptions, 7],
    keys.social.friends,
    keys.setting("lang"),
  ];
  const fresh = [keys.games, keys.game(8), keys.achievements(8), keys.captures(7), keys.pcgw(7)];
  for (const key of [...stale, ...fresh]) qc.setQueryData(key, 1);

  refreshOnOpen(qc, 7);

  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;
  expect(stale.filter((k) => !invalidated(k))).toEqual([]);
  expect(fresh.filter(invalidated)).toEqual([]);
});
