import { createContext, useContext, useId, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

/** Busca da página (vazia fora das Configurações, como na Boas-vindas: tudo aparece). */
export const SearchQuery = createContext("");
/** Títulos da categoria e do grupo em volta, que também valem na busca. */
const Where = createContext("");

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Cada palavra da busca aparece no texto, sem acento e sem caixa. */
export function matches(text: string, query: string): boolean {
  const t = norm(text);
  return norm(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => t.includes(w));
}

/** Uma opção: some quando a busca não bate com o texto dela nem com o grupo e a categoria. */
export function Opt({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const query = useContext(SearchQuery);
  const where = useContext(Where);
  const ref = useRef<HTMLDivElement | null>(null);
  // Pelo texto na tela: pega rótulos, dicas e as escolhas sem repetir cada um em props.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.hidden = !matches(`${where} ${el.textContent ?? ""}`, query);
  });
  return (
    <div ref={ref} className={`set-field set-opt${className ? ` ${className}` : ""}`} {...rest}>
      {children}
    </div>
  );
}

/**
 * Linha de opção: nome e dica à esquerda, controle à direita (`stack`: controle embaixo).
 * Fora das Configurações (Boas-vindas) fica empilhada como antes: nome, controle, dica.
 */
export function Row({
  name,
  hint,
  htmlFor,
  stack,
  nameHidden,
  children,
  ...rest
}: {
  name: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  stack?: boolean;
  /** O controle já tem o nome (segmentado com aria-label): o texto visível não é lido duas vezes. */
  nameHidden?: boolean;
  children?: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <Opt {...rest} data-stack={stack || undefined}>
      <div className="set-opt-text">
        {htmlFor ? (
          <label className="set-label set-name mono" htmlFor={htmlFor}>
            {name}
          </label>
        ) : (
          <span className="set-label set-name mono" aria-hidden={nameHidden || undefined}>
            {name}
          </span>
        )}
        {hint && <p className="set-hint">{hint}</p>}
      </div>
      <div className="set-ctl">{children}</div>
    </Opt>
  );
}

/** Caixa de seleção numa linha; `sub` recua e apaga quando a opção de cima está desligada. */
export function Check({
  label,
  hint,
  checked,
  disabled = false,
  sub,
  extra,
  onChange,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  sub?: boolean;
  /** Botão ao lado do nome (fora do <label>: clicar nele não marca a caixa). */
  extra?: ReactNode;
  onChange: (on: boolean) => void;
}) {
  const hintId = useId();
  const box = (
    <label className="edit-check" data-disabled={disabled}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
  return (
    <Opt className="set-chk" data-sub={sub || undefined}>
      {extra ? (
        <div className="set-row">
          {box}
          {extra}
        </div>
      ) : (
        box
      )}
      {hint && (
        <p className="set-hint" id={hintId}>
          {hint}
        </p>
      )}
    </Opt>
  );
}

/** Grupo de opções: rótulo mono sobre a linha. `bare`: sem o rótulo, para a Boas-vindas, cujo passo já tem título. */
export function Group({
  title,
  extra,
  bare,
  children,
}: {
  title: string;
  extra?: ReactNode;
  bare?: boolean;
  children: ReactNode;
}) {
  const where = useContext(Where);
  const id = useId();
  if (bare) return <>{children}</>;
  return (
    <div className="set-group" role="group" aria-labelledby={id}>
      <div className="set-group-head">
        <h3 className="set-group-title mono" id={id}>
          {title}
        </h3>
        {extra}
      </div>
      <Where.Provider value={`${where} ${title}`}>{children}</Where.Provider>
    </div>
  );
}

/** Categorias da página, na ordem do índice. */
export const CATEGORIES = [
  { id: "general", title: "settings.general" },
  { id: "appearance", title: "settings.appearance" },
  { id: "library", title: "settings.library" },
  { id: "emulators", title: "emu.title" },
  { id: "integrations", title: "settings.integrations" },
  { id: "saves", title: "settings.saves" },
  { id: "social", title: "settings.social" },
  { id: "advanced", title: "settings.advanced" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const catNumber = (id: CategoryId) =>
  String(CATEGORIES.findIndex((c) => c.id === id) + 1).padStart(2, "0");

/** Uma categoria da página: título numerado (destino do índice) e os grupos. */
export function Category({ id, title, children }: { id: CategoryId; title: string; children?: ReactNode }) {
  return (
    <section className="set-cat" id={`set-${id}`} aria-labelledby={`set-${id}-h`}>
      <h2 className="set-cat-title" id={`set-${id}-h`} tabIndex={-1}>
        <span className="mono" aria-hidden>
          {catNumber(id)}
        </span>
        {title}
      </h2>
      <Where.Provider value={title}>{children}</Where.Provider>
    </section>
  );
}
