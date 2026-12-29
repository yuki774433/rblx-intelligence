import { ArrowLeft, CircleAlert, CircleCheck } from "lucide-react";
import { useMemo } from "react";
import type { CSSProperties, ReactNode } from "react";
import { mechanicLifts } from "../../../shared/ideas.ts";
import { differenceTest, genreMemory, LOYAL, MIN_GENRE, SOPH_STAGES } from "../../../shared/sophistication.ts";
import type { DifferenceTest, GenreMemory, MarketMap, Sophistication, SophStage } from "../../../shared/sophistication.ts";
import { sum } from "../../../shared/stats.ts";
import { childrenOf, GENRES, genreDef, tagLabel } from "../../../shared/taxonomy.ts";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { GameRow } from "../../../shared/types.ts";
import { axis, Chart, GRAY, INK, ramp, SERIES, tooltip } from "../charts/chart.tsx";
import { CategoryLine, categoryViews, PairBars, Pie, TimeBars } from "../charts/kinds.tsx";
import { fit, pickLabels } from "../charts/labels.ts";
import type { Views } from "../components/chart-tools.tsx";
import { Empty, GameLink, Loading, Panel, Stat } from "../components/ui.tsx";
import { useCatalog, useSophistication } from "../lib/data.ts";
import { age, dec, esc, int, month, pct, short } from "../lib/format.ts";
import { EMPTY_IDEA, go, href, ideaDraft } from "../lib/state.ts";

const stageColor = (stage: SophStage) => ramp(stage - 1, SOPH_STAGES.length);
const stageOf = (stage: SophStage) => SOPH_STAGES[stage - 1]!;
const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items.at(-1)}` : (items[0] ?? ""));

/** Número e nome do estágio, com a cor dele. */
export function StageMark({ stage, link }: { stage: SophStage; link?: string }) {
  const text = `${stage}. ${stageOf(stage).label}`;
  const style = { "--tone": stageColor(stage) } as CSSProperties;
  return link
    ? <a className="verdict soph" style={style} href={href("sofisticacao", link)} title={`Sofisticação de mercado: ${stageOf(stage).seen}`}>{text}</a>
    : <span className="verdict soph" style={style} title={stageOf(stage).seen}>{text}</span>;
}

export default function Sofisticacao({ tag }: { tag: string | null }) {
  const { data: catalog, error } = useCatalog();
  const map = useSophistication();
  if (!catalog || !map) return <Loading error={error} />;
  if (!tag) return <Overview map={map} rows={catalog.rows} />;
  const genre = map.genres.find((g) => g.tag === tag);
  return genre ? <Study key={tag} genre={genre} map={map} rows={catalog.rows} byId={catalog.byId} at={catalog.at} /> : <Unmeasured tag={tag} map={map} />;
}

function Unmeasured({ tag, map }: { tag: string; map: MarketMap }) {
  const def = genreDef(tag);
  const children = map.genres.filter((g) => g.family === tag);
  return (
    <>
      <div className="headline slim">
        <p className="crumb"><a href={href("sofisticacao")}><ArrowLeft size={15} aria-hidden /> Sofisticação</a></p>
        <h1>{def?.label ?? "Gênero desconhecido"}</h1>
        <p>{children.length ? "Uma família junta públicos diferentes, então o estágio é medido em cada subgênero." : `São precisos ${MIN_GENRE} jogos ativos para medir um estágio.`}</p>
      </div>
      {children.length ? <StageTable genres={children} title={`Subgêneros de ${def!.label}`} /> : <Empty title="Sem jogos suficientes"><a href={href("sofisticacao")}>Ver os gêneros medidos</a></Empty>}
    </>
  );
}

function GenrePicker({ value }: { value: string }) {
  const known = new Set(useSophistication()?.genres.map((g) => g.tag));
  return (
    <select id="s-genre" aria-label="Gênero" value={value} onChange={(e) => go("sofisticacao", e.target.value || null)}>
      {!value && <option value="">Escolher um gênero</option>}
      {GENRES.filter((g) => !g.parent).map((f) => {
        const children = childrenOf(f.id).filter((c) => known.has(c.id));
        return children.length > 0 && <optgroup key={f.id} label={f.label}>{children.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>;
      })}
    </select>
  );
}

const tableOf = (genres: Sophistication[]) => ({
  head: ["Subgênero", "Estágio", "Exposição", "Jogos ativos", "Visitas somadas", "Mecânicas padrão", "Público em jogos com mais de 1 ano", "3 maiores", "Estreias que vingam"],
  rows: genres.map((g) => [g.label, `${g.stage}. ${stageOf(g.stage).label}`, g.seen, int(g.games), short(g.visits), g.standard.map((m) => m.label).join(", ") || "Nenhuma", pct(g.oldShare), pct(g.top3Share), g.entrants < 5 ? `poucas (${g.entrants})` : pct(g.entrantRate)]),
});

function Overview({ map, rows }: { map: MarketMap; rows: GameRow[] }) {
  return (
    <>
      <div className="headline slim">
        <h1>Sofisticação de mercado</h1>
        <p>Quantos jogos parecidos o público de cada gênero já viu, e o que um jogo novo precisa mostrar para ser notado. A escada de cinco estágios vem do livro <i>Breakthrough Advertising</i>, de Eugene Schwartz (1966). Os números são da base; encaixar um gênero em um estágio é leitura nossa.</p>
      </div>
      <Ladder map={map} />
      <Spread map={map} />
      <Panel title="O que dizer em cada estágio" source="hypothesis" sub="A recomendação é da teoria, adaptada de anúncio para jogo: onde ela fala de promessa, leia o que o nome, o ícone e a miniatura prometem.">
        <div className="scroll"><table className="stages">
          <thead><tr><th>Estágio</th><th>O que o jogador já viu</th><th>O que mostrar</th><th>Quando um gênero cai aqui</th></tr></thead>
          <tbody>{SOPH_STAGES.map((s) => <tr key={s.stage}><td><StageMark stage={s.stage} /></td><td>{s.seen}</td><td>{s.play}</td><td className="quiet">{s.rule}.</td></tr>)}</tbody>
        </table></div>
      </Panel>
      <Proof map={map} rows={rows} />
    </>
  );
}

function Ladder({ map }: { map: MarketMap }) {
  return (
    <Panel title="Em que estágio está cada gênero" source="analysis" sub={`${map.genres.length} subgêneros com ${MIN_GENRE} jogos ativos ou mais, do maior público para o menor. Clique em um para ver o estudo dele.`}
      actions={<GenrePicker value="" />} table={tableOf(map.genres)}>
      <div className="board ladder">
        {SOPH_STAGES.map(({ stage, label, seen }) => {
          const list = map.genres.filter((g) => g.stage === stage);
          return (
            <section key={stage} style={{ "--tone": stageColor(stage) } as CSSProperties}>
              <h3>{stage}. {label} <em>{list.length}</em></h3>
              <p className="quiet">{seen}</p>
              <ul>{list.map((g) => <li key={g.tag}><a href={href("sofisticacao", g.tag)}>{g.label}</a><small>exposição {g.seen}, {short(g.ccu)} jogando</small></li>)}</ul>
            </section>
          );
        })}
      </div>
    </Panel>
  );
}

function StageTable({ genres, title }: { genres: Sophistication[]; title: string }) {
  return (
    <Panel title={title} source="analysis" table={tableOf(genres)}>
      <div className="scroll"><table>
        <thead><tr><th>Subgênero</th><th>Estágio</th><th className="num">Exposição</th><th className="num">Jogos ativos</th><th className="num">Visitas somadas</th><th className="num">Público em jogos com mais de 1 ano</th><th className="num">Estreias que vingam</th></tr></thead>
        <tbody>{genres.map((g) => <tr key={g.tag}><td><a href={href("sofisticacao", g.tag)}>{g.label}</a></td><td><StageMark stage={g.stage} /></td><td className="num">{g.seen}</td><td className="num">{int(g.games)}</td><td className="num">{short(g.visits)}</td><td className="num">{pct(g.oldShare)}</td><td className="num">{g.entrants < 5 ? <span className="none">poucas</span> : pct(g.entrantRate)}</td></tr>)}</tbody>
      </table></div>
    </Panel>
  );
}

/** Quanto o público já viu contra quanto ainda entra gente nova. */
function Spread({ map }: { map: MarketMap }) {
  const measured = map.genres.filter((g) => g.entrants >= 5);
  const stages = SOPH_STAGES.map((s) => ({ ...s, list: map.genres.filter((g) => g.stage === s.stage) })).filter((s) => s.list.length > 0);
  const note = `Parte das estreias de 14 a 180 dias que segura ${TRACTION_CCU} jogadores ou mais, somando os subgêneros de cada estágio.`;
  return (
    <Panel title="Quanto já viram e quanto ainda entra" source="calculated" table={tableOf(measured)}
      sub="Exposição é a posição do subgênero em jogos ativos e em visitas somadas: 100 é o mais visto."
      views={categoryViews({
        id: "sofisticacao-mapa", label: "Estreias que vingam por estágio", format: (v) => pct(v), note,
        rows: stages.map((s) => {
          const entrants = sum(s.list.map((g) => g.entrants));
          return { key: String(s.stage), label: `${s.stage}. ${s.label}`, value: sum(s.list.map((g) => g.entrantsOk)) / Math.max(entrants, 1), note: `${int(entrants)} estreias` };
        }),
        pie: {
          note: "Como o público se divide entre os estágios.", ordered: true, format: (v) => `${short(v)} jogadores`,
          parts: stages.map((s) => ({ label: `${s.stage}. ${s.label}`, value: sum(s.list.map((g) => g.ccu)), color: stageColor(s.stage), tip: `${s.list.length} subgêneros` })),
        },
        own: { kind: "pontos", note: `Mais à direita, o jogador já viu mais. Mais para cima, mais estreias seguram ${TRACTION_CCU} jogadores. O tamanho é o público de agora.`, draw: () => <Bubbles list={measured} usual={map.entrantRate} /> },
      })} />
  );
}

function Bubbles({ list, usual }: { list: Sophistication[]; usual: number | null }) {
  const option = useMemo(() => (width: number) => {
    const top = Math.max(...list.map((g) => g.ccu), 1);
    const y = fit(list.map((g) => g.entrantRate! * 100));
    const scale = Math.min(1, Math.max(0.5, width / 1000));
    const radius = (g: Sophistication) => (6 + Math.sqrt(g.ccu / top) * 22) * scale;
    const named = pickLabels(list, (g) => ({ cx: (g.seen / 100) * (width - 70), bottom: ((y.max - g.entrantRate! * 100) / (y.max - y.min)) * 360 - radius(g) - 2 }), width - 44);
    const point = (g: Sophistication) => ({ value: [g.seen, g.entrantRate! * 100], tag: g.tag, g, symbolSize: radius(g) * 2 });
    const line = (value: object, name: string, position: string) => ({ ...value, label: { formatter: name, position, color: INK.secondary, fontSize: 12 } });
    return {
      grid: { left: 8, right: 24, top: width < 620 ? 72 : 48, bottom: 30, containLabel: true },
      legend: { data: SOPH_STAGES.map((s) => `${s.stage}. ${s.label}`), top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "circle", textStyle: { color: INK.secondary, fontSize: 13 } },
      xAxis: axis.value({ min: 0, max: 100, name: "Exposição", nameLocation: "middle", nameGap: 30 }),
      yAxis: axis.value({ ...y, axisLabel: { color: INK.secondary, formatter: "{value}%" } }),
      tooltip: tooltip({
        trigger: "item",
        formatter: (p: { data: { g: Sophistication } }) => { const g = p.data.g; return `<b>${esc(g.label)}</b><div class="tip-note">Estágio ${g.stage}: ${stageOf(g.stage).label}<br>Exposição ${g.seen}: ${int(g.games)} jogos, ${short(g.visits)} visitas<br>${pct(g.entrantRate)} de ${int(g.entrants)} estreias vingam</div>`; },
      }),
      series: [
        ...SOPH_STAGES.map((s, i) => ({
          name: `${s.stage}. ${s.label}`, type: "scatter", data: list.filter((g) => g.stage === s.stage).map(point), itemStyle: { color: stageColor(s.stage), opacity: 0.9, borderColor: INK.surface, borderWidth: 2 },
          markLine: i ? undefined : { symbol: "none", silent: true, lineStyle: { color: INK.secondary, type: "dashed", width: 1.5 }, data: [line({ xAxis: 20 }, "20", "end"), line({ xAxis: 40 }, "40", "end"), ...(usual == null ? [] : [line({ yAxis: usual * 100 }, `base: ${pct(usual)}`, "insideStartBottom")])] },
        })),
        { type: "scatter", silent: true, z: 6, itemStyle: { color: "transparent" }, data: list.filter((g) => named.has(g.tag)).map((g) => ({ ...point(g), label: { show: true, formatter: g.label, position: "top", color: INK.primary, fontSize: 12, distance: 4, textBorderColor: INK.surface, textBorderWidth: 3 } })) },
      ],
    };
  }, [list, usual]);
  return <Chart option={option} height={460} label="Subgêneros por exposição e estreias que vingam" onClick={(p) => go("sofisticacao", (p.data as { tag: string }).tag)} />;
}

const RARE = "Com algo raro no gênero";
const COMMON = "Só com o que já é comum";
const rateOf = (side: { games: number; ok: number }) => side.ok / side.games;

function verdictOf(d: DifferenceTest): ReactNode {
  const numbers = `${pct(rateOf(d.rare))} das ${int(d.rare.games)} estreias com um tema ou mecânica rara no gênero vingaram, contra ${pct(rateOf(d.common))} das ${int(d.common.games)} que só têm o que já é comum`;
  if (!d.sure) return <><b>Os dados não mostram diferença segura.</b> {numbers}. A distância cabe na margem de erro.</>;
  return d.diff > 0
    ? <><b>Aqui a teoria bate.</b> {numbers}.</>
    : <><b>Ser raro, sozinho, não ajudou.</b> {numbers}. O que é comum pode ser comum porque funciona.</>;
}

function Proof({ map, rows }: { map: MarketMap; rows: GameRow[] }) {
  const tests = useMemo(() => {
    const run = (key: string, label: string, list: Sophistication[]) => {
      const test = differenceTest(rows, list.map((g) => g.tag));
      return test ? [{ key, label, test }] : [];
    };
    return { all: differenceTest(rows, map.genres.map((g) => g.tag)), stages: SOPH_STAGES.flatMap((s) => run(String(s.stage), `${s.stage}. ${s.label}`, map.genres.filter((g) => g.stage === s.stage))) };
  }, [map, rows]);
  const { all, stages } = tests;
  if (!all || !stages.length) return null;
  const views: Views = {
    id: "sofisticacao-prova", first: "barras",
    options: [
      { kind: "linhas", draw: () => <CategoryLine names={stages.map((s) => s.label)} sets={[{ name: RARE, values: stages.map((s) => rateOf(s.test.rare)) }, { name: COMMON, values: stages.map((s) => rateOf(s.test.common)), color: GRAY }]} format={(v) => pct(v)} label="Estreias que vingam, com e sem algo raro" /> },
      { kind: "barras", draw: () => <PairBars names={[RARE, COMMON]} colors={[SERIES[0]!, GRAY]} format={(v) => pct(v)} rows={stages.map((s) => ({ key: s.key, label: s.label, a: rateOf(s.test.rare), b: rateOf(s.test.common), note: s.test.sure ? "diferença segura" : "cabe na margem de erro", tip: `${int(s.test.rare.games)} estreias com algo raro, ${int(s.test.common.games)} só com o comum` }))} /> },
      {
        kind: "pizza", note: `As ${int(all.rare.games + all.common.games)} estreias medidas, pelo que têm e pelo que deu.`,
        draw: () => <Pie ordered label="Estreias por traço e resultado" format={(v) => `${int(v)} estreias`} parts={[
          { label: "Algo raro, vingou", value: all.rare.ok, color: SERIES[0]! }, { label: "Algo raro, não vingou", value: all.rare.games - all.rare.ok, color: ramp(5, 6) },
          { label: "Só o comum, vingou", value: all.common.ok, color: "#b9bcc6" }, { label: "Só o comum, não vingou", value: all.common.games - all.common.ok, color: INK.dim },
        ]} />,
      },
    ],
  };
  return (
    <Panel title="A teoria bate com os dados?" source="calculated" views={views}
      sub={<>Pela teoria, quanto mais visto o gênero, mais um jogo precisa ser diferente. {verdictOf(all)}</>}
      table={{ head: ["Estágio", "Estreias com algo raro", "Vingaram", "Estreias só com o comum", "Vingaram", "Diferença segura"], rows: stages.map(({ label, test }) => [label, int(test.rare.games), pct(rateOf(test.rare)), int(test.common.games), pct(rateOf(test.common)), test.sure ? "Sim" : "Não"]) }}>
      <p className="quiet after">Raro é o que menos de 12% dos jogos do gênero têm. A leitura vê só nome e descrição: uma novidade no jeito de jogar, na arte ou no ritmo não aparece aqui. Isto mostra associação, não causa.</p>
    </Panel>
  );
}

function Study({ genre: g, map, rows, byId, at }: { genre: Sophistication; map: MarketMap; rows: GameRow[]; byId: ReadonlyMap<number, GameRow>; at: number }) {
  const memory = useMemo(() => genreMemory(rows, g.tag, at), [rows, g.tag, at]);
  const stage = stageOf(g.stage);
  const breakouts = memory.breakouts.flatMap((b) => { const game = byId.get(b.id); return game ? [{ game, rare: b.rare }] : []; });
  return (
    <>
      <div className="headline slim">
        <p className="crumb"><a href={href("sofisticacao")}><ArrowLeft size={15} aria-hidden /> Sofisticação</a> / <a href={href("genero", g.tag)}>Estudo do gênero</a></p>
        <h1>{g.label} <StageMark stage={g.stage} /></h1>
        <p>{stage.seen}</p>
      </div>
      <dl className="stats six">
        <Stat label="Exposição" value={`${g.seen} de 100`} note="Posição em jogos e em visitas somadas" />
        <Stat label="Jogos parecidos ativos" value={int(g.games)} note={memory.tenth ? `O 10º mais antigo é de ${month(new Date(memory.tenth * 1000).toISOString())}` : undefined} />
        <Stat label="Visitas somadas" value={short(g.visits)} note="Desde a criação de cada jogo" />
        <Stat label="Mecânicas padrão" value={int(g.standard.length)} note={g.standard.map((m) => m.label).join(", ") || "Nenhuma se repete o bastante"} />
        <Stat label="Público em jogos com mais de 1 ano" value={pct(g.oldShare)} note={`Os 3 maiores têm ${pct(g.top3Share)}`} />
        <Stat label="Estreias que vingam" value={g.entrants < 5 ? "Poucas" : pct(g.entrantRate)} note={`${int(g.entrants)} estreias. Na base, ${pct(map.entrantRate)}`} />
      </dl>
      <div className="grid">
        <Advice genre={g} memory={memory} rows={rows} />
        <Panel title="Por que este estágio" source="analysis" className="span-5" actions={<GenrePicker value={g.tag} />} sub={`${stage.label}: ${stage.rule.toLowerCase()}.`}>
          <ol className="steps">{SOPH_STAGES.map((s) => <li key={s.stage} className={s.stage === g.stage ? "on" : ""} style={{ "--tone": stageColor(s.stage) } as CSSProperties}><b>{s.stage}. {s.label}</b><small>{s.rule}</small></li>)}</ol>
        </Panel>
      </div>
      <div className="grid">
        <Words memory={memory} games={g.games} />
        <Mechanics memory={memory} label={g.label} />
      </div>
      <Growth memory={memory} games={g.games} />
      {breakouts.length > 0 && (
        <Panel title="Estreias que furaram a fila" source="calculated" sub={`Jogos de 14 a 180 dias com ${TRACTION_CCU} jogadores ou mais, e o que eles têm que menos de 12% do gênero tem.`}>
          <div className="scroll"><table>
            <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">Idade</th><th>Raro no gênero</th></tr></thead>
            <tbody>{breakouts.map(({ game, rare }) => <tr key={game.id}><td><GameLink game={game} meta={game.creator} /></td><td className="num"><b>{int(game.ccu)}</b></td><td className="num">{age(game.ageDays)}</td><td>{rare.length ? <span className="chips">{rare.map((t) => <span key={t} className="chip">{tagLabel(t)}</span>)}</span> : <span className="none">Nada que dê para ler</span>}</td></tr>)}</tbody>
          </table></div>
        </Panel>
      )}
    </>
  );
}

/** O que a teoria manda fazer, com os nomes e números do gênero. */
function Advice({ genre: g, memory, rows }: { genre: Sophistication; memory: GenreMemory; rows: GameRow[] }) {
  const lifts = useMemo(() => mechanicLifts(rows, g.tag).filter((m) => m.sure && m.diff > 0).slice(0, 3), [rows, g.tag]);
  const worn = memory.words.filter((w) => w.share >= 0.1).slice(0, 4);
  const { difference: d } = memory;
  const tips: [boolean, string][] = [];
  if (g.standard.length) {
    const list = listed(g.standard.map((m) => `${m.label} (${pct(m.share)})`));
    tips.push([true, g.stage <= 2 ? `Os jogos do gênero já repetem: ${list}. É o ponto de partida.` : `Trate como mínimo: ${list}. É o que o jogador já espera encontrar.`]);
  }
  if (worn.length) tips.push([g.stage <= 2, g.stage <= 2 ? `As palavras ${listed(worn.map((w) => `“${w.text}”`))} são as mais repetidas. Com o gênero ainda pouco visto, elas ajudam o jogador a entender o jogo na hora.` : `No nome, ${listed(worn.map((w) => `“${w.text}” (${pct(w.share)} dos jogos)`))} já não ${worn.length > 1 ? "separam" : "separa"} ninguém. Junte algo que só o seu tem.`]);
  if (lifts.length) tips.push([true, `Os 25% maiores do gênero citam mais: ${listed(lifts.map((m) => `${m.label} (${pct(m.winners)} contra ${pct(m.others)})`))}.`]);
  if (g.stage === 5) {
    const held = (g.top3Share ?? 0) >= LOYAL.top3 ? `Os 3 maiores ficam com ${pct(g.top3Share)} do público` : `Só ${pct(g.entrantRate)} das ${int(g.entrants)} estreias seguram ${TRACTION_CCU} jogadores`;
    tips.push([false, `${held}. Entre para um grupo específico, não para o gênero todo.`]);
  }
  if (d) tips.push([d.sure && d.diff > 0, d.sure ? (d.diff > 0 ? `Neste gênero, ter algo raro andou junto com vingar: ${pct(rateOf(d.rare))} contra ${pct(rateOf(d.common))}.` : `Cuidado com ser diferente demais: ${pct(rateOf(d.rare))} das estreias com algo raro vingaram, contra ${pct(rateOf(d.common))} das outras.`) : `Ter um tema ou mecânica rara não mudou o resultado de forma segura: ${pct(rateOf(d.rare))} contra ${pct(rateOf(d.common))} das estreias.`]);
  return (
    <Panel title="O que mostrar para ser notado" source="hypothesis" className="span-7">
      <div className="reading">
        <p className="reading-pitch">{stage(g).play}</p>
        <ul className="points">{tips.map(([good, text]) => <li key={text}>{good ? <CircleCheck size={15} className="good" aria-label="Use" /> : <CircleAlert size={15} className="risk" aria-label="Atenção" />}{text}</li>)}</ul>
        <p className="quiet">A primeira frase é a teoria de Schwartz. A lista vem dos jogos da base, lidos pelo nome e pela descrição.</p>
        <div className="row"><button className="primary" onClick={() => { ideaDraft.set({ ...EMPTY_IDEA, genre: g.tag, manual: true }); go("criar"); }}>Testar uma ideia aqui</button><a className="ghost" href={href("genero", g.tag)}>Estudo de {g.label}</a></div>
      </div>
    </Panel>
  );
}
const stage = (g: Sophistication) => stageOf(g.stage);

function Words({ memory, games }: { memory: GenreMemory; games: number }) {
  return (
    <Panel title="Palavras que o jogador já viu" source="calculated" className="span-6" sub="As que mais se repetem nos nomes dos jogos ativos do gênero."
      views={memory.words.length ? categoryViews({
        id: "sofisticacao-palavras", label: "Palavras repetidas nos nomes", format: (v) => pct(v), rows: memory.words.map((w) => ({ key: w.text, label: `“${w.text}”`, value: w.share, note: `${int(w.games)} de ${int(games)} jogos` })),
        pie: { note: "Quanto cada palavra pesa entre as repetidas. Um nome pode ter mais de uma.", parts: memory.words.map((w) => ({ label: `“${w.text}”`, value: w.games })), format: (v) => `${int(v)} jogos` },
      }) : undefined}>
      {!memory.words.length && <Empty title="Nenhuma palavra se repete em 3 jogos" />}
    </Panel>
  );
}

function Mechanics({ memory, label }: { memory: GenreMemory; label: string }) {
  const list = memory.mechanics.filter((m) => m.games >= 2).slice(0, 8);
  const names: [string, string] = [label, "Base inteira"];
  const views: Views = {
    id: "sofisticacao-mecanicas", first: "barras",
    options: [
      { kind: "linhas", draw: () => <CategoryLine names={list.map((m) => m.label)} sets={[{ name: names[0], values: list.map((m) => m.share) }, { name: names[1], values: list.map((m) => m.usual), color: GRAY }]} format={(v) => pct(v)} label="Mecânicas do gênero contra a base" /> },
      { kind: "barras", draw: () => <PairBars names={names} colors={[SERIES[0]!, GRAY]} format={(v) => pct(v)} rows={list.map((m) => ({ key: m.tag, label: m.label, a: m.share, b: m.usual, note: m.standard ? "padrão no gênero" : undefined }))} /> },
      { kind: "pizza", note: "Cada fatia é a parte de todas as citações, porque um jogo pode citar várias.", draw: () => <Pie parts={memory.mechanics.map((m) => ({ label: m.label, value: m.games }))} format={(v) => `${int(v)} jogos`} label="Mecânicas citadas" /> },
    ],
  };
  return (
    <Panel title="Mecânicas que ele já conhece" source="calculated" className="span-6" sub="Entre os jogos que contam alguma mecânica na descrição. Padrão é a que aparece em 30% deles e é 1,5 vez mais comum aqui que na base." views={list.length ? views : undefined}
      table={{ head: ["Mecânica", "No gênero", "Na base", "Jogos", "Padrão"], rows: memory.mechanics.map((m) => [m.label, pct(m.share), pct(m.usual), int(m.games), m.standard ? "Sim" : "Não"]) }}>
      {!list.length && <Empty title="Poucas descrições citam mecânicas" />}
    </Panel>
  );
}

function Growth({ memory, games }: { memory: GenreMemory; games: number }) {
  const { growth, years } = memory;
  const format = (v: number) => int(v);
  const names = useMemo(() => growth.map((p) => month(new Date(p.t * 1000).toISOString())), [growth]);
  const sets = useMemo(() => [{ name: "jogos", values: growth.map((p) => p.games) }], [growth]);
  const bars = useMemo(() => growth.map((p) => ({ t: p.t, v: p.games })), [growth]);
  if (growth.length < 3) return null;
  return (
    <Panel title="Quando o gênero encheu" source="verified" sub={`Dos ${int(games)} jogos ativos hoje, quantos já existiam no fim de cada mês. Os que morreram antes não aparecem, então o passado parece mais vazio do que foi.`}
      table={{ head: ["Mês", "Jogos que já existiam"], rows: growth.map((p, i) => [names[i]!, int(p.games)]).reverse() }}
      views={{
        id: "sofisticacao-crescimento", first: "linhas",
        options: [
          { kind: "linhas", draw: () => <CategoryLine names={names} sets={sets} format={format} label="Jogos que já existiam" height={260} /> },
          { kind: "barras", draw: () => <TimeBars points={bars} daily format={format} name="jogos que já existiam" height={260} /> },
          { kind: "pizza", note: "Em que ano foram criados os jogos que ainda têm público.", draw: () => <Pie ordered parts={years.map((y) => ({ label: y.label, value: y.games }))} format={(v) => `${int(v)} jogos`} label="Ano de criação" /> },
        ],
      }} />
  );
}
