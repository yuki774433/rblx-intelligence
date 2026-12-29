import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { lifeStages } from "../../../shared/lifecycle.ts";
import type { LifeEntry, LifeStage } from "../../../shared/lifecycle.ts";
import { GENRES } from "../../../shared/taxonomy.ts";
import { GRAY } from "../charts/chart.tsx";
import type { GameRow, NamePattern, TagMove, Trends } from "../../../shared/types.ts";
import { timeViews } from "../charts/game-charts.tsx";
import { CategoryLine, categoryViews } from "../charts/kinds.tsx";
import { Switchable } from "../components/chart-tools.tsx";
import { Delta, Empty, GameLink, Loading, Panel, Score, Spark, StageTag, Tabs } from "../components/ui.tsx";
import { useCatalog, useTrends } from "../lib/data.ts";
import { age, date, dateUtc, dayMonth, dec, int, month, pct, short, signed } from "../lib/format.ts";
import { explore, href } from "../lib/state.ts";
import { GameTable, monthViews } from "./genero.tsx";

export default function Tendencias() {
  const { data, error } = useTrends();
  const { data: catalog } = useCatalog();
  if (!data || !catalog) return <Loading error={error} />;
  const pick = (ids: number[]) => ids.flatMap((id) => catalog.byId.get(id) ?? []);
  return (
    <>
      <div className="headline slim">
        <h1>Tendências</h1>
        <p>O que está nascendo, o que está subindo e quanto tempo costuma durar.</p>
      </div>
      <Emerging rows={pick(data.emerging)} />
      <LifeCycle trends={data} />
      <Patterns patterns={data.patterns} pick={pick} />
      <Moves moves={data.moves} />
      <Series trends={data} />
      <Episodes trends={data} />
      <Durability trends={data} />
      <Since trends={data} pick={pick} />
      <Waves trends={data} />
    </>
  );
}

function Emerging({ rows }: { rows: GameRow[] }) {
  const [all, setAll] = useState(false);
  return (
    <Panel title="Emergentes antes do grande público" source="calculated" sub="De 30 a 8 mil jogadores, tração a partir de 60 e até 150 dias de vida. Jogos mais velhos só entram com crescimento de 35% e visitas a 1,5x do próprio normal.">
      {rows.length ? (
        <>
          <div className="scroll"><table>
            <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">Tendência</th><th className="num">Tração</th><th className="num">Visitas por dia</th><th className="num">Idade</th><th>Fase</th><th>Histórico</th></tr></thead>
            <tbody>{rows.slice(0, all ? undefined : 15).map((r) => <tr key={r.id}><td><GameLink game={r} /></td><td className="num"><b>{int(r.ccu)}</b></td><td className="num"><Delta value={r.g7 ?? r.g24} empty="Aguardando" /></td><td className="num"><Score value={r.momentum} tone="heat" /></td><td className="num">{short(r.visits24 ?? r.vpd)}</td><td className="num">{age(r.ageDays)}</td><td><StageTag stage={r.stage} /></td><td><Spark values={r.spark} /></td></tr>)}</tbody>
          </table></div>
          {rows.length > 15 && <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar os ${rows.length}`}</button>}
        </>
      ) : <Empty title="Nenhum jogo passou no corte nesta leitura" />}
    </Panel>
  );
}

const PHASE: Record<NamePattern["phase"], { label: string; help: string }> = {
  surgindo: { label: "Surgindo", help: "Quase todos os jogos têm menos de 75 dias, e a criação está subindo" },
  acelerando: { label: "Acelerando", help: "Boa parte dos jogos nasceu nos últimos 60 dias" },
  lotado: { label: "Lotado", help: "25 ou mais jogos, com um líder dominante ou criação em queda" },
  esfriando: { label: "Esfriando", help: "Poucos jogos novos nos últimos 60 dias" },
};

function Patterns({ patterns, pick }: { patterns: NamePattern[]; pick: (ids: number[]) => GameRow[] }) {
  const [phase, setPhase] = useState<"todos" | NamePattern["phase"]>("todos");
  const [open, setOpen] = useState<string | null>(null);
  const list = patterns.filter((p) => phase === "todos" || p.phase === phase);
  return (
    <Panel title="Fórmulas que estão sendo copiadas" source="calculated"
      sub="Trechos de nome usados por quatro ou mais criadores diferentes em jogos recentes. Mostra nichos novos antes de eles ganharem um gênero."
      actions={<Tabs label="Fase" value={phase} onChange={setPhase} options={[["todos", "Todas"], ["surgindo", "Surgindo"], ["acelerando", "Acelerando"], ["lotado", "Lotadas"], ["esfriando", "Esfriando"]]} />}>
      {list.length ? (
        <ul className="patterns">
          {list.slice(0, 30).map((p) => {
            const shown = open === p.pattern;
            return (
              <li key={p.pattern} className={shown ? "open" : ""}>
                <button aria-expanded={shown} onClick={() => setOpen(shown ? null : p.pattern)}>
                  <span className="pattern-name">“{p.pattern}” <span className={`phase p-${p.phase}`} title={PHASE[p.phase].help}>{PHASE[p.phase].label}</span></span>
                  <span className="pattern-facts">{int(p.games)} jogos, {short(p.ccu)} jogando, {pct(p.newShare)} com menos de 120 dias</span>
                  <MiniColumns months={p.byMonth} />
                  <ChevronDown size={18} className={shown ? "" : "shut"} aria-hidden />
                </button>
                {shown && (
                  <div className="pattern-body">
                    <p>Primeiro jogo ainda ativo criado em {date(p.firstCreated)}. O líder fica com {pct(p.leaderShare)} do público. O jogo mediano tem {int(p.medianCcu)} jogadores. O padrão aparece {dec(p.lift)}x mais entre jogos novos que no resto da base.</p>
                    <Switchable views={monthViews("criacao-da-formula", p.byMonth, 80)} title={`Jogos criados por mês com ${p.pattern}`} />
                    <GameTable rows={pick(p.top)} />
                    <button className="link" onClick={() => explore({ q: p.pattern })}>Ver todos no explorador</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : <Empty title="Nenhuma fórmula nesta fase" />}
    </Panel>
  );
}

function MiniColumns({ months }: { months: { m: string; n: number }[] }) {
  const top = Math.max(...months.map((m) => m.n), 1);
  return <span className="mini" title={`Jogos criados por mês, de ${month(months[0]!.m)} a ${month(months.at(-1)!.m)}`}>{months.map((m) => <i key={m.m} style={{ height: `${Math.max(m.n ? 12 : 4, (m.n / top) * 100)}%`, opacity: m.n ? 1 : 0.35 }} />)}</span>;
}

function Moves({ moves }: { moves: TagMove[] }) {
  const [kind, setKind] = useState<TagMove["kind"]>("genre");
  const list = moves.filter((m) => m.kind === kind);
  const trend = (m: TagMove) => m.g7 ?? m.g24;
  const ready = list.some((m) => trend(m) != null);
  const ranked = ready
    ? list.filter((m) => trend(m) != null && m.panel >= 5).sort((a, b) => trend(b)! - trend(a)!)
    : list.filter((m) => m.novelty != null && m.new90 >= 3).sort((a, b) => b.novelty! - a.novelty!);
  const rows = ready && ranked.length > 20 ? [...ranked.slice(0, 10), ...ranked.slice(-10)] : ranked.slice(0, 16);
  const link = (m: TagMove) => (m.kind === "genre" ? href("genero", m.tag) : undefined);
  const count = (test: (v: number) => boolean) => ranked.filter((m) => test(ready ? trend(m)! : m.novelty!)).length;
  const parts = ready
    ? [{ label: "Subiram mais de 3%", value: count((v) => v > 0.03), color: "#4fc06a" }, { label: "Quase parados", value: count((v) => Math.abs(v) <= 0.03), color: GRAY }, { label: "Caíram mais de 3%", value: count((v) => v < -0.03), color: "#f0686c" }]
    : [{ label: "Novos pesam mais que no mercado", value: count((v) => v > 1.2), color: "#4fc06a" }, { label: "Igual ao mercado", value: count((v) => v >= 0.8 && v <= 1.2), color: GRAY }, { label: "Novos pesam menos", value: count((v) => v < 0.8), color: "#f0686c" }];
  return (
    <Panel title={ready ? "O que sobe e o que desce" : "Onde os jogos novos pesam mais"} source="calculated"
      sub={ready
        ? "Variação do público na mesma cesta de jogos, para descoberta de jogos antigos não parecer crescimento."
        : "Enquanto não há dois dias de leitura, a comparação usa a idade dos jogos: parte do público em jogos com menos de 90 dias, dividida pela mesma parte no mercado inteiro."}
      actions={<Tabs label="Grupo" value={kind} onChange={setKind} options={[["genre", "Subgêneros"], ["theme", "Temas"], ["mechanic", "Mecânicas"]]} />}
      table={{ head: ["Grupo", "Jogos", "Jogadores", "24 h", "7 dias", "Peso dos novos", "Estreias que vingam"], rows: list.map((m) => [m.label, int(m.games), int(m.ccu), signed(m.g24), signed(m.g7), m.novelty == null ? "sem dado" : `${dec(m.novelty)}x`, pct(m.entrantSuccess)]) }}
      views={rows.length ? categoryViews({
        id: "sobe-e-desce", label: "Variação do público", diverging: ready, format: (v) => (ready ? signed(v) : `${dec(v)}x`),
        rows: rows.map((m) => ({ key: m.tag, label: m.label, value: ready ? trend(m)! : m.novelty!, href: link(m), note: `${int(m.games)} jogos, ${short(m.ccu)} jogando` })),
        pie: { note: `Quantos dos ${ranked.length} grupos com 5 jogos ou mais estão em cada situação.`, parts, ordered: true, format: (v) => `${int(v)} grupos` },
      }) : undefined}>
      {!rows.length && <Empty title="Sem grupos suficientes para comparar" />}
    </Panel>
  );
}

const GENRE_TAGS = new Set(GENRES.map((g) => g.id));
const STAGES: { stage: LifeStage; label: string; help: string; note: (e: LifeEntry) => string }[] = [
  { stage: "comecando", label: "Começando", help: "Onda com até 14 dias e auge nos últimos 5", note: (e) => `${signed(e.episode!.peakGrowth)} desde ${dayMonth(e.episode!.started)}` },
  { stage: "subindo", label: "No embalo", help: "Onda com mais de 14 dias que ainda está no auge", note: (e) => `${signed(e.episode!.peakGrowth)} em ${e.episode!.days} dias` },
  { stage: "perdendo", label: "Passou do auge", help: "Auge há mais de 5 dias, sem devolver metade do ganho", note: (e) => `auge em ${dayMonth(e.episode!.peakDay)}, hoje em ${pct(e.ofPeak)} dele` },
  { stage: "acabou", label: "Esfriou", help: "Devolveu metade do ganho ou mais nos últimos 30 dias", note: (e) => `durou ${e.episode!.days} dias, até ${dayMonth(e.episode!.ended!)}` },
  { stage: "estavel", label: "Estável", help: "Nenhuma onda no período e variação pequena", note: (e) => `${pct(e.share, 1)} do mercado` },
];

function LifeCycle({ trends }: { trends: Trends }) {
  const stages = useMemo(() => lifeStages(trends), [trends]);
  const [all, setAll] = useState(false);
  const longest = Math.max(...STAGES.map((s) => stages[s.stage].length));
  if (!longest) return null;
  const days = trends.tagSeries[0]?.points.length ?? 0;
  const open = (e: LifeEntry) => (GENRE_TAGS.has(e.tag) ? <a href={href("genero", e.tag)}>{e.label}</a> : <button onClick={() => explore({ theme: e.tag })}>{e.label} <small>tema</small></button>);
  return (
    <Panel title="Ciclo de vida das tendências" source="calculated" sub={`Em que ponto está cada gênero e tema, pela fatia do mercado nos últimos ${days} dias, com histórico importado. Descreve o que já aconteceu, não o que vem depois.`}
      table={{ head: ["Gênero ou tema", "Fase", "Jogos medidos", "Fatia hoje", "Parte do auge"], rows: STAGES.flatMap((s) => stages[s.stage].map((e) => [e.label, s.label, int(e.games), pct(e.share, 2), pct(e.ofPeak)])) }}>
      <div className="board">
        {STAGES.map(({ stage, label, help, note }) => (
          <section key={stage} className={`life-${stage}`}>
            <h3 title={help}>{label} <em>{stages[stage].length}</em></h3>
            <ul>{stages[stage].slice(0, all ? undefined : 7).map((e) => <li key={e.tag}>{open(e)}<small>{note(e)}</small></li>)}</ul>
            {!stages[stage].length && <p className="quiet">Nenhum agora</p>}
          </section>
        ))}
      </div>
      {longest > 7 && <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : "Mostrar todos"}</button>}
    </Panel>
  );
}

function Since({ trends, pick }: { trends: Trends; pick: (ids: number[]) => GameRow[] }) {
  const [key, setKey] = useState<"growth" | "gained">("growth");
  const { since } = trends;
  if (!since) return null;
  const list = since[key].flatMap((v) => pick([v.id]).map((game) => ({ ...v, game })));
  return (
    <Panel title={`Quem mais ganhou visitas desde ${dateUtc(since.from)}`} source="verified"
      sub={`Contador de visitas de hoje menos o de uma leitura guardada pela versão anterior da plataforma, feita direto no Roblox. Vale para ${int(since.games)} jogos que estão nas duas.${key === "growth" ? " Só entra quem ganhou 1 milhão ou mais." : ""}`}
      actions={<Tabs label="Ordem" value={key} onChange={setKey} options={[["growth", "Mais multiplicaram"], ["gained", "Mais ganharam"]]} />}>
      <div className="scroll"><table>
        <thead><tr><th>Jogo</th><th className="num">Visitas ganhas</th><th className="num">Por dia</th><th className="num">Sobre o que tinha</th><th className="num">Jogando agora</th><th className="num">Idade</th></tr></thead>
        <tbody>{list.map((v) => <tr key={v.id}><td><GameLink game={v.game} /></td><td className="num"><b>{short(v.gained)}</b></td><td className="num">{short(v.perDay)}</td><td className="num">{v.growth >= 1 ? `${dec(v.growth + 1)}x` : signed(v.growth)}</td><td className="num">{int(v.game.ccu)}</td><td className="num">{age(v.game.ageDays)}</td></tr>)}</tbody>
      </table></div>
    </Panel>
  );
}

const gain = (s: Trends["tagSeries"][number]) => {
  const mean = (list: [number, number][]) => list.reduce((n, p) => n + p[1], 0) / Math.max(list.length, 1);
  return mean(s.points.slice(-7)) - mean(s.points.slice(0, 14));
};

function Series({ trends }: { trends: Trends }) {
  const best = useMemo(() => [...trends.tagSeries].sort((a, b) => a.label.localeCompare(b.label)), [trends]);
  // Abre no que mais ganhou fatia no período, não no maior.
  const mover = useMemo(() => [...trends.tagSeries].filter((s) => s.games >= 15).sort((a, b) => gain(b) - gain(a))[0]?.tag, [trends]);
  const [tag, setTag] = useState(mover ?? best[0]?.tag ?? "");
  const current = best.find((s) => s.tag === tag) ?? best[0];
  if (!current) return null;
  return (
    <Panel title="Fatia do mercado, dia a dia" source="calculated" sub={`Público de ${int(current.games)} jogos dividido pelo público total do dia, com histórico importado.`}
      actions={<select id="t-serie" aria-label="Gênero ou tema" value={current.tag} onChange={(e) => setTag(e.target.value)}>{best.map((s) => <option key={s.tag} value={s.tag}>{s.label}</option>)}</select>}
      table={{ head: ["Dia", "Fatia"], rows: [...current.points].reverse().map(([t, v]) => [dateUtc(t), pct(v, 2)]) }}
      views={timeViews({ id: "fatia-dia-a-dia", daily: true, share: true, name: current.label, points: current.points.map(([t, ccu]) => ({ t, ccu })), height: 280 })} />
  );
}

function Episodes({ trends }: { trends: Trends }) {
  const list = trends.episodes.slice(0, 24);
  if (!list.length) {
    return (
      <Panel title="Ondas e quanto duraram" source="calculated" sub="Uma onda começa quando a parte de um gênero no mercado sobe 25% e termina quando ele devolve metade do ganho.">
        <Empty title="São precisos 21 dias de histórico">O registro já começou. As primeiras ondas aparecem aqui quando a coleta completar três semanas.</Empty>
      </Panel>
    );
  }
  const from = Math.min(...list.map((e) => e.started));
  const to = trends.generatedAt;
  const x = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  const lasted = (lo: number, hi: number) => trends.episodes.filter((e) => e.days >= lo && e.days <= hi).length;
  return (
    <Panel title="Ondas e quanto duraram" source="calculated" sub="Uma onda começa quando a parte de um gênero ou tema no mercado sobe 25% e termina quando ele devolve metade do ganho."
      table={{ head: ["Grupo", "Começo", "Auge", "Fim", "Dias", "Ganho no auge"], rows: list.map((e) => [e.label, dateUtc(e.started), dateUtc(e.peakDay), e.ended ? dateUtc(e.ended) : "Em curso", e.days, signed(e.peakGrowth)]) }}
      views={categoryViews({
        id: "ondas", label: "Duração das ondas", format: (v) => `${int(v)} dias`, note: "Quantos dias cada onda durou. As que estão em curso contam até hoje.",
        rows: list.map((e) => ({ key: e.tag + e.started, label: e.label, value: e.days, note: e.ended ? `até ${dayMonth(e.ended)}` : "em curso" })),
        pie: {
          note: `Todas as ${trends.episodes.length} ondas do período, pela duração. As que estão em curso contam até hoje.`, ordered: true, format: (v) => `${int(v)} ondas`,
          parts: [{ label: "Até 7 dias", value: lasted(0, 7) }, { label: "8 a 14 dias", value: lasted(8, 14) }, { label: "15 a 30 dias", value: lasted(15, 30) }, { label: "Mais de 30 dias", value: lasted(31, Infinity) }],
        },
        own: { kind: "tempo", draw: () => (
          <ul className="gantt">
            {list.map((e) => (
              <li key={e.tag + e.started} title={`${dateUtc(e.started)} a ${e.ended ? dateUtc(e.ended) : "hoje"}`}>
                <span>{e.label}</span>
                <span className="gantt-track"><i className={e.ended ? "" : "live"} style={{ left: x(e.started), width: `calc(${x(e.ended ?? to)} - ${x(e.started)})` }} /><u style={{ left: x(e.peakDay) }} /></span>
                <b>{e.days} dias{e.ended ? "" : " até agora"}</b><small>{signed(e.peakGrowth)}</small>
              </li>
            ))}
          </ul>
        ) },
      })} />
  );
}

function Durability({ trends }: { trends: Trends }) {
  const list = trends.lifetimes.filter((l) => l.durability != null && l.medianAgeTop != null).sort((a, b) => b.durability! - a.durability!);
  const half = list.some((l) => l.medianDaysAboveHalf != null);
  const rows = list.length > 24 ? [...list.slice(0, 12), ...list.slice(-12)] : list;
  return (
    <Panel title="Gêneros que duram e gêneros de moda" source="calculated"
      sub={`Parte do público em jogos com mais de 1 ano. Perto de 100%, o gênero sustenta jogos antigos; perto de 0%, vive de novidades.${list.length > 24 ? " Os 12 maiores e os 12 menores." : ""}`}
      table={{ head: ["Gênero", "Público em jogos de 1 ano ou mais", "Idade mediana dos 10 maiores", "Dias acima de metade do pico"], rows: list.map((l) => [l.label, pct(l.durability), age(l.medianAgeTop), l.medianDaysAboveHalf == null ? "sem dado" : `${l.medianDaysAboveHalf} (${l.finished} jogos)`]) }}
      views={categoryViews({
        id: "duracao-dos-generos", label: "Público em jogos com mais de 1 ano", max: 1, format: (v) => pct(v),
        rows: rows.map((l) => ({
          key: l.tag, label: l.label, value: l.durability!, href: href("genero", l.tag),
          note: half && l.medianDaysAboveHalf != null ? `metade do pico por ${l.medianDaysAboveHalf} dias` : `10 maiores têm ${age(l.medianAgeTop)}`,
        })),
        pie: {
          note: `Como as ${list.length} famílias e subgêneros se dividem, pela parte do público que está em jogos com mais de 1 ano.`, ordered: true, format: (v) => `${int(v)} gêneros`,
          parts: [
            { label: "Sustentam jogos antigos (60% ou mais)", value: list.filter((l) => l.durability! >= 0.6).length }, { label: "Meio a meio (30% a 59%)", value: list.filter((l) => l.durability! >= 0.3 && l.durability! < 0.6).length },
            { label: "Vivem de novidades (menos de 30%)", value: list.filter((l) => l.durability! < 0.3).length },
          ],
        },
      })} />
  );
}

function Waves({ trends }: { trends: Trends }) {
  const rows = useMemo(() => trends.creationWaves.map((w) => ({ ...w, total: w.months.reduce((s, m) => s + m.n, 0) })).filter((w) => w.total >= 12).sort((a, b) => b.total - a.total).slice(0, 26), [trends]);
  if (!rows.length) return null;
  const months = rows[0]!.months.map((m) => m.m);
  const names = months.map(month);
  const sets = rows.slice(0, 5).map((r) => ({ name: r.label, values: r.months.map((m) => m.n) }));
  const span = `${names[0]} a ${names.at(-1)}`;
  const totals = categoryViews({
    id: "inundados", label: "Jogos criados por gênero", format: (v) => int(v), note: `Total de jogos criados de ${span} que ainda têm público, nos ${rows.length} gêneros do mapa.`,
    rows: rows.map((r) => ({ key: r.tag, label: r.label, value: r.total, href: href("genero", r.tag) })),
    pie: { note: `Jogos criados de ${span} que ainda têm público, divididos entre os ${rows.length} gêneros do mapa.`, format: (v) => `${int(v)} jogos` },
  });
  return (
    <Panel title="Quando cada gênero foi inundado" source="verified" fold="open" sub="Parte dos jogos ativos de cada gênero criada em cada mês. Conta só quem ainda tem público, então meses antigos aparecem menores do que foram."
      table={{ head: ["Gênero", ...months.map(month)], rows: rows.map((r) => [r.label, ...r.months.map((m) => m.n)]) }}
      views={{
        id: "inundados", first: "mapa",
        options: [
          { kind: "mapa", draw: () => <WaveMap rows={rows} months={months} /> },
          { kind: "linhas", note: "Jogos criados por mês nos cinco gêneros com mais jogos novos do período. Os outros estão no mapa e na tabela.", draw: () => <CategoryLine names={names} sets={sets} format={(v) => int(v)} label="Jogos criados por mês" /> },
          ...totals.options.filter((o) => o.kind !== "linhas"),
        ],
      }} />
  );
}

function WaveMap({ rows, months }: { rows: (Trends["creationWaves"][number] & { total: number })[]; months: string[] }) {
  return (
    <div className="scroll">
      <div className="heatmap" style={{ gridTemplateColumns: `minmax(132px, 1.6fr) repeat(${months.length}, minmax(30px, 1fr))` }}>
        <span />{months.map((m) => <em key={m}>{month(m)}</em>)}
        {rows.map((r) => {
          const top = Math.max(...r.months.map((m) => m.n));
          return [<a key={r.tag} href={href("genero", r.tag)}>{r.label}</a>, ...r.months.map((m) => <i key={r.tag + m.m} title={`${r.label}, ${month(m.m)}: ${m.n} jogos`} style={{ background: m.n ? `color-mix(in oklab, #84b9f3 ${Math.round((m.n / top) * 100)}%, #16263a)` : undefined }}>{m.n === top ? m.n : ""}</i>)];
        })}
      </div>
    </div>
  );
}
