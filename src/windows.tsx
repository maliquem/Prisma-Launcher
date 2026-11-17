import type { ReactElement } from "react";
import App from "./App";
import { FriendsWindow } from "./desktop/friends/FriendsWindow";
import { NoticeWindow } from "./social/notify/NoticeWindow";

import { VoiceHudWindow } from "./social/voice/VoiceHudWindow";

export { FriendsWindow, NoticeWindow, VoiceHudWindow };

/** O que montar em cada janela, pelo rótulo do Tauri. */
export function pickRoot(label: string): ReactElement {
  switch (label) {
    case "avisos":
      return <NoticeWindow />;
    case "hud-voz":
      return <VoiceHudWindow />;
    case "amigos":
      return <FriendsWindow />;
    default:
      return <App />;
  }
}
