import type { ReactNode } from "react";

/** Título de seção numerado: o número sai na cor primária; `action` vai para a ponta direita. */
export default function SectionTitle({ n, children, action }: { n: string; children: string; action?: ReactNode }) {
  const title = (
    <h3 className="section-title mono">
      <span className="section-num">{n}</span> {children}
    </h3>
  );
  if (!action) return title;
  return (
    <div className="section-head">
      {title}
      {action}
    </div>
  );
}
