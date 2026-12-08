import { useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { useT } from "../../data/i18n";
import { socialInvitePrisma } from "../../data/social/api";
import { useAudioDevices, useSocialSettings, useSocialStatus } from "../../data/social/queries";
import type { PresenceView, ShareAccess } from "../../data/social/types";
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
import { GearIcon } from "../../ui/icons";
import Popover from "../../ui/Popover";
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
import { VoiceSettingsDialog } from "./VoiceSettingsDialog";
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
  /** Clique com o botão direito sobre outro participante da chamada. */
  onPeerContextMenu?(nodeId: string, name: string, e: MouseEvent): void;
};

/** A chamada aberta: "Em voz" com o cronômetro, quadros de quem está nela e os botões embaixo. */
export function VoicePane({ conv, title, names, onChat, presence = {}, myGame, onFiles, onPeerContextMenu }: Props) {
  const t = useT();
  const call = useVoiceCall();
  const deaf = useVoiceDeaf();
  const err = useVoiceError();
  const devAec = useAudioDevices().data?.echoCancel ?? true;
  const settings = useSocialSettings().data;
  const setAec = settings?.echoCancel ?? true;
  const aec = devAec && setAec;
  const statusGame = useSocialStatus().data?.myGame ?? null;
  const ownGame = myGame === undefined ? statusGame : myGame;
  const art = useGameArt();
  const here = call?.conv === conv ? call : null;
  const members = here?.members ?? [];
  const muted = members[0]?.muted ?? false;
  const fail = useErrorToast();
  const [shareMenu, setShareMenu] = useState(false);
  const [voiceSetOpen, setVoiceSetOpen] = useState(false);
  const shareRef = useRef<HTMLButtonElement>(null);

  const share = (mode: ShareAccess) => {
    setShareMenu(false);
    void socialInvitePrisma(conv, mode).catch(fail);
  };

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
          const peerName = names[m.nodeId] ?? t("social.unknown");
          const localMuted = i > 0 && !!settings?.peerMutes?.[m.nodeId];
          return (
            <div
              key={m.nodeId}
              className="vt-in"
              data-in
              style={{ "--i": i } as CSSProperties}
              onContextMenu={
                i > 0 && onPeerContextMenu
                  ? (e) => {
                      e.preventDefault();
                      onPeerContextMenu(m.nodeId, peerName, e);
                    }
                  : undefined
              }
            >
              <VoiceTile
                member={{ ...m, muted: m.muted || localMuted }}
                me={i === 0}
                name={peerName}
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
        <Button
          ref={shareRef}
          variant="outline"
          aria-haspopup="menu"
          aria-expanded={shareMenu}
          onClick={() => setShareMenu((v) => !v)}
        >
          <PadIcon />
          {t("social.conv.invite")}
        </Button>
        <Popover open={shareMenu} onClose={() => setShareMenu(false)} anchorRef={shareRef} placement="top-start">
          <div className="cmenu" role="menu" aria-label={t("social.conv.invite")}>
            <button type="button" role="menuitem" className="cmenu-item" onClick={() => share("watch")}>
              <PadIcon />
              {t("social.share.watchMode")}
            </button>
            <button type="button" role="menuitem" className="cmenu-item" onClick={() => share("play")}>
              <PadIcon />
              {t("social.share.playMode")}
            </button>
          </div>
        </Popover>
        {onFiles && (
          <Button variant="outline" onClick={onFiles}>
            <FilesIcon />
            {t("prisma.files.openPanel")}
          </Button>
        )}
        <Button
          variant="icon"
          aria-label={t("social.voice.settings")}
          title={t("social.voice.settings")}
          onClick={() => setVoiceSetOpen(true)}
        >
          <GearIcon size={18} />
        </Button>
        <Button variant="outline" className="danger" onClick={() => void leaveVoice().catch(fail)}>
          <LeaveIcon />
          {t("social.voice.leave")}
        </Button>
      </div>
      <VoiceSettingsDialog open={voiceSetOpen} onClose={() => setVoiceSetOpen(false)} />
    </div>
  );
}
