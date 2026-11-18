import { useRef } from "react";
import { useT } from "../../data/i18n";
import type { VoiceMember } from "../../data/social/types";
import { Avatar } from "../Avatar";
import { MicOffIcon } from "../icons";
import { useVoiceLevels } from "./useVoiceLevels";

/** "DIRETO · 18 MS", "RELAY · 64 MS", "VOCÊ" ou "CONECTANDO". */
export function connLabel(m: VoiceMember, me: boolean, t: ReturnType<typeof useT>): string {
  if (me) return t("social.voice.you");
  if (!m.path) return t("social.voice.connecting");
  return t(m.path === "relay" ? "social.voice.relay" : "social.voice.direct", { ms: m.rttMs ?? 0 });
}

/** Uma pessoa na chamada: foto com o anel do volume, mudo, nome e a conexão. */
export function VoiceTile({ member, name, me, size = 128 }: { member: VoiceMember; name: string; me: boolean; size?: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useVoiceLevels(member.nodeId, ref);
  return (
    <div className="vt" data-key={member.nodeId}>
      <div className="vav" ref={ref} style={{ width: size, height: size }}>
        <span className="vring b" />
        <span className="vring" />
        <Avatar decorative id={member.nodeId} name={name} size={size} />
        {member.muted && (
          <span className="vmute" role="img" aria-label={t("social.voice.muted")}>
            <MicOffIcon />
          </span>
        )}
      </div>
      <b>{name}</b>
      <span className={member.path === "relay" ? "cn r" : "cn"}>
        <i />
        {connLabel(member, me, t)}
      </span>
    </div>
  );
}
