import { useT, type t as T } from "../data/i18n";
import { Avatar } from "./Avatar";

/** Até 3 nomes; com 4 ou mais, "Várias pessoas estão escrevendo". */
export function typingText(names: string[], t: typeof T): string {
  const [a, b, c] = names;
  switch (names.length) {
    case 0:
      return "";
    case 1:
      return t("social.typing.one", { a });
    case 2:
      return t("social.typing.two", { a, b });
    case 3:
      return t("social.typing.three", { a, b, c });
    default:
      return t("social.typing.many");
  }
}

type Props = {
  typers: { nodeId: string; name: string }[];
  size?: "desk" | "tv";
};

/** Pílula "fulano está escrevendo" sobre a caixa de texto: as fotinhas saltam e os pontinhos fazem onda. */
export function Typing({ typers, size = "desk" }: Props) {
  const t = useT();
  const text = typingText(typers.map((p) => p.name), t);
  const sz = size === "tv" ? 32 : 20;
  return (
    <div className={`typing${typers.length ? " on" : ""}`} aria-live="polite">
      <span className="tstack">
        {typers.slice(0, 3).map((p) => (
          <Avatar decorative key={p.nodeId} id={p.nodeId} name={p.name} size={sz} />
        ))}
      </span>
      <span className="tdots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span>{text}</span>
    </div>
  );
}
