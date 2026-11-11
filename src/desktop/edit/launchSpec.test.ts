import { describe, expect, it } from "vitest";
import { joinArgs, launchToForm, parseLaunchInput, splitArgs } from "./launchSpec";

describe("parseLaunchInput", () => {
  it("aceita uma URI", () => {
    const r = parseLaunchInput({ kind: "uri", uri: " steam://run/10 " });
    expect(r).toEqual({ json: '{"kind":"uri","uri":"steam://run/10"}' });
  });

  it("aceita exe com argumentos entre aspas", () => {
    const r = parseLaunchInput({
      kind: "exe",
      path: "C:\\Jogos\\a.exe",
      args: '-windowed "C:\\Meus Saves\\x" ""',
      workdir: "C:\\Jogos",
    });
    expect("json" in r && JSON.parse(r.json)).toEqual({
      kind: "exe",
      path: "C:\\Jogos\\a.exe",
      args: ["-windowed", "C:\\Meus Saves\\x", ""],
      workdir: "C:\\Jogos",
    });
  });

  it("deixa workdir nulo quando vazio", () => {
    const r = parseLaunchInput({ kind: "exe", path: "D:\\a.EXE", args: "", workdir: " " });
    expect("json" in r && JSON.parse(r.json)).toMatchObject({ args: [], workdir: null });
  });

  it("recusa caminho relativo, sem .exe e URI vazia", () => {
    expect(parseLaunchInput({ kind: "exe", path: "jogos\\a.exe" })).toEqual({ error: "path_relative" });
    expect(parseLaunchInput({ kind: "exe", path: "C:\\a.bat" })).toEqual({ error: "exe_extension" });
    expect(parseLaunchInput({ kind: "exe", path: "" })).toEqual({ error: "exe_empty" });
    expect(parseLaunchInput({ kind: "uri", uri: "  " })).toEqual({ error: "uri_empty" });
    expect(parseLaunchInput({ kind: "exe", path: "C:\\a.exe", workdir: "x" })).toEqual({
      error: "workdir_relative",
    });
  });
});

describe("argumentos", () => {
  it("segue as regras de barras e aspas do Windows", () => {
    expect(splitArgs('a "b c" d\\"e')).toEqual(["a", "b c", 'd"e']);
    expect(splitArgs('"a\\\\" b')).toEqual(["a\\", "b"]);
    expect(splitArgs("C:\\x\\y z")).toEqual(["C:\\x\\y", "z"]);
  });

  it("ida e volta", () => {
    const args = ["-a", "b c", "", 'q"r', "fim\\"];
    expect(splitArgs(joinArgs(args))).toEqual(args);
  });

  it("launchToForm reflete o spec", () => {
    expect(launchToForm({ kind: "exe", path: "C:\\a.exe", args: ["x y"], workdir: null })).toMatchObject({
      kind: "exe",
      args: '"x y"',
      workdir: "",
    });
  });
});
