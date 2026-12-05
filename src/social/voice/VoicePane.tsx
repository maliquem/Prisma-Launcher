import type { CSSProperties } from "react";
import { useT } from "../../data/i18n";
import { socialInvitePrisma } from "../../data/social/api";
import { useAudioDevices, useSocialSettings, useSocialStatus } from "../../data/social/queries";
import type { PresenceView } from "../../data/social/types";
import {
  MAX_CALL,
  leaveVoice,
  setVoiceDeaf,
  setVoiceMuted,
  useVoiceCall,
  useVoiceDeaf,
  useVoiceError,
} from "../../data/social/voice";
import Button from "../../ui/Button";
import { useErrorToast } from "../../ui/Toast";
import { useGameArt } from "../GameArt";
import {
  AlertIcon,
  Eq,
  FilesIcon,
  HeadIcon,
  HeadOffIcon,
  LeaveIcon,
  MicIcon,
  MicOffIcon,
  MsgIcon,
  PadIcon,
} from "../icons";
import { CallClock } from "./VoiceDock";
import { VoiceTile } from "./VoiceTile";

type Props = {
  conv: string;
  title: string;
  names: Record<string, string>;
  onChat(): void;
  /** Presença dos amigos: quem está jogando ganha a arte do jogo no quadro. */
  presence?: Record<string, PresenceView>;
  /** Nome do jogo que eu mesmo estou jogando agora (fallback lê do status). */
  myGame?: string | null;
  /** Abre o painel de Arquivos P2P dentro do Social sem sair da chamada. */
  onFiles?(): void;
};

/** A chamada aberta: "Em voz" com o cronômetro, quadros de quem está nela e os botões embaixo. */
export function VoicePane({ conv, title, names, onChat, presence = {}, myGame, onFiles }: Props) {
  const t = useT();
  const call = useVoiceCall();
  const deaf = useVoiceDeaf();
  const err = useVoiceError();
  const devAec = useAudioDevices().data?.echoCancel ?? true;
  const setAec = useSocialSettings().data?.echoCancel ?? true;
  const aec = devAec && setAec;
  const statusGame = useSocialStatus().data?.myGame ?? null;
  const ownGame = myGame === undefined ? statusGame : myGame;
  const art = useGameArt();
  const here = call?.conv === conv ? call : null;
  const members = here?.members ?? [];
  const muted = members[0]?.muted ?? false;
  const fail = useErrorToast();

  return (
    <div className="pane">
      <header className="a-head" data-in>
        <div className="tt">
          <span className="lbl live">
            <Eq />
            {t("social.voice.inVoice")}
          </span>
          <h2>{t("social.voice.title", { name: title })}</h2>
          <span className="sub">
            <span>{t("social.voice.count", { n: members.length, max: MAX_CALL })}</span>
            {here && (
              <>
                {" · "}
                <span className="mono">
                  <CallClock since={here.since} />
                </span>
              </>
            )}
          </span>
        </div>
        <div className="acts">
          <Button size="sm" variant="outline" onClick={onChat}>
            <MsgIcon />
            {t("social.voice.openChat")}
          </Button>
        </div>
      </header>
      {!aec && (
        <div className="vwarn">
          <AlertIcon />
          <span>{t("social.voice.headphones")}</span>
        </div>
      )}
      {err && (
        <div className="vwarn bad" role="alert">
          <AlertIcon />
          <span>{t(`social.voice.err.${err}`)}</span>
        </div>
      )}
      <div className="a-voice">
        {members.map((m, i) => {
          const p = presence[m.nodeId];
          const game = i === 0 ? ownGame : p?.online ? p.game : null;
          return (
            <div key={m.nodeId} className="vt-in" data-in style={{ "--i": i } as CSSProperties}>
              <VoiceTile
                member={m}
                me={i === 0}
                name={names[m.nodeId] ?? t("social.unknown")}
                game={game}
                artUrl={art(game)}
              />
            </div>
          );
        })}
      </div>
      <div className="vdock">
        <Button
          variant="icon"
          className={muted ? "on" : undefined}
          aria-pressed={muted}
          aria-label={t(muted ? "social.voice.unmute" : "social.voice.mute")}
          onClick={() => void setVoiceMuted(!muted).catch(fail)}
        >
          {muted ? <MicOffIcon /> : <MicIcon />}
        </Button>
        <Button
          variant="icon"
          className={deaf ? "on" : undefined}
          aria-pressed={deaf}
          aria-label={t(deaf ? "social.voice.undeafen" : "social.voice.deafen")}
          onClick={() => void setVoiceDeaf(!deaf).catch(fail)}
        >
          {deaf ? <HeadOffIcon /> : <HeadIcon />}
        </Button>
        <Button variant="outline" onClick={() => void socialInvitePrisma(conv).catch(fail)}>
          <PadIcon />
          {t("social.conv.invite")}
        </Button>
        {onFiles && (
          <Button variant="outline" onClick={onFiles}>
            <FilesIcon />
            {t("prisma.files.openPanel")}
          </Button>
        )}
        <Button variant="outline" className="danger" onClick={() => void leaveVoice().catch(fail)}>
          <LeaveIcon />
          {t("social.voice.leave")}
        </Button>
      </div>
    </div>
  );
}
