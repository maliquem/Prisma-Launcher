import { useEffect, useRef } from "react";
import { socialShowMain } from "../data/social/api";
import { on } from "../data/social/noticeBus";
import { useLibrary } from "../desktop/LibraryContext";
import { discsOf, storePlan } from "../desktop/grid/storeChoice";
import { useLaunch } from "../desktop/grid/useLaunch";
import { modalOpen } from "./focusTrap";

/**
 * O que o menu da bandeja pede à interface: abrir um jogo recente (o mesmo caminho do Jogar) e
 * mostrar as Configurações. Fica dentro de quem pergunta a loja ou o disco.
 */
export default function TrayEvents({ onSettings }: { onSettings: () => void }) {
  const { games } = useLibrary();
  const launch = useLaunch();
  const now = useRef({ games, launch, onSettings });
  now.current = { games, launch, onSettings };

  useEffect(() => {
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
    return () => {
      play();
      settings();
    };
  }, []);
  return null;
}
