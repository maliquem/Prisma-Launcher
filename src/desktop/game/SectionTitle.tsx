/** Título de seção numerado: o número sai na cor primária. */
export default function SectionTitle({ n, children }: { n: string; children: string }) {
  return (
    <h3 className="section-title mono">
      <span className="section-num">{n}</span> {children}
    </h3>
  );
}
