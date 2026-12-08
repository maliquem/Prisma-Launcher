import { useState } from "react";
import { useT } from "../data/i18n";
import { socialOpenInvite } from "../data/social/api";
import type { Message } from "../data/social/types";
import Button from "../ui/Button";
import { GameArt } from "./GameArt";
import { CheckIcon, PadIcon } from "./icons";

type Props = {
  msg: Message;
  /** Nome de quem mandou. */
  from: string;
  /** Fui eu que mandei: sem botões. */
  mine?: boolean;
  prismaInstalled: boolean;
  /** Capa do jogo na biblioteca (sem ela, um degradê com a cor do nome). */
  artUrl?: string | null;
};

/** Cartão do convite do Prisma: arte à esquerda, o jogo e Abrir no Prisma. "Preparando convite…" até o link chegar. */
export function InviteCard({ msg, from, mine = false, prismaInstalled, artUrl = null }: Props) {
  const t = useT();
  const [opening, setOpening] = useState(false);
  if (msg.kind.type !== "invite") return null;
  const { link, game, mode } = msg.kind;
  const ready = link !== "";
  const isPlay = mode === "play";

  const open = () => {
    setOpening(true);
    socialOpenInvite(link).catch(() => setOpening(false));
  };

  return (
    <div className="inv">
      <GameArt game={game || "Prisma"} url={artUrl} />
      <div className="inv-b">
        <span className="lbl">
          {t(isPlay ? "social.invite.eyebrowPlay" : "social.invite.eyebrowWatch")}
        </span>
        {game && <b className="inv-g">{game}</b>}
        <p>
          {mine
            ? t(isPlay ? "social.invite.minePlay" : "social.invite.mineWatch")
            : t(game ? (isPlay ? "social.invite.gamePlay" : "social.invite.gameWatch") : "social.invite.plain", { name: from })}
        </p>
        {mine ? null : !ready ? (
          <small className="inv-ft">{t("social.invite.preparing")}</small>
        ) : !prismaInstalled ? (
          <small className="inv-ft">{t("social.invite.noPrisma")}</small>
        ) : (
          <div className="inv-act">
            {opening ? (
              <span className="ok-line">
                <CheckIcon />
                {t("social.invite.opening")}
              </span>
            ) : (
              <Button size="sm" variant="outline" onClick={open}>
                <PadIcon />
                {t(isPlay ? "social.invite.joinPlay" : "social.invite.joinWatch")}
              </Button>
            )}
            <small>{t(isPlay ? "social.invite.tempPlayHint" : "social.invite.tempWatchHint")}</small>
          </div>
        )}
      </div>
    </div>
  );
}
