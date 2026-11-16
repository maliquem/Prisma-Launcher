import { useRef } from "react";
import type { VoiceMember } from "../../data/social/types";
import { useVoiceCall } from "../../data/social/voice";
import { Avatar } from "../Avatar";
import { MicOffIcon } from "../icons";
import { useVoiceLevels } from "./useVoiceLevels";

function Dot({ m, name }: { m: VoiceMember; name: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useVoiceLevels(m.nodeId, ref);
  return (
    <div className="hd" ref={ref}>
      <div className="vav">
        <span className="vring" />
        <Avatar id={m.nodeId} name={name} size={36} />
        {m.muted && (
          <span className="vmute">
            <MicOffIcon />
          </span>
        )}
      </div>
      <b>{name}</b>
    </div>
  );
}

/**
 * Indicador de voz: uma fileira de bolinhas semitransparentes que acendem com a voz; o nome aparece
 * embaixo de quem fala. Não depende da janela: o overlay do Plano 11 monta o mesmo componente.
 */
export function VoiceHud({ names }: { names: Record<string, string> }) {
  const call = useVoiceCall();
  if (!call) return null;
  return (
    <div className="vhud">
      {call.members.map((m) => (
        <Dot key={m.nodeId} m={m} name={names[m.nodeId] ?? ""} />
      ))}
    </div>
  );
}
