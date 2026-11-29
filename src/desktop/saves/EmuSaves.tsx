/** Backup de saves de um emulador, na página Emuladores (mock 2026-11-28, aba 4). */
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { savesOverview, useSaves, useSavesEmulator, type SaveEmulator, type SavesOverview } from "../../data/saves";
import type { Emulator, LaunchSpec } from "../../data/types";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { normalize } from "../library";
import { Check } from "../settings/layout";
import { FolderIcon } from "../../ui/icons";
import { StateWarning, useEmuPickFolder } from "./dialogs";
import { saveErrorText, stateFromText, useLastText, type Translate } from "./parts";
import "./saves.css";

/** O backup do emulador do Launcher: pelo preset ou, sem ele, pelo nome. */
export function saveEmuOf(o: SavesOverview | undefined, emu: Pick<Emulator, "preset" | "name">): SaveEmulator | undefined {
  // shortcut: casa pelo preset/nome porque o exemplo não conhece os ids do banco; a ponte real usa o id do emulador.
  return o?.emulators.find((e) => e.id === emu.preset || normalize(e.name) === normalize(emu.name));
}

/**
 * Ao abrir um jogo de emulador: o aviso de que o save state mais novo veio de outra versão do emulador
 * (mock 2026-11-28, "Simular abrir no outro PC"). `null` sem aviso ou se alguma consulta falhar.
 */
export async function launchStateWarning(launch: LaunchSpec | undefined, t: Translate): Promise<string | null> {
  if (launch?.kind !== "emulator") return null;
  try {
    const [o, emus, defaults] = await Promise.all([savesOverview(), api.listEmulators(), api.emulatorDefaults()]);
    if (o.bridge !== "ready") return null;
    const profile = launch.profile ?? defaults[launch.platform];
    const emu = emus.find((x) => x.profiles.some((p) => p.id === profile));
    const e = emu && saveEmuOf(o, emu);
    return e?.saves ? stateFromText(e, t) : null;
  } catch {
    return null;
  }
}

/** "Backup: só saves", para a linha da lista de emuladores. `null` sem Prisma pronto. */
export function useEmuSavesLine(emu: Pick<Emulator, "preset" | "name">): string | null {
  const t = useT();
  const q = useSaves();
  if (q.data?.bridge !== "ready") return null;
  const e = saveEmuOf(q.data, emu);
  if (!e) return null;
  return t(e.saves === null ? "saves.emu.lineAsk" : !e.saves ? "saves.emu.lineOff" : e.states ? "saves.emu.lineBoth" : "saves.emu.lineSaves");
}

export default function EmuSaves({ emu }: { emu: Pick<Emulator, "preset" | "name"> }) {
  const t = useT();
  const toast = useToast();
  const q = useSaves();
  const set = useSavesEmulator();
  const last = useLastText();
  const pick = useEmuPickFolder();
  if (q.data?.bridge !== "ready") return null;
  const e = saveEmuOf(q.data, emu);
  if (!e) return null;
  const from = stateFromText(e, t);
  const fail = (err: unknown) => toast.show(saveErrorText(err, t), { tone: "error" });
  const answer = (saves: boolean, states: boolean) =>
    set.mutate(
      { id: e.id, saves, states },
      {
        onSuccess: () =>
          saves &&
          toast.show(t("saves.emu.onDone", { emu: e.name, kind: t(states ? "saves.set.emuBoth" : "saves.set.emuSaves") })),
        onError: fail,
      },
    );

  return (
    <section className="emu-saves" aria-labelledby="emu-saves-h">
      {e.saves === null && (
        <div className="sv-ask" role="group" aria-label={t("saves.emu.ask", { emu: e.name })}>
          <b>{t("saves.emu.ask", { emu: e.name })}</b>
          <p>{t("saves.emu.askBody")}</p>
          <div className="sv-acts">
            <Button size="sm" onClick={() => answer(true, true)}>
              {t("saves.set.emuBoth")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => answer(true, false)}>
              {t("saves.set.emuSaves")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => answer(false, false)}>
              {t("saves.emu.notNow")}
            </Button>
          </div>
        </div>
      )}
      <div className="emu-secth">
        <span className="set-label mono" id="emu-saves-h">
          {t("saves.emu.title")}
        </span>
      </div>
      <Check
        label={t("saves.emu.saves")}
        hint={t("saves.emu.savesHint")}
        checked={!!e.saves}
        onChange={(v) => set.mutate({ id: e.id, saves: v, states: v ? e.states : false }, { onError: fail })}
      />
      <Check
        label={t("saves.emu.states")}
        hint={t("saves.emu.statesHint")}
        checked={e.states}
        sub
        disabled={!e.saves}
        onChange={(v) => set.mutate({ id: e.id, states: v }, { onError: fail })}
      />
      {e.saves && e.states && <StateWarning emu={e} />}
      {e.saves && from && (
        <p className="sv-warn" role="status">
          {from}
        </p>
      )}
      <dl className="sv-kv">
        <dt>{t("saves.emu.from")}</dt>
        <dd className="mono">{e.dir}</dd>
        <dt>{t("saves.num.drive")}</dt>
        <dd className="mono">{`Game Saves/Emuladores/${e.name}/`}</dd>
        <dt>{t("saves.emu.last")}</dt>
        <dd>{last(e.last)}</dd>
      </dl>
      <div className="sv-acts">
        <Button variant="ghost" size="sm" onClick={() => pick(e.id)}>
          <FolderIcon /> {t("saves.emu.otherFolder")}
        </Button>
      </div>
      <p className="sv-note">{t("saves.emu.noSlotsNote")}</p>
    </section>
  );
}
