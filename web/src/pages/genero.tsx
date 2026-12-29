import { ArrowLeft } from "lucide-react";
import { useMemo } from "react";
import { inGenre } from "../../../shared/query.ts";
import { familyOf, genreDef, MECHANICS, THEMES } from "../../../shared/taxonomy.ts";
import { OPPORTUNITY_WEIGHTS, TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { GameRow } from "../../../shared/types.ts";
import { timeViews } from "../charts/game-charts.tsx";
import { categoryViews } from "../charts/kinds.tsx";
import type { BarRow } from "../components/ui.tsx";
import type { Views } from "../components/chart-tools.tsx";
import { Delta, Empty, GameLink, Loading, Panel, Score, Spark, Stat } from "../components/ui.tsx";
import { useCatalog, useGenres, useSophistication, useTrends } from "../lib/data.ts";
import { age, dec, int, month, pct, short } from "../lib/format.ts";
import { explore, href } from "../lib/state.ts";
import { VERDICT, VerdictTag } from "./generos.tsx";
import { StageMark } from "./sofisticacao.tsx";

const COMPONENTS: [keyof typeof OPPORTUNITY_WEIGHTS, string, string][] = [
  ["demand", "Demanda por jogo", "Público do jogo mediano e dos 10% melhores"],
  ["entry", "Facilidade de entrar", `Parte das estreias que segura ${TRACTION_CCU} jogadores`],
  ["openness", "Abertura", "Quanto do público não está preso nos 3 maiores"],
  ["growth", "Movimento", "Crescimento e peso dos jogos novos"],
  ["engagement", "Engajamento", "Aprovação e tempo por visita"],
];
const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;

export default function Genero({ tag }: { tag: string }) {
  const { data: catalog } = useCatalog();
  const { data: genres, error } = useGenres();
  const { data: trends } = useTrends();
  const stages = useSophistication()?.genres;
  const def = genreDef(tag);
  const games = useMemo(() => (catalog?.rows ?? []).filter((r) => inGenre(r, tag) && (r.ccu ?? 0) >= 5).sort((a, b) => ccuOf(b) - ccuOf(a)), [catalog, tag]);
  if (!def) return <Empty title="Esse gênero não existe"><a href={href("generos")}>Ver todos os gêneros</a></Empty>;
  if (!catalog || !genres || !trends) return <Loading error={error} />;
  const g = genres.find((x) => x.tag === tag);
  if (!g?.games) return <Empty title={`Nenhum jogo de ${def.label} na base`}><a href={href("generos")}>Ver todos os gêneros</a></Empty>;

  const own = stages?.find((s) => s.tag === tag);
  const children = genres.filter((x) => x.parent === tag && x.games).sort((a, b) => b.ccu - a.ccu);
  const market = catalog.rows.filter((r) => (r.ccu ?? 0) >= 5);
  const usage = (defs: { id: string; label: string }[], pick: (r: GameRow) => string[]) => {
    const all = defs.map((d) => {
      const n = games.filter((r) => pick(r).includes(d.id)).length;
      const base = market.filter((r) => pick(r).includes(d.id)).length / Math.max(market.length, 1);
      return { key: d.id, label: d.label, n, value: n / Math.max(games.length, 1), note: base > 0.01 ? `${pct(base)} no mercado` : undefined };
    });
    return { rows: all.filter((r) => r.value >= 0.04).sort((x, y) => y.value - x.value).slice(0, 10), parts: all.map((r) => ({ label: r.label, value: r.n })) };
  };
  const mechanics = usage(MECHANICS, (r) => r.mechanics);
  const themes = usage(THEMES, (r) => r.themes);
  const fresh = games.filter((r) => r.ageDays <= 180).slice(0, 8);
  const series = trends.tagSeries.find((s) => s.tag === tag);
  const wave = trends.creationWaves.find((w) => w.tag === tag);
  const buckets: [string, number, number][] = [["5 a 49", 5, 50], ["50 a 199", 50, 200], ["200 a 999", 200, 1000], ["1.000 a 9.999", 1000, 10_000], ["10 mil ou mais", 10_000, Infinity]];

  return (
    <>
      <div className="headline slim">
        <p className="crumb"><a href={href("generos")}><ArrowLeft size={15} aria-hidden /> Gêneros</a>{g.parent && <> / <a href={href("genero", familyOf(tag))}>{genreDef(g.parent)?.label}</a></>}</p>
        <h1>{g.label} <VerdictTag verdict={g.verdict} />{own && <StageMark stage={own.stage} link={tag} />}</h1>
        <p>{g.description} {VERDICT[g.verdict].help}.</p>
      </div>
      <dl className="stats six">
        <Stat label="Jogando agora" value={short(g.ccu)} note={`${pct(g.share, 1)} do mercado acompanhado`} />
        <Stat label="Jogos ativos" value={int(g.active)} note={`${int(g.new90)} com menos de 90 dias`} />
        <Stat label="Jogo mediano" value={int(g.medianCcu)} note={`Os 10% melhores passam de ${short(g.p90Ccu)}`} />
        <Stat label="Os 3 maiores têm" value={pct(g.top3Share)} note={`Disputa equivale a ${dec(g.effective)} jogos iguais`} />
        <Stat label="Estreias que vingam" value={g.entrantCount >= 5 ? pct(g.entrantSuccess) : "Poucas"} note={`${int(g.entrantCount)} jogos de 14 a 180 dias`} />
        <Stat label="Tendência" value={<Delta value={g.g7 ?? g.g24} empty="Aguardando" />} note={g.g7 != null ? `7 dias, ${int(g.panel7)} jogos` : g.g24 != null ? `24 h, ${int(g.panel24)} jogos` : "Precisa de 2 dias"} />
      </dl>

      <div className="grid">
        <Panel title="De onde vem a nota" source="calculated" className="span-5" sub="Cada parte é a posição do gênero entre os outros do mesmo nível, de 0 a 100."
          views={g.components ? categoryViews({
            id: "partes-da-nota", label: "Partes da nota", max: 100, format: (v) => String(v), rows: COMPONENTS.map(([k, label, note]) => ({ key: k, label, note, value: g.components![k] })),
            pie: {
              note: `Quantos pontos cada parte pôs na nota de oportunidade (${g.opportunity}). As partes têm pesos diferentes.`, format: (v) => `${dec(v)} pontos`,
              parts: COMPONENTS.map(([k, label]) => ({ label, value: g.components![k] * OPPORTUNITY_WEIGHTS[k] })),
            },
          }) : undefined}>
          {g.components
            ? <div className="verdict-line"><span>Oportunidade <Score value={g.opportunity} /></span><span>Saturação <Score value={g.saturation} tone="heat" /></span></div>
            : <Empty title="Sem nota">São precisos 8 jogos ativos. Este gênero tem {g.active}.</Empty>}
        </Panel>
        <Panel title="Tamanho dos jogos ativos" source="verified" className="span-7" sub="Quantos jogos existem em cada faixa de público."
          views={categoryViews({
            id: "tamanho-dos-jogos", label: "Jogos por faixa de público", format: (v) => int(v), pie: { note: "Cada fatia é a parte dos jogos ativos que tem esse público.", ordered: true, format: (v) => `${int(v)} jogos` },
            rows: buckets.map(([label, lo, hi]) => ({ key: label, label, value: games.filter((r) => ccuOf(r) >= lo && ccuOf(r) < hi).length })),
          })} />
      </div>

      {children.length > 0 && (
        <Panel title="Subgêneros" source="calculated">
          <div className="scroll"><table>
            <thead><tr><th>Subgênero</th><th className="num">Jogadores</th><th className="num">Ativos</th><th className="num">Mediano</th><th className="num">Oportunidade</th><th className="num">Saturação</th><th>Leitura</th><th>Sofisticação</th></tr></thead>
            <tbody>{children.map((c) => { const s = stages?.find((x) => x.tag === c.tag); return <tr key={c.tag}><td><a href={href("genero", c.tag)}>{c.label}</a></td><td className="num">{short(c.ccu)}</td><td className="num">{int(c.active)}</td><td className="num">{int(c.medianCcu)}</td><td className="num"><Score value={c.opportunity} /></td><td className="num"><Score value={c.saturation} tone="heat" /></td><td><VerdictTag verdict={c.verdict} /></td><td>{s ? <StageMark stage={s.stage} link={c.tag} /> : <span className="none">poucos jogos</span>}</td></tr>; })}</tbody>
          </table></div>
        </Panel>
      )}

      {series && series.points.length >= 5 && (
        <Panel title="Fatia do mercado ao longo do tempo" source="calculated" sub={`${int(series.games)} jogos do gênero divididos pelo público total de cada dia, com histórico importado. A fatia não sobe em fim de semana e férias, quando todos os jogos crescem juntos.`}
          table={{ head: ["Dia", "Fatia"], rows: [...series.points].reverse().map(([t, v]) => [new Date(t * 1000).toLocaleDateString("pt-BR", { timeZone: "UTC" }), pct(v, 2)]) }}
          views={timeViews({ id: "fatia-do-genero", daily: true, share: true, name: g.label, points: series.points.map(([t, ccu]) => ({ t, ccu })) })} />
      )}

      <Panel title="Líderes" source="verified" actions={<button className="ghost" onClick={() => explore({ genre: tag })}>Ver os {int(games.length)}</button>}>
        <GameTable rows={games.slice(0, 12)} />
      </Panel>
      {fresh.length > 0 && <Panel title="Estreias com mais público" source="verified" sub="Criados nos últimos 180 dias."><GameTable rows={fresh} /></Panel>}

      <div className="grid">
        <Panel title="Mecânicas mais citadas" source="calculated" className="span-6" sub="Parte dos jogos ativos cuja descrição menciona cada mecânica." views={mechanics.rows.length ? usageViews("mecanicas-do-genero", "Mecânicas citadas", mechanics) : undefined}>
          {!mechanics.rows.length && <Empty title="Nenhuma mecânica se destaca" />}
        </Panel>
        <Panel title="Temas mais usados" source="calculated" className="span-6" sub="Um jogo pode ter mais de um tema." views={themes.rows.length ? usageViews("temas-do-genero", "Temas usados", themes) : undefined}>
          {!themes.rows.length && <Empty title="Nenhum tema se destaca" />}
        </Panel>
      </div>
      {wave && (
        <Panel title="Quando os jogos ativos foram criados" source="verified" sub="Jogos criados por mês que ainda têm público. Os que fracassaram e sumiram não entram na conta."
          views={monthViews("criacao-do-genero", wave.months)} />
      )}
    </>
  );
}

/** Um jogo cita várias mecânicas: a pizza divide as citações, não os jogos. */
const usageViews = (id: string, label: string, { rows, parts }: { rows: BarRow[]; parts: { label: string; value: number }[] }): Views => categoryViews({
  id, label, max: 1, format: (v) => pct(v), rows,
  pie: { note: "Cada fatia é a parte de todas as citações, porque um jogo pode aparecer em mais de uma.", parts, format: (v) => `${int(v)} jogos` },
});

/** Jogos criados por mês, com a pizza em trimestres contados do mês mais recente para trás. */
export function monthViews(id: string, months: { m: string; n: number }[], height?: number): Views {
  const quarters: { label: string; value: number }[] = [];
  for (let end = months.length; end > 0; end -= 3) {
    const part = months.slice(Math.max(0, end - 3), end);
    quarters.unshift({ label: part.length > 1 ? `${month(part[0]!.m)} a ${month(part.at(-1)!.m)}` : month(part[0]!.m), value: part.reduce((s, m) => s + m.n, 0) });
  }
  const views = categoryViews({
    id, label: "Jogos criados por mês", format: (v) => int(v), rows: months.map((m) => ({ key: m.m, label: month(m.m), value: m.n })),
    pie: { note: "Em que trimestre foram criados os jogos deste período que ainda têm público.", parts: quarters, ordered: true, format: (v) => `${int(v)} jogos` },
  });
  return { ...views, options: views.options.map((o) => (o.kind === "barras" ? { ...o, draw: () => <Columns months={months} height={height} /> } : o)) };
}

function Columns({ months, height = 120 }: { months: { m: string; n: number }[]; height?: number }) {
  const top = Math.max(...months.map((m) => m.n), 1);
  return (
    <div className="columns" style={{ height: height + 38 }}>
      {months.map((m) => <div key={m.m} title={`${month(m.m)}: ${m.n}`}><small>{m.n || ""}</small><span style={{ height: Math.max(m.n ? 3 : 0, (m.n / top) * height) }} /><em>{month(m.m)}</em></div>)}
    </div>
  );
}

export function GameTable({ rows }: { rows: GameRow[] }) {
  return (
    <div className="scroll"><table>
      <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">Tendência</th><th className="num">Tração</th><th className="num">Aprovação</th><th className="num">Idade</th><th>Histórico</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td><GameLink game={r} meta={r.creator} /></td><td className="num"><b>{int(r.ccu)}</b></td><td className="num"><Delta value={r.g7 ?? r.g24} /></td><td className="num"><Score value={r.momentum} tone="heat" /></td><td className="num">{r.likePct == null ? "sem dado" : `${dec(r.likePct)}%`}</td><td className="num">{age(r.ageDays)}</td><td><Spark values={r.spark} /></td></tr>)}</tbody>
    </table></div>
  );
}
