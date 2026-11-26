import { useRef } from "react";
import type { VoiceMember } from "../../data/social/types";
import { useT } from "../../data/i18n";
import { useVoiceCall } from "../../data/social/voice";
import { Avatar } from "../Avatar";
import { MicOffIcon } from "../icons";
import { useVoiceLevels } from "./useVoiceLevels";

function Pill({ m, name }: { m: VoiceMember; name: string }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useVoiceLevels(m.nodeId, ref);
  return (
    <div className="hp" ref={ref}>
      <Avatar decorative id={m.nodeId} name={name} size={40} />
      <span>{name}</span>
      {m.muted && (
        <span className="mut" role="img" aria-label={t("social.voice.muted")}>
          <MicOffIcon />
        </span>
      )}
    </div>
  );
}

/**
 * Indicador de voz: pílulas empilhadas (foto, nome e microfone mudo); a borda acende em quem fala.
 * Não depende da janela: o overlay do Plano 11 monta o mesmo componente.
 */
export function VoiceHud({ names }: { names: Record<string, string> }) {
  const t = useT();
  const call = useVoiceCall();
  if (!call) return null;
  return (
    <div className="vhud">
      {call.members.map((m) => (
        <Pill key={m.nodeId} m={m} name={names[m.nodeId] ?? t("social.unknown")} />
      ))}
    </div>
  );
}
