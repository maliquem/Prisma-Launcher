import { AnimatePresence } from "motion/react";
import { useEffect, useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useSocialSettings } from "../../data/social/queries";
import DialogFrame from "../../desktop/edit/DialogFrame";
import { VoiceSettings } from "../../desktop/settings/VoiceSettings";
import Button from "../../ui/Button";
import { AlertIcon } from "../../ui/icons";

/** Diálogo de configurações de voz dentro de Amigos (reaproveita VoiceSettings com volume por amigo). */
export function VoiceSettingsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const ready = !!useSocialSettings(open).data;
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!open) setErr("");
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <DialogFrame
          key="voice-settings"
          title={t("social.voice.settings")}
          onClose={onClose}
          wide
          ready={ready}
          className="soc-dlg voice-set-dlg"
        >
          <div className="voice-set">
            {err && (
              <p className="err-text" role="alert">
                <AlertIcon />
                {err}
              </p>
            )}
            <VoiceSettings fail={(e) => setErr(errorText(e, t))} showFriendVolumes idPrefix="friends-voice" />
          </div>
          <footer className="soc-foot">
            <Button variant="solid" onClick={onClose}>
              {t("common.close")}
            </Button>
          </footer>
        </DialogFrame>
      )}
    </AnimatePresence>
  );
}
