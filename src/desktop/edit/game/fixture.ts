import type { FieldValue, GameEdit } from "../../../data/types";

const fv = <T,>(source: T | null = null, edited: T | null = null): FieldValue<T> => ({ source, edited });

/** Um `GameEdit` de teste: Steam, nome editado, gênero da fonte. */
export function makeEdit(p: Partial<GameEdit> = {}): GameEdit {
  return {
    general: {
      name: fv("Hollow Tide", "Hollow Tide Ed."),
      sortName: fv(),
      releaseDate: fv("2021-04-18"),
      description: fv("<p>Da loja</p>"),
      terms: { genres: fv(["RPG"]), platform: fv(["PC"]) },
      userScore: fv(),
      criticScore: fv(91),
      criticSource: "metacritic",
      communityScore: fv(82),
      tags: ["rpg"],
      collections: [],
    },
    advanced: {
      lastPlayed: fv(),
      playtimeSecs: fv(0),
      sessionCount: fv(0),
      version: fv(),
      manual: fv(),
      notes: fv(),
      addedAt: fv(1700000000),
      modifiedAt: null,
      hidden: false,
      favorite: false,
      hdr: false,
      id: 1,
      source: "steam",
      sourceId: "620",
      prefText: null,
      prefArt: null,
    },
    media: { art: {}, user: [], hidden: [] },
    links: [],
    install: { installDir: fv("C:/Steam/common/Hollow"), installed: fv(true), installSize: null },
    actions: {
      includeIntegration: true,
      integration: fv({ kind: "uri", uri: "steam://rungameid/620" }),
      list: [],
      companions: [],
    },
    scripts: {
      pre: { body: "", runGlobal: true },
      postStart: { body: "", runGlobal: true },
      postExit: { body: "", runGlobal: true },
    },
    ...p,
  };
}
