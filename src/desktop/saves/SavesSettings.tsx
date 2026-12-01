import { ExternalIcon } from "../../ui/icons";
import { useState } from "react";
import { AnimatePresence } from "motion/react";
import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { openSavesPrisma, useSaveConfig, useSaves, type SaveGame, type SteamMode } from "../../data/saves";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import { useToast } from "../../ui/Toast";
import Choice from "../settings/Choice";
import { Category, Check, Group, Row } from "../settings/layout";
import { AddDialog, GameConfigDialog, PickGameDialog, useSteamBackToast, type AddCandidate } from "./dialogs";
import { noBridgeText, saveErrorText, SlotsInput, StateChip, stateText } from "./parts";
import "./saves.css";

/** Configurações → Saves: conta, este PC, o padrão dos jogos de PC, os jogos e os emuladores. */
export default function SavesSettings({ onEmulators }: { onEmulators(): void }) {
  const t = useT();
  const toast = useToast();
  const q = useSaves();
  const cfg = useSaveConfig();
  const back = useSteamBackToast();
  const [config, setConfig] = useState<SaveGame | null>(null);
  const [adding, setAdding] = useState<"pick" | AddCandidate | null>(null);
  const fail = (e: unknown) => toast.show(saveErrorText(e, t), { tone: "error" });
  const o = q.data;

  let body;
  if (q.isLoading) body = <Skeleton height={120} />;
  else if (q.isError || !o) body = <LoadError error={q.error} onRetry={() => void q.refetch()} />;
  else if (o.bridge !== "ready") {
    const noPrisma = o.bridge === "noPrisma";
    const text = noBridgeText(o, t);
    body = (
      <Group title={t("saves.drive")}>
        <Row name={text.title} hint={text.body}>
          {noPrisma ? (
            <Button size="sm" onClick={() => void api.downloadPrisma().catch(fail)}>
              {text.action}
            </Button>
          ) : (
            <div className="sv-acts">
              <Button size="sm" onClick={() => void openSavesPrisma().catch(fail)}>
                <ExternalIcon /> {text.action}
              </Button>
              {o.bridge === "disabled" && (
                <Button variant="ghost" size="sm" onClick={() => void q.refetch()}>
                  {t("common.retry")}
                </Button>
              )}
            </div>
          )}
        </Row>
      </Group>
    );
  } else {
    const c = o.config;
    const set = (patch: Partial<typeof c>, onErr?: () => void) =>
      void cfg.mutateAsync(patch).then(
        (r) => back(r, null),
        (e) => {
          onErr?.();
          fail(e);
        },
      );
    body = (
      <>
        <Group title={t("saves.drive")}>
          <Row name={t("saves.set.account")} hint={t("saves.set.accountHint")}>
            <Button variant="outline" size="sm" onClick={() => void openSavesPrisma().catch(fail)}>
              <ExternalIcon /> {t("saves.set.openPrisma")}
            </Button>
          </Row>
          <Row name={t("saves.set.pc")} hint={t("saves.set.pcHint")} htmlFor="sv-pc">
            <input
              id="sv-pc"
              key={c.pc}
              className="field"
              defaultValue={c.pc}
              maxLength={40}
              onBlur={(e) => {
                const input = e.currentTarget;
                const v = input.value.trim();
                if (v && v !== c.pc) set({ pc: v }, () => { input.value = c.pc; });
                else input.value = c.pc;
              }}
            />
          </Row>
          <Row name={t("saves.set.background")} hint={t("saves.set.backgroundHint")} />
        </Group>
        <Group title={t("saves.pcGames")}>
          <Row name={t("saves.set.slots")} hint={t("saves.set.slotsHint")} htmlFor="sv-slots">
            <SlotsInput id="sv-slots" value={c.keepDefault} onCommit={(v) => set({ keepDefault: v })} />
          </Row>
          <Check label={t("saves.set.sync")} hint={t("saves.set.syncHint")} checked={c.syncBeforeLaunch} onChange={(v) => set({ syncBeforeLaunch: v })} />
          <Choice<SteamMode>
            label={t("saves.set.steam")}
            hint={t(`saves.mode.${c.steamMode}Hint`)}
            value={c.steamMode}
            options={[
              { value: "together", label: t("saves.mode.together") },
              { value: "launcherOnly", label: t("saves.mode.launcherOnly") },
            ]}
            onChange={(v) => set({ steamMode: v })}
          />
        </Group>
        <Group
          title={t("saves.set.games", { n: o.games.length })}
          extra={
            <Button variant="ghost" size="sm" onClick={() => setAdding("pick")}>
              {t("saves.addOther")}
            </Button>
          }
        >
          {o.games.map((g) => (
            <Row
              key={g.name}
              name={g.name}
              hint={
                <>
                  <StateChip state={g.state} text={stateText(g, t)} /> ·{" "}
                  {g.keep !== null ? t("saves.meta.own", { n: g.keep }) : t("saves.set.slotsGeneral")}
                </>
              }
            >
              <Button variant="outline" size="sm" onClick={() => setConfig(g)} aria-label={`${t("saves.configure")}: ${g.name}`}>
                {t("saves.configure")}
              </Button>
            </Row>
          ))}
        </Group>
        <Group title={t("saves.emulators")}>
          {o.emulators.map((e) => (
            <Row
              key={e.id}
              name={e.name}
              hint={
                !e.dir
                  ? t("saves.emu.lineNoDir")
                  : e.saves === null
                    ? t("saves.emu.undecided")
                    : e.saves
                      ? t(e.states ? "saves.set.emuBoth" : e.hasStates ? "saves.set.emuSaves" : "saves.emu.saves")
                      : t("saves.emu.off")
              }
            >
              <Button variant="ghost" size="sm" onClick={onEmulators} aria-label={`${t("saves.emu.configure")}: ${e.name}`}>
                {t("saves.emu.configure")}
              </Button>
            </Row>
          ))}
        </Group>
      </>
    );
  }

  const game = config && o?.games.find((g) => g.name === config.name);
  return (
    <Category id="saves" title={t("settings.saves")}>
      {body}
      <AnimatePresence>{game && o && <GameConfigDialog game={game} overview={o} onClose={() => setConfig(null)} />}</AnimatePresence>
      <AnimatePresence>
        {adding === "pick" && o && <PickGameDialog overview={o} onClose={() => setAdding(null)} onPick={setAdding} />}
      </AnimatePresence>
      <AnimatePresence>{adding && adding !== "pick" && o && <AddDialog game={adding} overview={o} onClose={() => setAdding(null)} />}</AnimatePresence>
    </Category>
  );
}
