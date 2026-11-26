import { useId, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import {
  EVERYWHERE_QK,
  GAMEBAR_QK,
  gameBarOff,
  overlayEverywhere,
  overlayShortcut,
  setGameBarOff,
  setOverlayEverywhere,
  setOverlayShortcut,
  SHORTCUT_QK,
  shortcutLabel,
  shortcutOf,
  steamRestartOverlayGlobal,
  storeOverlays,
  STORES_QK,
  type StoreOverlays,
} from "../../data/overlay";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { Check, Row } from "./layout";

/** "Desligar a Barra de Jogo do Windows". Também na boas-vindas. */
export function GameBarCheck() {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const off = useQuery({ queryKey: GAMEBAR_QK, queryFn: gameBarOff }).data ?? false;
  return (
    <Check
      label={t("settings.overlay.gameBar")}
      hint={t("settings.overlay.gameBarHint")}
      checked={off}
      onChange={async (v) => {
        try {
          await setGameBarOff(v);
        } catch (e) {
          toast.show(errorText(e), { tone: "error" });
        }
        void qc.invalidateQueries({ queryKey: GAMEBAR_QK });
      }}
    />
  );
}

type State = "auto" | "you" | "none";

/** Uma loja da lista: o que acontece com o overlay dela e, quando é com a pessoa, onde desligar. */
function StoreRow({ name, hint, state, children }: { name: string; hint: string; state: State; children?: ReactNode }) {
  const t = useT();
  return (
    <Row name={name} hint={hint}>
      {children}
      <span className="set-state mono" data-saved={state === "auto" || undefined}>
        {t(`settings.overlay.state.${state}`)}
      </span>
    </Row>
  );
}

/** Steam: desliga sozinho com ela fechada; aberta, dá para reiniciar já (derruba downloads: confirma antes). */
function SteamRow({ off }: { off: boolean | null }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (off === null) return <StoreRow name="Steam" hint={t("settings.overlay.notFound")} state="none" />;

  async function restart() {
    setBusy(true);
    try {
      const why = await steamRestartOverlayGlobal();
      toast.show(
        t(why ? `overlay.steamRestart.${why}` : "settings.overlay.steamDone"),
        why ? { tone: "error" } : undefined,
      );
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
      setArmed(false);
      void qc.invalidateQueries({ queryKey: STORES_QK });
    }
  }

  return (
    <StoreRow
      name="Steam"
      hint={t(off ? "settings.overlay.steamOff" : armed ? "overlay.steamRestart.ask" : "settings.overlay.steamWaiting")}
      state="auto"
    >
      {!off && (
        <>
          <Button
            className="edit-btn"
            variant="outline"
            disabled={busy}
            onClick={() => (armed ? void restart() : setArmed(true))}
          >
            {t(busy ? "overlay.steamRestart.busy" : armed ? "overlay.steamRestart.confirm" : "settings.overlay.steamRestart")}
          </Button>
          {armed && !busy && (
            <Button className="edit-btn" variant="outline" onClick={() => setArmed(false)}>
              {t("common.cancel")}
            </Button>
          )}
        </>
      )}
    </StoreRow>
  );
}

/** As lojas sem arquivo que dê para mexer: a pessoa desliga lá (a dica diz onde). */
const MANUAL = [
  { key: "epic", name: "Epic Games" },
  { key: "gog", name: "GOG Galaxy" },
  { key: "discord", name: "Discord" },
  { key: "nvidia", name: "NVIDIA App" },
] as const satisfies readonly { key: keyof StoreOverlays; name: string }[];

/** O overlay do Prisma em todos os jogos: o valor e como mudar (Configurações e boas-vindas). */
export function useOverlayEverywhere(): [boolean, (on: boolean) => Promise<void>] {
  const toast = useToast();
  const qc = useQueryClient();
  const everywhere = useQuery({ queryKey: EVERYWHERE_QK, queryFn: overlayEverywhere }).data ?? false;
  async function set(on: boolean) {
    try {
      await setOverlayEverywhere(on);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    }
    void qc.invalidateQueries({ queryKey: EVERYWHERE_QK });
    void qc.invalidateQueries({ queryKey: STORES_QK });
  }
  return [everywhere, set];
}

/** O que acontece com o overlay de cada loja e "Restaurar" (só com o do Prisma em todos os jogos). */
export function StoreOverlayRows({ set }: { set: (on: boolean) => Promise<void> }) {
  const t = useT();
  const stores = useQuery({
    queryKey: STORES_QK,
    queryFn: storeOverlays,
    // Steam aberta: o desligado entra quando ela fechar; a linha acompanha.
    refetchInterval: (q) => (q.state.data?.steam === false ? 5000 : false),
  }).data;
  if (!stores) return null;
  return (
    <>
      <SteamRow off={stores.steam} />
      {MANUAL.map((s) => (
        <StoreRow
          key={s.key}
          name={s.name}
          hint={t(stores[s.key] ? `settings.overlay.how.${s.key}` : "settings.overlay.notFound")}
          state={stores[s.key] ? "you" : "none"}
        />
      ))}
      <Row name={t("settings.overlay.restore")} hint={t("settings.overlay.restoreHint")}>
        <Button className="edit-btn" variant="outline" onClick={() => void set(false)}>
          {t("settings.overlay.restoreButton")}
        </Button>
      </Row>
    </>
  );
}

/** Atalho de teclado do overlay: "Trocar" espera o próximo aperto com modificador; Esc desiste. */
export function OverlayShortcut() {
  const t = useT();
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: SHORTCUT_QK, queryFn: overlayShortcut }).data;
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState("");
  const errId = useId();

  async function onKey(e: ReactKeyboardEvent) {
    // Só o Tab puro sai da escuta pelo teclado; Shift+Tab e afins são atalhos válidos (o padrão é Shift+Tab).
    if (!listening || (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey)) return;
    e.preventDefault();
    if (e.key === "Escape") return setListening(false);
    const next = shortcutOf(e);
    if (!next) return;
    setListening(false);
    setErr("");
    try {
      qc.setQueryData(SHORTCUT_QK, await setOverlayShortcut(next));
    } catch (x) {
      setErr(errorText(x, t));
    }
  }

  return (
    <Row name={t("settings.overlay.shortcut")} hint={t("settings.overlay.shortcutHint")}>
      <span className="set-value mono" data-testid="overlay-shortcut">
        {listening ? t("settings.overlay.shortcutPress") : keys ? shortcutLabel(keys) : ""}
      </span>
      <Button
        className="edit-btn"
        variant="outline"
        aria-pressed={listening}
        aria-describedby={err ? errId : undefined}
        onClick={() => setListening((v) => !v)}
        onKeyDown={(e) => void onKey(e)}
        onBlur={() => setListening(false)}
      >
        {t(listening ? "common.cancel" : "settings.overlay.shortcutChange")}
      </Button>
      {err && (
        <p className="err-text" id={errId} role="alert">
          {err}
        </p>
      )}
    </Row>
  );
}

/**
 * Configurações › Overlay: o do Prisma em todos os jogos, com o das lojas desligado de vez (a Steam
 * pelo arquivo dela; as outras com o passo a passo), o atalho e a Barra de Jogo do Windows.
 */
export default function OverlaySettings() {
  const t = useT();
  const [everywhere, set] = useOverlayEverywhere();
  return (
    <>
      <Check
        label={t("settings.overlay.everywhere")}
        hint={t("settings.overlay.everywhereHint")}
        checked={everywhere}
        onChange={(v) => void set(v)}
      />
      {everywhere && <StoreOverlayRows set={set} />}
      <OverlayShortcut />
      <GameBarCheck />
    </>
  );
}
