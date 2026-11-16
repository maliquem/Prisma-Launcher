import { useCallback } from "react";
import { useT } from "../data/i18n";
import { useScreenMode } from "../data/screenMode";
import { LibraryProvider } from "../desktop/LibraryContext";
import { FocusProvider, useFocus } from "./focus/Focus";
import { FocusRing } from "./focus/FocusRing";
import type { Action } from "./input/pad";
import { InputProvider } from "./input/useInput";
import { Stage } from "./Stage";
import { HintBar } from "./ui/HintBar";
import "./tv.css";

const DIRS = new Set<Action>(["up", "down", "left", "right"]);

/** Tranco curto quando não há para onde ir. */
function bump(el: HTMLElement | null) {
  el?.animate?.([{ translate: "0" }, { translate: "6px" }, { translate: "-4px" }, { translate: "0" }], {
    duration: 220,
  });
}

function Tv() {
  const t = useT();
  const { exit } = useScreenMode();
  const focus = useFocus();

  // Ordem (ledger): handler do elemento em foco, depois direções no foco, depois a tela do topo.
  const onAction = useCallback(
    (a: Action) => {
      if (focus.act(a)) return;
      if (DIRS.has(a)) {
        if (!focus.move(a as "up" | "down" | "left" | "right")) bump(focus.focused);
      }
    },
    [focus],
  );

  return (
    <InputProvider onAction={onAction} onExitHold={() => void exit()}>
      <Stage>
        <main className="tv-screen" aria-label={t("tv.home")} />
        <FocusRing />
        <HintBar items={[["confirm", t("tv.home")]]} />
      </Stage>
    </InputProvider>
  );
}

/** Tela cheia para controle: biblioteca compartilhada com o desktop, entrada e foco próprios. */
export default function TvApp() {
  return (
    <LibraryProvider>
      <FocusProvider>
        <Tv />
      </FocusProvider>
    </LibraryProvider>
  );
}
