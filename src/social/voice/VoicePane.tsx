import { useT } from "../../data/i18n";
import { socialInvitePrisma } from "../../data/social/api";
import { useAudioDevices } from "../../data/social/queries";
import {
  MAX_CALL,
  leaveVoice,
  setVoiceDeaf,
  setVoiceMuted,
  useVoiceCall,
  useVoiceDeaf,
  useVoiceError,
} from "../../data/social/voice";
import { HeadIcon, LeaveIcon, MicIcon, MicOffIcon, PadIcon } from "../icons";
import { VoiceTile } from "./VoiceTile";
import { useErrorToast } from "../../ui/Toast";

type Props = { conv: string; title: string; names: Record<string, string>; onChat(): void };

/** A chamada aberta: grade de quem está nela e os botões de mudo, ensurdecer, convidar e sair. */
export function VoicePane({ conv, title, names, onChat }: Props) {
  const t = useT();
  const call = useVoiceCall();
  const deaf = useVoiceDeaf();
  const err = useVoiceError();
  const aec = useAudioDevices().data?.echoCancel ?? true;
  const members = call?.conv === conv ? call.members : [];
  const muted = members[0]?.muted ?? false;
  const fail = useErrorToast();

  return (
    <div className="pane">
      <header className="chead vhead">
        <div className="tt">
          <h2>{t("social.voice.title", { name: title })}</h2>
          <small>
            <span className="live">
              <span className="eq" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              {t("social.voice.count", { n: members.length, max: MAX_CALL })}
            </span>
          </small>
        </div>
        <button type="button" className="pill" onClick={onChat}>
          {t("social.voice.openChat")}
        </button>
      </header>
      <div className="vgrid">
        {members.map((m, i) => (
          <VoiceTile key={m.nodeId} member={m} me={i === 0} name={names[m.nodeId] ?? t("social.unknown")} />
        ))}
      </div>
      {!aec && <p className="vhint">{t("social.voice.headphones")}</p>}
      {err && (
        <p className="vhint bad" role="alert">
          {t(`social.voice.err.${err}`)}
        </p>
      )}
      <div className="vdock">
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
          className={deaf ? "pill ic muted" : "pill ic"}
          aria-pressed={deaf}
          aria-label={t(deaf ? "social.voice.undeafen" : "social.voice.deafen")}
          onClick={() => void setVoiceDeaf(!deaf).catch(fail)}
        >
          <HeadIcon />
        </button>
        <button type="button" className="pill" onClick={() => void socialInvitePrisma(conv).catch(fail)}>
          <PadIcon />
          {t("social.conv.invite")}
        </button>
        <button type="button" className="pill bad" onClick={() => void leaveVoice().catch(fail)}>
          <LeaveIcon />
          {t("social.voice.leave")}
        </button>
      </div>
    </div>
  );
}
