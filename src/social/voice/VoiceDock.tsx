import { useT } from "../../data/i18n";
import { leaveVoice, setVoiceMuted, useVoiceCall } from "../../data/social/voice";
import { LeaveIcon, MicIcon, MicOffIcon } from "../icons";
import { useErrorToast } from "../../ui/Toast";

/** A barrinha "Em voz" no rodapé da lista: nome da conversa, mudo e sair; clicar abre a chamada. */
export function VoiceDock({ title, onOpen }: { title: (conv: string) => string; onOpen(conv: string): void }) {
  const t = useT();
  const fail = useErrorToast();
  const call = useVoiceCall();
  const muted = call?.members[0]?.muted ?? false;
  return (
    <div className={call ? "vmini on" : "vmini"} aria-hidden={!call}>
      <div>
        {call && (
          <div className="in">
            <button type="button" className="tx" onClick={() => onOpen(call.conv)}>
              <b>{t("social.voice.inVoice")}</b>
              <span>{title(call.conv)}</span>
            </button>
            <button
              type="button"
              className={muted ? "pill ic muted" : "pill ic"}
              aria-pressed={muted}
              aria-label={t(muted ? "social.voice.unmute" : "social.voice.mute")}
              onClick={() => void setVoiceMuted(!muted).catch(fail)}
            >
              {muted ? <MicOffIcon /> : <MicIcon />}
            </button>
            <button
              type="button"
              className="pill ic bad"
              aria-label={t("social.voice.leave")}
              onClick={() => void leaveVoice().catch(fail)}
            >
              <LeaveIcon />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
