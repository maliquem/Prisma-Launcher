import { useT } from "../../data/i18n";
import { leaveVoice, setVoiceMuted, useVoiceCall } from "../../data/social/voice";
import Button from "../../ui/Button";
import { useErrorToast } from "../../ui/Toast";
import { Eq, LeaveIcon, MicIcon, MicOffIcon } from "../icons";
import { callTime, useNow } from "../presence";

type Props = { title: (conv: string) => string; onOpen(conv: string): void };

/** Cronômetro da chamada; o tique de 1 s re-renderiza só este texto. */
export function CallClock({ since }: { since: number }) {
  const now = useNow(1000);
  return <>{callTime(since, now)}</>;
}

/** A barrinha "Em voz" no rodapé da lista: conversa, cronômetro, mudo e sair; clicar no nome abre a chamada. */
export function VoiceDock({ title, onOpen }: Props) {
  const call = useVoiceCall();
  if (!call) return null;
  return (
    <Mini conv={call.conv} since={call.since} muted={call.members[0]?.muted ?? false} title={title} onOpen={onOpen} />
  );
}

function Mini({ conv, since, muted, title, onOpen }: Props & { conv: string; since: number; muted: boolean }) {
  const t = useT();
  const fail = useErrorToast();
  return (
    <div className="vmini">
      <Eq />
      <button type="button" className="tx" onClick={() => onOpen(conv)}>
        <span className="lbl">{t("social.voice.inVoice")}</span>
        <span>{title(conv)}</span>
      </button>
      <time className="mono">
        <CallClock since={since} />
      </time>
      <Button
        size="sm"
        variant="icon"
        className={muted ? "btn-ghost on" : "btn-ghost"}
        aria-pressed={muted}
        aria-label={t(muted ? "social.voice.unmute" : "social.voice.mute")}
        onClick={() => void setVoiceMuted(!muted).catch(fail)}
      >
        {muted ? <MicOffIcon /> : <MicIcon />}
      </Button>
      <Button
        size="sm"
        variant="icon"
        className="btn-ghost danger"
        aria-label={t("social.voice.leave")}
        onClick={() => void leaveVoice().catch(fail)}
      >
        <LeaveIcon />
      </Button>
    </div>
  );
}
