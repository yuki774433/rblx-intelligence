import { useMemo, useState } from "react";
import { sum } from "../../../shared/stats.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import type { GenreStats, MarketReport, TagLift } from "../../../shared/types.ts";
import { axis, Chart, GRAY, INK, SERIES, tooltip } from "../charts/chart.tsx";
import { CategoryLine, categoryViews, PairBars, Pie } from "../charts/kinds.tsx";
import { fit, pickLabels } from "../charts/labels.ts";
import { ChartHost, KindSwitch, useView } from "../components/chart-tools.tsx";
import type { Views } from "../components/chart-tools.tsx";
import { OpportunityCard } from "../components/opportunity.tsx";
import { Empty, Icon, Loading, Panel, Source, Tabs, gameTitle } from "../components/ui.tsx";
import { useAiReports, useCatalog, useGenres, useMarket } from "../lib/data.ts";
import { dateTime, dec, esc, int, pct, short } from "../lib/format.ts";
import { explore, go, href } from "../lib/state.ts";

export default function Mercado() {
  const { data: market, error } = useMarket();
  const { data: genres } = useGenres();
  if (!market || !genres) return <Loading error={error} />;
  return (
    <>
      <div className="headline slim">
        <h1>Mercado</h1>
        <p>Onde há espaço, onde está cheio e o que separa os jogos que vingam dos que não vingam.</p>
      </div>
      <Reports />
      <Matrix genres={genres} />
      <Opportunities market={market} />
      <Lifts market={market} />
      <Combos market={market} />
      <Gaps market={market} />
      <Habits market={market} />
      <Creators market={market} />
    </>
  );
}

function Matrix({ genres }: { genres: GenreStats[] }) {
  const [level, setLevel] = useState<"sub" | "family">("sub");
  const list = useMemo(() => genres.filter((g) => (level === "sub" ? g.parent : !g.parent) && g.opportunity != null && g.saturation != null).sort((a, b) => b.opportunity! - a.opportunity!), [genres, level]);
  const best = list.slice(0, 20);
  const views = categoryViews({
    id: "oportunidade-e-saturacao", label: "Nota de oportunidade", max: 100, format: (v) => int(v), note: `As ${best.length} maiores notas de oportunidade. A tabela tem todos os gêneros.`,
    rows: best.map((g) => ({ key: g.tag, label: g.label, value: g.opportunity!, href: href("genero", g.tag), note: `saturação ${g.saturation}` })),
    pie: { note: "Nota não se divide em partes: a pizza mostra o público de cada gênero deste mapa.", parts: list.map((g) => ({ label: g.label, value: g.ccu, href: href("genero", g.tag), tip: `Oportunidade ${g.opportunity}, saturação ${g.saturation}` })), format: (v) => `${short(v)} jogadores` },
    own: { kind: "pontos", draw: () => <Bubbles list={list} /> },
  });
  const both = [{ name: "Oportunidade", values: best.map((g) => g.opportunity) }, { name: "Saturação", values: best.map((g) => g.saturation) }];
  const lines = () => <CategoryLine names={best.map((g) => g.label)} sets={both} hrefs={best.map((g) => href("genero", g.tag))} max={100} format={(v) => int(v)} label="Oportunidade e saturação" />;
  return (
    <Panel title="Mapa de oportunidade e saturação" source="calculated" sub="Demanda alta e porta aberta valem mais. As notas comparam os gêneros entre si."
      actions={<Tabs label="Nível" value={level} onChange={setLevel} options={[["sub", "Subgêneros"], ["family", "Famílias"]]} />}
      views={{ ...views, options: views.options.map((o) => (o.kind === "linhas" ? { ...o, draw: lines } : o.kind === "pontos" ? { ...o, note: "Canto superior esquerdo: demanda alta e porta aberta. O tamanho da bolha é o público do gênero." } : o)) }}
      table={{ head: ["Gênero", "Oportunidade", "Saturação", "Jogadores", "Jogos ativos", "Mediano", "Leitura"], rows: list.map((g) => [g.label, g.opportunity!, g.saturation!, int(g.ccu), int(g.active), int(g.medianCcu), g.verdict]) }} />
  );
}

function Bubbles({ list }: { list: GenreStats[] }) {
  const option = useMemo(() => {
    const top = Math.max(...list.map((g) => g.ccu), 1);
    const x = fit(list.map((g) => g.saturation!));
    const y = fit(list.map((g) => g.opportunity!));
    const scale = Math.min(1, Math.max(0.5, innerWidth / 1000));
    const radius = (g: GenreStats) => (6 + Math.sqrt(g.ccu / top) * 22) * scale;
    const named = pickLabels([...list].sort((a, b) => b.opportunity! - a.opportunity!).slice(0, 9).concat([...list].sort((a, b) => b.saturation! - a.saturation!).slice(0, 4), [...list].sort((a, b) => b.ccu - a.ccu)), (g) => ({
      cx: ((g.saturation! - x.min) / (x.max - x.min)) * Math.min(1090, innerWidth - 110),
      bottom: ((y.max - g.opportunity!) / (y.max - y.min)) * 380 - radius(g) - 2,
    }));
    const point = (g: GenreStats) => ({ value: [g.saturation, g.opportunity], tag: g.tag, name: g.label, g, symbolSize: radius(g) * 2 });
    const name = (g: GenreStats) => ({ ...point(g), label: { show: true, formatter: g.label, position: "top", color: INK.primary, fontSize: 12, distance: 4, textBorderColor: INK.surface, textBorderWidth: 3 } });
    const good = list.filter((g) => g.verdict === "oportunidade");
    const rest = list.filter((g) => g.verdict !== "oportunidade");
    const mark = (value: object, name: string, position: string) => ({ symbol: "none", silent: true, lineStyle: { color: INK.secondary, type: "dashed", width: 1.5 }, label: { formatter: name, color: INK.secondary, position, fontSize: 12 }, data: [value] });
    return {
      grid: { left: 8, right: 24, top: 44, bottom: 30, containLabel: true },
      legend: { data: ["Outros", "Leitura: oportunidade"], top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "circle", textStyle: { color: INK.secondary, fontSize: 13 } },
      xAxis: axis.value({ ...x, name: "Saturação", nameLocation: "middle", nameGap: 30 }), yAxis: axis.value({ ...y, name: "Oportunidade", nameTextStyle: { color: INK.secondary, align: "left", padding: [0, 0, 0, -30] } }),
      tooltip: tooltip({ trigger: "item", formatter: (p: { data: { g: GenreStats } }) => { const g = p.data.g; return `<b>${esc(g.label)}</b><div class="tip-note">Oportunidade ${g.opportunity}, saturação ${g.saturation}<br>${int(g.ccu)} jogadores em ${int(g.active)} jogos<br>Jogo mediano: ${int(g.medianCcu)}</div>`; } }),
      series: [
        { name: "Outros", type: "scatter", data: rest.map(point), itemStyle: { color: "rgba(140,144,152,.5)", borderColor: INK.surface, borderWidth: 2 }, markLine: mark({ xAxis: 55 }, "saturação 55", "end") },
        { name: "Leitura: oportunidade", type: "scatter", data: good.map(point), itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, markLine: mark({ yAxis: 60 }, "nota 60", "insideEndTop"), z: 3 },
        // Os nomes ficam numa camada própria para nenhuma bolha vizinha cobrir o texto.
        { type: "scatter", data: list.filter((g) => named.has(g.tag)).map(name), itemStyle: { color: "transparent" }, silent: true, z: 6 },
      ],
    };
  }, [list]);
  return <Chart option={option} height={480} label="Mapa de gêneros por oportunidade e saturação" onClick={(p) => go("genero", (p.data as { tag: string }).tag)} />;
}

function Opportunities({ market }: { market: MarketReport }) {
  const [kind, setKind] = useState<"all" | "genre" | "mix">("all");
  const [all, setAll] = useState(false);
  const list = market.opportunities.filter((o) => kind === "all" || (kind === "mix") === (o.theme !== null));
  return (
    <Panel title="Oportunidades para um jogo novo" source="hypothesis" className="flush" sub="Só entram nichos com jogos que já provaram demanda. Use como lista do que pesquisar e testar."
      actions={<Tabs label="Tipo" value={kind} onChange={setKind} options={[["all", "Todas"], ["genre", "Gêneros"], ["mix", "Gênero + tema"]]} />}>
      <div className="opps">{list.slice(0, all ? undefined : 6).map((o) => <OpportunityCard key={o.id} item={o} />)}</div>
      {list.length > 6 && <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar as ${list.length}`}</button>}
      {!list.length && <Empty title="Nenhuma oportunidade passou nos critérios" />}
    </Panel>
  );
}

function Lifts({ market }: { market: MarketReport }) {
  const [kind, setKind] = useState<TagLift["kind"]>("mechanic");
  const [weak, setWeak] = useState(false);
  const list = market.lifts.filter((l) => l.kind === kind && (weak || l.significant));
  const c = market.cohort;
  const group = market.lifts.filter((l) => l.kind === kind);
  const tally = (test: (l: TagLift) => boolean) => group.filter(test).length;
  const names: [string, string] = ["Entre vencedores", "Entre os demais"];
  const empty = <Empty title="Nenhuma diferença segura neste grupo">As variações cabem na margem de erro.</Empty>;
  const views: Views = {
    id: "o-que-vencedores-tem", first: "faixas",
    options: [
      { kind: "faixas", note: "O ponto é a diferença e a faixa é o intervalo de 95%.", draw: () => (list.length ? <LiftBands list={list} /> : empty) },
      { kind: "linhas", note: "Parte dos jogos que tem cada traço. Quanto mais longe as linhas, maior a diferença.", draw: () => (list.length ? <CategoryLine names={list.map((l) => l.label)} sets={[{ name: names[0], values: list.map((l) => l.pWin) }, { name: names[1], values: list.map((l) => l.pLose), color: GRAY }]} notes={list.map((l) => `diferença de ${points(l.diff)}`)} format={(v) => pct(v)} label="Traços entre vencedores e os demais" /> : empty) },
      { kind: "barras", note: "Parte dos jogos que tem cada traço.", draw: () => (list.length ? <PairBars names={names} colors={[SERIES[0]!, GRAY]} format={(v) => pct(v)} rows={list.map((l) => ({ key: l.tag, label: l.label, a: l.pWin, b: l.pLose, note: points(l.diff) }))} /> : empty) },
      {
        kind: "pizza", note: `Para que lado vão os ${group.length} traços deste grupo, contando os que cabem na margem de erro.`,
        draw: () => <Pie ordered label="Traços por resultado" format={(v) => `${int(v)} traços`} parts={[
          { label: "Mais comuns entre vencedores", value: tally((l) => l.significant && l.diff > 0), color: "#4fc06a" }, { label: "Cabem na margem de erro", value: tally((l) => !l.significant), color: GRAY }, { label: "Mais comuns entre os demais", value: tally((l) => l.significant && l.diff < 0), color: "#f0686c" },
        ]} />,
      },
    ],
  };
  return (
    <Panel title="O que os vencedores têm a mais" source="calculated"
      sub={`${c.rule} São ${int(c.winners)} vencedores e ${int(c.losers)} jogos de comparação, com ${c.minAgeDays} dias ou mais. Isto mostra associação, não causa.`}
      actions={<Tabs label="Grupo" value={kind} onChange={setKind} options={[["mechanic", "Mecânicas"], ["trait", "Características"], ["theme", "Temas"], ["genre", "Gêneros"]]} />}
      views={views}
      table={{ head: ["Traço", "Entre vencedores", "Entre os demais", "Diferença", "Intervalo"], rows: group.map((l) => [l.label, pct(l.pWin), pct(l.pLose), points(l.diff), `${points(l.lo)} a ${points(l.hi)}`]) }}>
      <label className="check"><input id="l-weak" type="checkbox" checked={weak} onChange={(e) => setWeak(e.target.checked)} /> Mostrar também o que cabe na margem de erro</label>
    </Panel>
  );
}

/** Diferença e intervalo de 95% de cada traço, em volta do zero. */
function LiftBands({ list }: { list: TagLift[] }) {
  const max = Math.max(...list.map((l) => Math.max(Math.abs(l.lo), Math.abs(l.hi))), 0.1);
  const x = (v: number) => `${50 + (v / max) * 50}%`;
  return (
    <ul className="lifts">
      {list.map((l) => (
        <li key={l.tag} className={l.significant ? "" : "weak"} title={`Entre vencedores: ${pct(l.pWin)}. Entre os demais: ${pct(l.pLose)}.`}>
          <span>{l.label}<small>{pct(l.pWin)} contra {pct(l.pLose)}</small></span>
          <span className="lift-track"><i className={l.diff >= 0 ? "pos" : "neg"} style={{ left: x(l.lo), width: `calc(${x(l.hi)} - ${x(l.lo)})` }} /><u className={l.diff >= 0 ? "pos" : "neg"} style={{ left: x(l.diff) }} /></span>
          <b>{points(l.diff)}</b>
        </li>
      ))}
    </ul>
  );
}
const points = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${dec(Math.abs(v) * 100, 0)} p.p.`;

function Combos({ market }: { market: MarketReport }) {
  const { data } = useCatalog();
  const [all, setAll] = useState(false);
  if (!market.combos.length) return null;
  return (
    <Panel title="Estruturas que mais dão certo" source="calculated" sub="Gênero e mecânicas que aparecem juntos em 10 ou mais jogos, de 6 ou mais criadores. A taxa é a parte deles entre os 20% com mais público da mesma idade.">
      <div className="scroll"><table>
        <thead><tr><th>Estrutura</th><th className="num">Taxa de vencedores</th><th className="num">Contra a média</th><th className="num">Jogos</th><th className="num">Mediano</th><th>Exemplos</th></tr></thead>
        <tbody>{market.combos.slice(0, all ? undefined : 12).map((c) => (
          <tr key={c.parts.join()}>
            <td className="combo">{c.parts.map((p, i) => (i === 0 ? <a key={p} className="chip" href={href("genero", p)}>{tagLabel(p)}</a> : <button key={p} className="chip" onClick={() => explore({ genre: c.parts[0], mechanic: p })}>{tagLabel(p)}</button>))}</td>
            <td className="num"><b>{pct(c.winRate)}</b></td><td className="num">{dec(c.lift)}x</td><td className="num">{int(c.games)}</td><td className="num">{int(c.medianCcu)}</td>
            <td><span className="stack">{c.top.slice(0, 5).flatMap((id) => data?.byId.get(id) ?? []).map((g) => <a key={g.id} href={href("jogo", g.id)} title={gameTitle(g.name)}><Icon game={g} size={30} /></a>)}</span></td>
          </tr>
        ))}</tbody>
      </table></div>
      {market.combos.length > 12 && <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar as ${market.combos.length}`}</button>}
    </Panel>
  );
}

function Gaps({ market }: { market: MarketReport }) {
  const [metric, setMetric] = useState<"games" | "medianCcu">("medianCcu");
  const { genres, themes, cells } = market.gaps;
  const byKey = useMemo(() => new Map(cells.map((c) => [`${c.genre}|${c.theme}`, c])), [cells]);
  if (!genres.length) return null;
  const top = Math.max(...cells.map((c) => Math.log10((c[metric] ?? 0) + 1)), 1);
  const name = (c: MarketReport["gaps"]["cells"][number]) => `${tagLabel(c.genre)} + ${tagLabel(c.theme)}`;
  const count = metric === "games";
  const ranked = cells.filter((c) => c.games >= 5 && c[metric] != null).sort((a, b) => b[metric]! - a[metric]!).slice(0, 15);
  const map = (
    <div className="scroll">
      <div className="heatmap gaps" style={{ gridTemplateColumns: `minmax(140px, 1.4fr) repeat(${themes.length}, minmax(46px, 1fr))` }}>
        <span />{themes.map((t) => <em key={t}>{tagLabel(t)}</em>)}
        {genres.map((g) => [
          <a key={g} href={href("genero", g)}>{tagLabel(g)}</a>,
          ...themes.map((t) => {
            const c = byKey.get(`${g}|${t}`)!;
            const v = c[metric] ?? 0;
            const share = c.games ? Math.log10(v + 1) / top : 0;
            return <button key={g + t} disabled={!c.games} title={`${tagLabel(g)} + ${tagLabel(t)}: ${c.games} jogos${c.games ? `, jogo mediano com ${int(c.medianCcu)} jogadores` : ""}`} onClick={() => explore({ genre: g, theme: t })}
              style={c.games ? { background: `color-mix(in oklab, #a9c0ff ${Math.round(share * 100)}%, #1a2340)`, color: share > 0.62 ? "#0b0b0b" : "#f0f0ee" } : undefined}>{c.games ? short(v) : ""}</button>;
          }),
        ])}
      </div>
    </div>
  );
  const views = categoryViews({
    id: "lacunas", label: count ? "Jogos por combinação" : "Jogo mediano por combinação", format: (v) => short(v),
    note: count ? "As 15 combinações com mais jogos." : "As 15 combinações com o maior jogo mediano, entre as que têm 5 jogos ou mais.",
    rows: ranked.map((c) => ({ key: `${c.genre}|${c.theme}`, label: name(c), value: c[metric]!, note: count ? `jogo mediano com ${int(c.medianCcu)}` : `${int(c.games)} jogos` })),
    pie: { note: `Quantos jogos de cada tema existem nos ${genres.length} gêneros do mapa. Um jogo com dois temas conta nos dois.${count ? "" : " Usa a quantidade de jogos, porque medianas não se somam."}`, parts: themes.map((t) => ({ label: tagLabel(t), value: sum(cells.filter((c) => c.theme === t).map((c) => c.games)) })), format: (v) => `${int(v)} jogos` },
    own: { kind: "mapa", draw: () => map },
  });
  return (
    <Panel title="Mapa de lacunas: gênero e tema" source="calculated"
      sub="Cada célula cruza um gênero com um tema. Vazio pode ser espaço livre ou falta de interesse: olhe se o tema funciona em gêneros vizinhos."
      actions={<Tabs label="Medida" value={metric} onChange={setMetric} options={[["medianCcu", "Jogo mediano"], ["games", "Quantidade"]]} />}
      views={views} />
  );
}

function Habits({ market }: { market: MarketReport }) {
  const cards: [string, string, MarketReport["updateCadence"]][] = [
    ["Última atualização", "Quem atualizou há pouco vai melhor, mas jogo que vai bem também recebe mais atualização.", market.updateCadence],
    ["Aprovação", "Curtidas sobre o total de votos.", market.likeBuckets],
    ["Jogadores por servidor", "Tamanho máximo definido pelo criador.", market.serverSize],
    ["Quem publica", "Conta pessoal ou grupo.", market.creatorType],
  ];
  const top = Math.max(...cards.flatMap((c) => c[2].map((r) => r.winRate ?? 0)));
  return (
    <Panel title="Hábitos e resultado" source="calculated" className="flush" sub="Parte dos jogos de cada faixa que está entre os 20% com mais público da própria idade. A média geral é 20%.">
      <div className="habits">
        {cards.map(([title, note, rows]) => <Habit key={title} title={title} note={note} rows={rows.filter((r) => r.winRate != null)} top={top} />)}
      </div>
    </Panel>
  );
}

function Habit({ title, note, rows, top }: { title: string; note: string; rows: MarketReport["updateCadence"]; top: number }) {
  const views = categoryViews({
    id: `habitos-${title}`, label: title, max: top, format: (v) => pct(v), rows: rows.map((r) => ({ key: r.bucket, label: r.bucket, note: `${int(r.games)} jogos`, value: r.winRate! })),
    pie: { note: "Em que faixa estão os vencedores. Faixa com mais jogos tende a ter mais deles.", parts: rows.map((r) => ({ label: r.bucket, value: Math.round(r.winRate! * r.games) })), ordered: true, format: (v) => `${int(v)} vencedores` },
  });
  const view = useView(views);
  return (
    <div>
      <div className="habit-head"><h3>{title}</h3><KindSwitch views={views} title={title} /></div>
      <p className="quiet">{view?.note ?? note}</p>
      <ChartHost value={null}>{view?.draw()}</ChartHost>
    </div>
  );
}

function Creators({ market }: { market: MarketReport }) {
  const { data } = useCatalog();
  const [all, setAll] = useState(false);
  return (
    <Panel title="Criadores com mais público" source="verified" sub="Soma dos jogos de cada criador que estão na base.">
      <div className="scroll"><table>
        <thead><tr><th>Criador</th><th className="num">Jogando agora</th><th className="num">Jogos na base</th><th className="num">Com mil ou mais</th><th>Principais</th></tr></thead>
        <tbody>{market.topCreators.slice(0, all ? undefined : 12).map((c) => (
          <tr key={c.type + c.id}><td><button className="link strong" onClick={() => explore({ creator: c.id })}>{c.name}</button></td><td className="num"><b>{int(c.ccu)}</b></td><td className="num">{int(c.games)}</td><td className="num">{int(c.hits)}</td>
            <td><span className="stack">{c.top.flatMap((id) => data?.byId.get(id) ?? []).map((g) => <a key={g.id} href={href("jogo", g.id)} title={gameTitle(g.name)}><Icon game={g} size={30} /></a>)}</span></td></tr>
        ))}</tbody>
      </table></div>
      <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar os ${market.topCreators.length}`}</button>
    </Panel>
  );
}

function Reports() {
  const { data } = useAiReports();
  if (!data?.length) return null;
  return (
    <>
      {data.slice(0, 3).map((r) => (
        <Panel key={r.id} title={r.title} source="analysis" fold="closed" sub={`Escrito por ${r.model} em ${dateTime(r.createdAt)}. ${r.basedOn}`}>
          <div className="report">{r.sections.map((s) => <section key={s.heading}><h3>{s.heading} <Source of={s.provenance} /></h3>{s.body.split("\n\n").map((p) => <p key={p}>{p}</p>)}</section>)}</div>
        </Panel>
      ))}
    </>
  );
}
