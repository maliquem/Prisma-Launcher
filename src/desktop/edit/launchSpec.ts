import type { LaunchSpec } from "../../data/types";

/** Valores que o núcleo aceita em `pref.text` e `pref.art` (lib.rs), na ordem padrão de `metadata/order.rs`. */
export const TEXT_PROVIDERS = ["igdb", "steam", "gog"] as const;
export const ART_PROVIDERS = ["user", "steam_local", "steamgriddb", "igdb", "xbox_local"] as const;

export type LaunchErrorCode =
  | "uri_empty"
  | "exe_empty"
  | "exe_extension"
  | "path_relative"
  | "workdir_relative";

export interface LaunchInput {
  kind: "uri" | "exe";
  uri?: string;
  path?: string;
  /** Linha de argumentos, com as regras de aspas do Windows. */
  args?: string;
  workdir?: string;
}

export type LaunchResult = { json: string } | { error: LaunchErrorCode };

const isAbsolute = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]/.test(p);

/**
 * Divide uma linha de argumentos como o Windows (CommandLineToArgvW): espaço separa,
 * aspas agrupam, 2n barras antes de aspas viram n barras, 2n+1 viram n barras e uma aspa.
 */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false;
  let inQuotes = false;
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "\\") {
      let n = 0;
      while (line[i] === "\\") {
        n++;
        i++;
      }
      if (line[i] === '"') {
        cur += "\\".repeat(Math.floor(n / 2));
        if (n % 2 === 1) {
          cur += '"';
          i++;
        }
      } else {
        cur += "\\".repeat(n);
      }
      has = true;
      continue;
    }
    if (c === '"') {
      inQuotes = !inQuotes;
      has = true;
    } else if (/\s/.test(c) && !inQuotes) {
      if (has) out.push(cur);
      cur = "";
      has = false;
    } else {
      cur += c;
      has = true;
    }
    i++;
  }
  if (has) out.push(cur);
  return out;
}

/** O inverso de `splitArgs`: põe aspas só onde precisa. */
export function joinArgs(args: string[]): string {
  return args
    .map((a) => {
      if (a !== "" && !/[\s"]/.test(a)) return a;
      const escaped = a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1");
      return `"${escaped}"`;
    })
    .join(" ");
}

/** Monta o JSON de `LaunchSpec` do Rust, ou devolve o código do erro. */
export function parseLaunchInput(input: LaunchInput): LaunchResult {
  if (input.kind === "uri") {
    const uri = (input.uri ?? "").trim();
    if (!uri) return { error: "uri_empty" };
    const spec: LaunchSpec = { kind: "uri", uri };
    return { json: JSON.stringify(spec) };
  }
  const path = (input.path ?? "").trim();
  if (!path) return { error: "exe_empty" };
  if (!/\.exe$/i.test(path)) return { error: "exe_extension" };
  if (!isAbsolute(path)) return { error: "path_relative" };
  const workdir = (input.workdir ?? "").trim();
  if (workdir && !isAbsolute(workdir)) return { error: "workdir_relative" };
  const spec: LaunchSpec = {
    kind: "exe",
    path,
    args: splitArgs(input.args ?? ""),
    workdir: workdir || null,
  };
  return { json: JSON.stringify(spec) };
}

/** Campos do formulário a partir de um `LaunchSpec`. */
export function launchToForm(spec: LaunchSpec): Required<LaunchInput> {
  if (spec.kind === "uri") {
    return { kind: "uri", uri: spec.uri, path: "", args: "", workdir: "" };
  }
  // A ROM não se edita por aqui (a tela mostra só o caminho); o formulário fica com o caminho dela.
  if (spec.kind === "emulator") return { kind: "exe", uri: "", path: spec.rom, args: "", workdir: "" };
  return {
    kind: "exe",
    uri: "",
    path: spec.path,
    args: joinArgs(spec.args),
    workdir: spec.workdir ?? "",
  };
}
