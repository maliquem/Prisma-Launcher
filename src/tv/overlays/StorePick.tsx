import { useRef, type ReactNode } from "react";
import { useT } from "../../data/i18n";
import type { StoreRef } from "../../data/types";
import { StoreChoiceProvider, type StoreAsk } from "../../desktop/grid/storeChoice";
import { useFocusAction } from "../focus/Focus";
import { HintBar } from "../ui/HintBar";
import { useLayer } from "./layer";

function Item({ label, i, onPress }: { label: string; i: number; onPress(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <li ref={ref} data-f role="button" style={{ "--k": i } as React.CSSProperties} onClick={onPress}>
      {label}
    </li>
  );
}

/** Gaveta "Jogar em qual loja?": A escolhe, B volta sem abrir. */
function StorePick({ ask, onPick }: { ask: StoreAsk; onPick(s: StoreRef | null): void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, () => onPick(null));
  const launch = ask.mode === "launch";
  return (
    <div ref={ref} className="tv-ov tv-menu" data-testid="tv-store-pick">
      <div className="tv-dim" />
      <nav className="tv-drawer right" aria-label={t("storePick.stores")}>
        <h2>{t(launch ? "storePick.playTitle" : "storePick.installTitle")}</h2>
        <div className="tv-sub">{ask.name}</div>
        <ul>
          {ask.options.map((s, i) => (
            <Item
              key={s.id}
              i={i}
              label={t(`source.${s.source}`)}
              onPress={() => onPick(s)}
            />
          ))}
        </ul>
        <div className="tv-sub tv-pick-hint">{t("storePick.hint")}</div>
      </nav>
      <HintBar
        items={[
          ["confirm", t(launch ? "tv.play" : "tv.install")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}

/** Na tela cheia, a escolha da loja é uma gaveta guiada pelo controle. */
export function TvStoreChoice({ children }: { children: ReactNode }) {
  return (
    <StoreChoiceProvider view={(ask, answer) => ask && <StorePick ask={ask} onPick={answer} />}>
      {children}
    </StoreChoiceProvider>
  );
}
