import { expect, test } from "vitest";
import list from "./styles.ts?raw";

// Todo .css do app está na lista da cascata: fora dela, a posição dele dependeria de quem o importa.
test("styles_lists_every_css", () => {
  const all = Object.keys(import.meta.glob("../**/*.css")).map((p) => p.replace(/^\.\.\/ui\//, "./"));
  const listed = [...list.matchAll(/^import "(.+\.css)";\r?$/gm)].map((m) => m[1]);
  expect(listed.sort()).toEqual(all.sort());
});
