import { useRef, useState } from "react";
import { motion } from "motion/react";
import { openManual, openRecompLauncher } from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useInstallGame, usePlayActions, useSetFavorite } from "../../data/queries";
import type { ActionRef, GameDetail, SourceId } from "../../data/types";
import Button from "../../ui/Button";
import { DownloadIcon, StarIcon, PlayIcon } from "../../ui/icons";
import Popover from "../../ui/Popover";
import { useToast } from "../../ui/Toast";
import { DUR, EASE_BOUNCE } from "../../ui/motion";
import { useLibrary } from "../LibraryContext";
import BackloggdMenu from "./BackloggdMenu";

const STORE_NAME: Partial<Record<SourceId, string>> = { steam: "Steam", epic: "Epic", gog: "GOG" };

/** Botões do hero: Jogar (cheio), Editar e Favorito (contornados). */
export default function ActionRow({
  game,
  noPalette,
  busy,
  onPlay,
}: {
  game: GameDetail;
  busy: boolean;
  /** Sem ação: a padrão. Com o menu, a escolhida. */
  onPlay: (action?: ActionRef) => void;
  /** No modo "cor do jogo" sem paleta extraída. */
  noPalette: boolean;
}) {
  const t = useT();
  const lib = useLibrary();
  const favorite = useSetFavorite();
  const toast = useToast();

  const fav = favorite.isPending && favorite.variables ? favorite.variables.on : game.favorite;
  const playText = busy ? t("page.busy") : t("grid.play");
  // Mais de uma ação de jogar: o Jogar abre um menu para escolher.
  const actions = usePlayActions(game.id).data ?? [];
  const menu = actions.length > 1;
  const [open, setOpen] = useState(false);
  const playRef = useRef<HTMLButtonElement>(null);
  // Comprado e não instalado numa loja: o botão principal abre a instalação no app da loja.
  const store = !game.installed ? STORE_NAME[game.source] : undefined;
  const install = useInstallGame();

  return (
    <div className="action-row">
      {store ? (
        <Button
          className="play-button"
          data-testid="install-button"
          disabled={install.isPending}
          title={t("page.installIn", { store })}
          onClick={() =>
            install.mutate(game.id, {
              onSuccess: () => toast.show(t("page.installing", { store })),
              onError: (e) => toast.show(errorText(e), { tone: "error" }),
            })
          }
        >
          <DownloadIcon /> {t("page.install")}
        </Button>
      ) : (
      <span className="chip-anchor">
      <Button
        ref={playRef}
        className="play-button"
        data-testid="play-button"
        disabled={busy || !game.installed}
        aria-busy={busy}
        aria-haspopup={menu ? "menu" : undefined}
        aria-expanded={menu ? open : undefined}
        title={game.installed ? undefined : t("page.notInstalled")}
        onClick={() => (menu ? setOpen((o) => !o) : onPlay())}
      >
        {/* A chave remonta o texto a cada troca: entra subindo 4px. */}
        <motion.span
          key={playText}
          className="play-text"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.quick }}
        >
          {!busy && <PlayIcon />} {playText}
        </motion.span>
      </Button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={playRef}>
        <div className="sort-menu" role="menu" aria-label={t("page.playMenu")}>
          {actions.map((a) => (
            <button
              key={a.action}
              type="button"
              role="menuitem"
              className="sort-item"
              data-default={a.isDefault || undefined}
              onClick={() => {
                setOpen(false);
                onPlay(a.action);
              }}
            >
              {a.action === "integration" ? t("page.playIntegration") : a.name}
              {a.isDefault && <span className="label" data-tone="dim"> · {t("page.playDefault")}</span>}
            </button>
          ))}
        </div>
      </Popover>
      </span>
      )}
      <Button variant="outline" onClick={() => lib.editGame(game.id)}>
        {t("page.edit")}
      </Button>
      <Button
        variant="outline"
        className="icon-action tx-color"
        data-active={fav}
        aria-pressed={fav}
        aria-label={t("page.favorite")}
        title={t("page.favorite")}
        onClick={() =>
          favorite.mutate(
            { id: game.id, on: !fav },
            { onError: (e) => toast.show(errorText(e), { tone: "error" }) },
          )
        }
      >
        <motion.span
          key={fav ? "on" : "off"}
          className="icon-action-glyph"
          initial={fav ? { scale: 0.6 } : false}
          animate={{ scale: 1 }}
          transition={{ duration: DUR.fast, ease: EASE_BOUNCE }}
        >
          <StarIcon filled={fav} />
        </motion.span>
      </Button>
      <BackloggdMenu game={game} />
      {(game.overrides.manual || game.recomp?.manual) && (
        <Button
          variant="outline"
          className="confirm-meta"
          onClick={() => openManual(game.id).catch((e) => toast.show(errorText(e), { tone: "error" }))}
        >
          {t("page.manual")}
        </Button>
      )}
      {game.recomp?.launcher && (
        <Button
          variant="outline"
          className="confirm-meta"
          onClick={() => openRecompLauncher(game.id).catch((e) => toast.show(errorText(e), { tone: "error" }))}
        >
          {t("page.openLauncher")}
        </Button>
      )}
      {game.metadataState === "needs_confirm" && (
        <Button
          variant="outline"
          className="confirm-meta"
          data-testid="choose-metadata"
          onClick={() => lib.chooseMetadata(game.id)}
        >
          {t("page.chooseMetadata")}
        </Button>
      )}
      {noPalette && (
        <span className="label action-note" data-tone="dim">
          {t("page.noPalette")}
        </span>
      )}
    </div>
  );
}
