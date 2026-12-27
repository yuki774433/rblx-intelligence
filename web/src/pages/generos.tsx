import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { GenreStats } from "../../../shared/types.ts";
import { Delta, Loading, Score, Source } from "../components/ui.tsx";
import { useGenres } from "../lib/data.ts";
import { dec, int, NONE, pct, short } from "../lib/format.ts";
import { href } from "../lib/state.ts";

export const VERDICT: Record<GenreStats["verdict"], { label: string; help: string }> = {
  oportunidade: { label: "Oportunidade", help: "Nota de oportunidade alta e saturação moderada" },
  aquecido: { label: "Aquecido", help: "Jogos novos puxam o público, com muita gente entrando ao mesmo tempo" },
  disputado: { label: "Disputado", help: "Nem fácil nem fechado: depende da execução" },
  saturado: { label: "Saturado", help: "Muita concorrência ou público preso em poucos jogos, sem folga para compensar" },
  nicho: { label: "Nicho", help: "Menos de 0,4% do público do mercado" },
  "amostra-pequena": { label: "Amostra pequena", help: "Menos de 8 jogos ativos: sem nota" },
};
export const VerdictTag = ({ verdict }: { verdict: GenreStats["verdict"] }) => <span className={`verdict v-${verdict}`} title={VERDICT[verdict].help}>{VERDICT[verdict].label}</span>;

type Key = "ccu" | "active" | "medianCcu" | "top3Share" | "entrantSuccess" | "novelty" | "g7" | "saturation" | "opportunity";
const COLS: { key: Key; label: string; help: string; cell: (g: GenreStats) => React.ReactNode }[] = [
  { key: "ccu", label: "Jogadores", help: "Soma do público dos jogos ativos", cell: (g) => short(g.ccu) },
  { key: "active", label: "Jogos ativos", help: "Com 5 ou mais jogadores", cell: (g) => int(g.active) },
  { key: "medianCcu", label: "Jogo mediano", help: "Metade dos jogos ativos tem mais público que isto", cell: (g) => short(g.medianCcu) },
  { key: "top3Share", label: "Top 3", help: "Parte do público nos três maiores", cell: (g) => pct(g.top3Share) },
  { key: "entrantSuccess", label: "Estreias que vingam", help: `Jogos de 14 a 180 dias que seguram ${TRACTION_CCU} jogadores ou mais`, cell: (g) => (g.entrantCount < 5 ? <span className="none" title={`${g.entrantCount} estreias na base`}>poucas</span> : pct(g.entrantSuccess)) },
  { key: "novelty", label: "Peso dos novos", help: "Público em jogos com menos de 90 dias, comparado ao mercado. 1 é igual à média", cell: (g) => (g.novelty == null ? NONE : `${dec(g.novelty)}x`) },
  { key: "g7", label: "Tendência", help: "7 dias, ou 24 h enquanto não há uma semana de dados, na mesma cesta de jogos", cell: (g) => <Delta value={g.g7 ?? g.g24} empty="Aguardando" /> },
  { key: "saturation", label: "Saturação", help: "0 a 100, relativa aos outros gêneros", cell: (g) => <Score value={g.saturation} tone="heat" /> },
  { key: "opportunity", label: "Oportunidade", help: "0 a 100, relativa aos outros gêneros", cell: (g) => <Score value={g.opportunity} /> },
];

export default function Generos() {
  const { data, error } = useGenres();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(["simulator"]));
  const [sort, setSort] = useState<{ key: Key; asc: boolean }>({ key: "ccu", asc: false });
  const tree = useMemo(() => {
    const order = (a: GenreStats, b: GenreStats) => {
      const va = sort.key === "g7" ? (a.g7 ?? a.g24) : a[sort.key];
      const vb = sort.key === "g7" ? (b.g7 ?? b.g24) : b[sort.key];
      return va == null ? 1 : vb == null ? -1 : (va - vb) * (sort.asc ? 1 : -1);
    };
    const all = data ?? [];
    return all.filter((g) => !g.parent && g.games).sort(order).map((family) => ({ family, children: all.filter((g) => g.parent === family.tag && g.games).sort(order) }));
  }, [data, sort]);
  if (!data) return <Loading error={error} />;
  const flip = (tag: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(tag)) n.add(tag); return n; });
  const everything = tree.every((t) => open.has(t.family.tag));
  const row = (g: GenreStats, child: boolean) => COLS.map((c) => <td key={c.key} className="num">{c.cell(g)}</td>).concat(<td key="v">{child || g.verdict !== "nicho" ? <VerdictTag verdict={g.verdict} /> : <VerdictTag verdict="nicho" />}</td>);

  return (
    <>
      <div className="headline slim">
        <h1>{tree.length} famílias e {tree.reduce((n, t) => n + t.children.length, 0)} subgêneros com jogos na base</h1>
        <p>Abra uma família para ver os subgêneros. Clique no nome para o estudo completo. <Source of="calculated" /></p>
      </div>
      <div className="scroll panel flat">
        <table className="tree">
          <thead><tr>
            <th><button onClick={() => setOpen(everything ? new Set() : new Set(tree.map((t) => t.family.tag)))}>{everything ? "Fechar todos" : "Abrir todos"}</button></th>
            {COLS.map((c) => <th key={c.key} className="num" aria-sort={sort.key === c.key ? (sort.asc ? "ascending" : "descending") : undefined}><button title={c.help} onClick={() => setSort({ key: c.key, asc: sort.key === c.key ? !sort.asc : c.key === "saturation" || c.key === "top3Share" })}>{c.label}{sort.key === c.key ? (sort.asc ? " ↑" : " ↓") : ""}</button></th>)}
            <th>Leitura</th>
          </tr></thead>
          {tree.map(({ family, children }) => (
            <tbody key={family.tag}>
              <tr className="family">
                <th scope="row">
                  <button className="twist" aria-expanded={open.has(family.tag)} aria-label={`Subgêneros de ${family.label}`} disabled={!children.length} onClick={() => flip(family.tag)}><ChevronRight size={18} /></button>
                  <a href={href("genero", family.tag)}>{family.label}</a>
                </th>
                {row(family, false)}
              </tr>
              {open.has(family.tag) && children.map((c) => (
                <tr key={c.tag} className="child"><th scope="row"><a href={href("genero", c.tag)}>{c.label}</a><small>{c.description}</small></th>{row(c, true)}</tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}
