import type { ReactElement } from "react";
import App from "./App";
import { NoticeWindow } from "./social/notify/NoticeWindow";
import { OverlayWindow } from "./overlay/OverlayWindow";

import { VoiceHudWindow } from "./social/voice/VoiceHudWindow";

export { NoticeWindow, VoiceHudWindow };

/** O que montar em cada janela, pelo rótulo do Tauri. */
export function pickRoot(label: string): ReactElement {
  switch (label) {
    case "avisos":
      return <NoticeWindow />;
    case "hud-voz":
      return <VoiceHudWindow />;
    case "overlay":
      return <OverlayWindow />;
    default:
      return <App />;
  }
}
