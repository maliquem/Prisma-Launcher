import { afterEach, describe, expect, it } from "vitest";
import { findRanges } from "./findInPage";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("findRanges", () => {
  it("acha todas as ocorrências sem diferenciar maiúsculas e ignora o que está escondido ou fora", () => {
    document.body.innerHTML = `
      <p>Zelda e zelda, ZELDA</p>
      <p aria-hidden="true">zelda</p>
      <script>zelda</script>
      <div id="skip">zelda</div>`;
    const ranges = findRanges(document.body, "zelda", document.getElementById("skip"));
    expect(ranges.map((r) => r.toString())).toEqual(["Zelda", "zelda", "ZELDA"]);
  });

  it("pergunta vazia não acha nada", () => {
    document.body.innerHTML = "<p>texto</p>";
    expect(findRanges(document.body, "")).toEqual([]);
  });
});
