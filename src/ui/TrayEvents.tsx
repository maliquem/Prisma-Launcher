import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as api from "../data/api";
import { takeLaunchConflict, takeLaunchError, takeLaunchNotices } from "../data/events";
import { useT } from "../data/i18n";
import { socialShowMain } from "../data/social/api";
import { on } from "../data/social/noticeBus";
import { toSaveError } from "../data/savesBridge";
import { useLibrary } from "../desktop/LibraryContext";
import { discsOf, storePlan, useStoreChoice } from "../desktop/grid/storeChoice";
import { resolveLaunchConflict, showLaunchNotices, useLaunch } from "../desktop/grid/useLaunch";
import { saveErrorText } from "../desktop/saves/parts";
import { useToast } from "./Toast";
import { modalOpen } from "./focusTrap";

/**
 * O que o menu da bandeja (e o atalho a frio) pede à interface: abrir um jogo recente,
 * resolver conflito de save ou abrir Configurações. Fica dentro de quem pergunta a loja, o disco e o save.
 */
export default function TrayEvents({ onSettings }: { onSettings: () => void }) {
  const { games } = useLibrary();
  const launch = useLaunch();
  const choose = useStoreChoice();
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const now = useRef({ games, launch, onSettings, choose, t, toast, qc });
  now.current = { games, launch, onSettings, choose, t, toast, qc };

  useEffect(() => {
    // PENDING_* no núcleo é fonte única e consumida atomicamente: eventos apenas acordam o pull.
    const pullConflict = async () => {
      const c = await takeLaunchConflict();
      if (!c) return;
      const cur = now.current;
      void resolveLaunchConflict(c, cur.choose, cur.t, cur.toast, cur.qc, (k) =>
        api.launchGame(c.gameId, null, null, k),
      ).catch((e: unknown) => cur.toast.show(saveErrorText(toSaveError(e), cur.t), { tone: "error" }));
    };
    const pullNotices = async () => {
      const n = await takeLaunchNotices();
      if (!n) return;
      const cur = now.current;
      showLaunchNotices(n, cur.t, cur.toast, cur.qc);
    };
    const pullError = async () => {
      const err = await takeLaunchError();
      if (!err) return;
      const cur = now.current;
      cur.toast.show(saveErrorText(toSaveError(err), cur.t), { tone: "error" });
    };
    const play = on<number>("tray-play", async (id) => {
      const game = now.current.games.find((g) => g.id === id);
      if (!game) return;
      // Com uma pergunta (loja ou disco) a fazer, a janela precisa estar à vista.
      if (storePlan(game).kind === "ask" || discsOf(game).length) await socialShowMain().catch(() => {});
      void now.current.launch(game);
    });
    // Como o Ctrl+,: com um diálogo aberto, não troca a tela por baixo dele.
    const settings = on("tray-settings", () => {
      if (!modalOpen()) now.current.onSettings();
    });
    const conflict = on("launch-conflict", () => void pullConflict());
    const notices = on("launch-notices", () => void pullNotices());
    const error = on("launch-error", () => void pullError());
    void pullConflict();
    void pullNotices();
    void pullError();
    return () => {
      play();
      settings();
      conflict();
      notices();
      error();
    };
  }, []);
  return null;
}
