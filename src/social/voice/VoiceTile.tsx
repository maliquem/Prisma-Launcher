import { useRef } from "react";
import { useT } from "../../data/i18n";
import type { VoiceMember } from "../../data/social/types";
import { Avatar } from "../Avatar";
import { GameArt } from "../GameArt";
import { MicOffIcon } from "../icons";
import { useVoiceLevels } from "./useVoiceLevels";

/** "Direto · 18 ms", "Relay · 64 ms", "Você" ou "Conectando". */
export function connLabel(m: VoiceMember, me: boolean, t: ReturnType<typeof useT>): string {
  if (me) return t("social.voice.you");
  if (!m.path) return t("social.voice.connecting");
  return t(m.path === "relay" ? "social.voice.relay" : "social.voice.direct", { ms: m.rttMs ?? 0 });
}

type Props = {
  member: VoiceMember;
  name: string;
  me: boolean;
  size?: number;
  /** Jogo que a pessoa está jogando: a arte fica atrás do quadro. */
  game?: string | null;
  artUrl?: string | null;
};

/** Uma pessoa na chamada: quadro com a arte do jogo, foto com o anel do volume, nome, conexão e mudo. */
export function VoiceTile({ member, name, me, size = 72, game, artUrl = null }: Props) {
  const t = useT();
  const ref = useRef<HTMLSpanElement>(null);
  useVoiceLevels(member.nodeId, ref);
  const connecting = !me && !member.path;
  return (
    <div className={connecting ? "vt conn" : "vt"} data-key={member.nodeId}>
      {game && <GameArt game={game} url={artUrl} className="bgart" />}
      <span className="vav" ref={ref}>
        <span className="vring" />
        <Avatar decorative id={member.nodeId} name={name} size={size} />
      </span>
      <b>{name}</b>
      <small className={member.path === "relay" ? "cn mono r" : "cn mono"}>{connLabel(member, me, t)}</small>
      {member.muted && (
        <span className="vmute" role="img" aria-label={t("social.voice.muted")} title={t("social.voice.muted")}>
          <MicOffIcon />
        </span>
      )}
    </div>
  );
}
