import { useRef, type ReactNode } from "react";
import { useT } from "../../data/i18n";
import { fileName, StoreChoiceProvider, type LaunchAnswer, type LaunchAsk } from "../../desktop/grid/storeChoice";
import { whenText } from "../../desktop/saves/parts";
import { useFocusAction } from "../focus/Focus";
import { HintBar } from "../ui/HintBar";
import { useLayer } from "./layer";

function Item({ label, sub, i, onPress }: { label: string; sub?: string; i: number; onPress(): void }) {
  const ref = useRef<HTMLLIElement>(null);
  useFocusAction(ref, (a) => {
    if (a !== "confirm") return false;
    onPress();
    return true;
  });
  return (
    <li ref={ref} data-f role="button" style={{ "--k": i } as React.CSSProperties}>
      {label}
      {sub && <span className="tv-pick-file"> {sub}</span>}
    </li>
  );
}

/**
 * Gaveta "Jogar em qual loja?", "Começar em qual disco?" ou "Qual save manter?": A escolhe (o primeiro já vem
 * focado), B volta sem abrir.
 */
function StorePick({ ask, onPick }: { ask: LaunchAsk; onPick(s: LaunchAnswer): void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, () => onPick(null));
  const disc = ask.mode === "disc";
  const save = ask.mode === "save";
  const install = ask.mode === "install";
  const items: { key: string; label: string; sub?: string; pick: LaunchAnswer }[] =
    ask.mode === "disc"
      ? ask.discs.map((d, i) => ({ key: `d${i}`, label: t("discPick.disc", { n: i + 1 }), sub: fileName(d), pick: i }))
      : ask.mode === "save"
        ? [
            { key: "local", label: t("saves.keep.local"), sub: t("saves.keep.localWhen", { when: whenText(ask.localChangedAt, t) }), pick: "local" },
            { key: "remote", label: ask.slot.pc, sub: t("saves.keep.remoteWhen", { when: whenText(ask.slot.at, t) }), pick: "remote" },
          ]
        : ask.options.map((s) => ({ key: String(s.id), label: t(`source.${s.source}`), pick: s }));
  return (
    <div ref={ref} className="tv-ov tv-menu" data-testid={disc ? "tv-disc-pick" : save ? "tv-save-keep" : "tv-store-pick"}>
      <div className="tv-dim" />
      <nav className="tv-drawer right" aria-label={t(disc ? "discPick.discs" : save ? "saves.keep.choices" : "storePick.stores")}>
        <h2>{t(disc ? "discPick.title" : save ? "saves.keep.title" : install ? "storePick.installTitle" : "storePick.playTitle")}</h2>
        <div className="tv-sub">{save ? t("saves.keep.message", { name: ask.name, pc: ask.slot.pc }) : ask.name}</div>
        <ul>
          {items.map((it, i) => (
            <Item key={it.key} i={i} label={it.label} sub={it.sub} onPress={() => onPick(it.pick)} />
          ))}
        </ul>
        {!disc && !save && <div className="tv-sub tv-pick-hint">{t("storePick.hint")}</div>}
      </nav>
      <HintBar
        items={[
          ["confirm", t(install ? "tv.install" : "tv.play")],
          ["back", t("tv.back")],
        ]}
      />
    </div>
  );
}

/** Na tela cheia, a escolha da loja ou do disco é uma gaveta guiada pelo controle. */
export function TvStoreChoice({ children }: { children: ReactNode }) {
  return (
    <StoreChoiceProvider view={(ask, answer) => ask && <StorePick ask={ask} onPick={answer} />}>
      {children}
    </StoreChoiceProvider>
  );
}
