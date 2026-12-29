import { useMemo, useState } from "react";
import type { GameRow, GenreStats, Overview } from "../../../shared/types.ts";
import { ageViews, timeViews } from "../charts/game-charts.tsx";
import { categoryViews } from "../charts/kinds.tsx";
import { useView } from "../components/chart-tools.tsx";
import { Delta, Empty, GameLink, Loading, Panel, Score, Spark, SplitBar, Tabs, gameTitle, Icon } from "../components/ui.tsx";
import { OpportunityCard } from "../components/opportunity.tsx";
import { useCatalog, useGenres, useMarket, useMeta, useOverview, useTrends } from "../lib/data.ts";
import { age, dateTime, dateUtc, dec, int, pct, short } from "../lib/format.ts";
import { explore, go, href } from "../lib/state.ts";
import { queryGames } from "../../../shared/query.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";

export default function Painel() {
  const { data: overview, error } = useOverview();
  const { data: catalog } = useCatalog();
  const { data: genres } = useGenres();
  const { data: market } = useMarket();
  const { data: trends } = useTrends();
  const highlighted = useMemo(() => new Set(trends?.emerging), [trends]);
  if (!overview || !catalog || !genres || !market || !trends) return <Loading error={error} />;
  const t = overview.totals;
  const pick = (ids: number[]) => ids.flatMap((id) => catalog.byId.get(id) ?? []);
  const emerging = pick(overview.emerging);

  return (
    <>
      <div className="headline">
        <h1>{short(t.ccu)} pessoas jogando agora em {int(t.games)} jogos acompanhados</h1>
        <dl className="figures">
          <div><dt>Mercado em 24 h</dt><dd><Delta value={overview.g24} empty="Aguardando" /></dd></div>
          <div><dt>Mercado em 7 dias</dt><dd><Delta value={overview.g7} empty="Aguardando" /></dd></div>
          <div><dt>Nascidos em 7 dias</dt><dd>{int(t.newGames7)}</dd></div>
          <div><dt>Visitas em 24 h</dt><dd>{t.visits24 == null ? <span className="none">Aguardando</span> : short(t.visits24)}</dd></div>
          <div><dt>Criadores</dt><dd>{int(t.creators)}</dd></div>
        </dl>
      </div>

      <div className="grid">
        <MarketPanel overview={overview} />
        <Movers overview={overview} pick={pick} />
      </div>

      <Panel title="Emergentes antes de estourar" source="calculated" className="flush"
        sub="Jogos novos ou acelerando que ainda não são gigantes, ordenados por tração."
        actions={<a className="ghost" href={href("tendencias")}>Ver todos</a>}>
        <div className="cards">{emerging.slice(0, 8).map((g) => <EmergingCard key={g.id} game={g} />)}</div>
        {!emerging.length && <Empty title="Nenhum jogo passou no corte agora">O corte pede de 30 a 8 mil jogadores, tração alta e até 150 dias de vida, ou uma aceleração forte.</Empty>}
      </Panel>

      <div className="grid">
        <Biggest rows={catalog.rows} />
        <Panel title="Jogos por faixa de público" source="calculated" className="span-5" sub="Quantos jogos existem em cada tamanho e que parte dos jogadores fica com eles."
          table={{ head: ["Jogadores", "Jogos", "Jogando agora", "Parte do público"], rows: overview.ccuBuckets.map((b) => [b.label, int(b.games), int(b.ccu), pct(b.ccu / Math.max(t.ccu, 1), 1)]) }}
          views={categoryViews({
            id: "faixas-publico", label: "Público por tamanho de jogo", format: (v) => (v > 0 && v < 0.001 ? "< 0,1%" : pct(v, v < 0.01 ? 1 : 0)), pie: { note: "Cada fatia é a parte dos jogadores que está em jogos desse tamanho.", ordered: true, format: (v) => `${pct(v, 1)} dos jogadores` },
            rows: [...overview.ccuBuckets].reverse().filter((b) => b.games > 0).map((b) => ({ key: b.label, label: `${b.label} jogadores`, value: b.ccu / Math.max(t.ccu, 1), note: `${int(b.games)} ${b.games === 1 ? "jogo" : "jogos"}` })),
          })} />
      </div>

      <div className="grid">
        <Panel title="Onde estão os jogos novos com público" source="verified" className="span-7" sub="Idade de cada jogo e quantos jogadores ele tem."
          table={{ head: ["Jogo", "Dias de vida", "Jogando"], rows: emerging.map((g) => [gameTitle(g.name), int(g.ageDays), int(g.ccu)]) }}
          views={ageViews(catalog.rows, highlighted, (id) => go("jogo", id))} />
        <GenreShares genres={genres} />
      </div>

      <div className="grid">
        <Panel title="Quem fica com o público" source="calculated" className="span-6" sub="Parte dos jogadores por posição no ranking da base."
          views={splitViews("concentracao", "Público por posição no ranking", [
            { label: "10 maiores", value: overview.concentration.top10 }, { label: "11 a 50", value: overview.concentration.top50 },
            { label: "51 a 100", value: overview.concentration.top100 }, { label: "Todos os outros", value: overview.concentration.rest },
          ])} />
        <Panel title="Idade dos jogos que têm público" source="calculated" className="span-6" sub="Parte dos jogadores por tempo de vida do jogo."
          views={splitViews("idade-dos-jogos", "Público por idade do jogo", overview.ageMix.map((a) => ({ label: a.bucket, value: a.ccu / Math.max(t.ccu, 1) })))} />
      </div>

      <Panel title="Oportunidades com maior nota" source="hypothesis" className="flush" sub="Nichos com demanda comprovada e espaço para entrar. São pontos de partida para pesquisa, não garantias."
        actions={<a className="ghost" href={href("mercado")}>Ver análise</a>}>
        <div className="opps">{market.opportunities.slice(0, 4).map((o) => <OpportunityCard key={o.id} item={o} />)}</div>
      </Panel>
    </>
  );
}

/** Um todo já dividido: a barra única é a forma própria. */
const splitViews = (id: string, label: string, parts: { label: string; value: number }[]) => categoryViews({
  id, label, format: (v) => pct(v), rows: parts.map((x) => ({ key: x.label, ...x })), pie: { note: "As fatias somam todos os jogadores da base.", ordered: true, format: (v) => `${pct(v, 1)} dos jogadores` },
  own: { kind: "unica", draw: () => <SplitBar format={(v) => pct(v)} parts={parts} /> },
});

function MarketPanel({ overview }: { overview: Overview }) {
  const { data: meta } = useMeta();
  const hasLong = overview.marketLong.length >= 5;
  const [view, setView] = useState<"hour" | "day">(overview.market.length < 24 && hasLong ? "day" : "hour");
  const day = view === "day" && hasLong;
  const points = day ? overview.marketLong : overview.market;
  return (
    <Panel title="Jogadores no mercado" source={day ? "imported" : "calculated"} className="span-7"
      sub={day
        ? `Média diária de ${int(overview.marketLongPanel)} jogos com histórico completo no período, com dados importados.`
        : `Soma dos mesmos ${int(overview.marketPanel)} jogos com 500 ou mais jogadores, hora a hora.`}
      actions={hasLong && <Tabs label="Resolução" value={view} onChange={setView} options={[["hour", "Por hora"], ["day", "Por dia"]]} />}
      table={points.length >= 2 ? { head: [day ? "Dia" : "Horário", "Jogadores"], rows: [...points].reverse().slice(0, 200).map((p) => [day ? dateUtc(p.t) : dateTime(p.t), int(p.ccu)]) } : undefined}
      views={points.length >= 2 ? timeViews({ id: "mercado", points, daily: day, name: day ? "média de jogadores" : "jogadores", height: 300 }) : undefined}>
      {points.length < 2 && <Empty title="A linha do tempo começou agora">Primeira leitura em {dateTime(meta?.firstSnapshotAt)}. A partir da segunda hora de coleta o gráfico se desenha sozinho.</Empty>}
    </Panel>
  );
}

function Movers({ overview, pick }: { overview: Overview; pick: (ids: number[]) => GameRow[] }) {
  const [view, setView] = useState<"up" | "down" | "spike">("up");
  const list = view === "spike" ? [] : pick(view === "up" ? overview.gainers : overview.losers);
  const waiting = overview.gainers.length + overview.losers.length === 0;
  return (
    <Panel title="Maiores movimentos" source="calculated" className="span-5" actions={<Tabs label="Tipo" value={view} onChange={setView} options={[["up", "Altas"], ["down", "Quedas"], ["spike", "Saltos"]]} />}
      sub={view === "spike" ? "Última leitura muito acima do normal do jogo naquele horário." : "Jogos com 100 ou mais jogadores, comparando os mesmos horários."}>
      {view === "spike" ? (
        overview.spikes.length ? (
          <ul className="list">{overview.spikes.slice(0, 8).map((s) => {
            const g = pick([s.id])[0];
            return g && <li key={s.id}><GameLink game={g} meta={`Normal: ${int(s.usual)}`} /><b>{int(s.now)}</b><span className="delta up">{dec(s.ratio)}x</span></li>;
          })}</ul>
        ) : <Empty title="Nenhum salto agora">A detecção usa os últimos 8 dias de leitura para saber o que é normal em cada jogo.</Empty>
      ) : list.length ? (
        <ul className="list">{list.slice(0, 8).map((g) => <li key={g.id}><GameLink game={g} /><b>{short(g.ccu)}</b><Delta value={g.g24 ?? g.g7} /></li>)}</ul>
      ) : waiting ? <Empty title="Aguardando 2 dias de leitura">Comparar horários diferentes criaria altas falsas. Até lá, veja os emergentes, que usam idade, público e ritmo de visitas.</Empty>
        : <Empty title="Nada relevante neste sentido">Nenhum jogo variou mais de 3%.</Empty>}
    </Panel>
  );
}

const SIZES = {
  ccu: { label: "Jogando", sub: "Última leitura de cada jogo." },
  visits: { label: "Visitas", sub: "Total desde a criação. Favorece jogos antigos." },
  favorites: { label: "Favoritos", sub: "Total desde a criação." },
} as const;

function Biggest({ rows }: { rows: GameRow[] }) {
  const [key, setKey] = useState<keyof typeof SIZES>("ccu");
  const top = useMemo(() => queryGames(rows, { sort: key, size: 8 }).rows, [rows, key]);
  return (
    <Panel title="Maiores jogos" source="verified" className="span-7" sub={SIZES[key].sub}
      actions={<><Tabs label="Medida" value={key} onChange={setKey} options={[["ccu", "Jogando"], ["visits", "Visitas"], ["favorites", "Favoritos"]]} /><button className="ghost" onClick={() => explore({ sort: key })}>Ver todos</button></>}>
      <ol className="list ranked">{top.map((g, i) => <li key={g.id}><i>{i + 1}</i><GameLink game={g} size={32} /><b>{short(g[key])}</b><Delta value={g.g7 ?? g.g24} /></li>)}</ol>
    </Panel>
  );
}

function EmergingCard({ game }: { game: GameRow }) {
  return (
    <a className="card" href={href("jogo", game.id)}>
      <Icon game={game} size={64} />
      <div className="card-head">
        <b title={game.name}>{gameTitle(game.name)}</b>
        <small>{game.genre ? tagLabel(game.genre) : "Sem gênero"}, {age(game.ageDays)}</small>
      </div>
      <Spark values={game.spark} width={120} height={34} />
      <div className="card-foot"><strong>{short(game.ccu)}</strong><Delta value={game.g7 ?? game.g24 ?? game.gFirst} empty="" /><Score value={game.momentum} tone="heat" /></div>
    </a>
  );
}

function GenreShares({ genres }: { genres: GenreStats[] }) {
  const [all, setAll] = useState(false);
  const families = genres.filter((g) => !g.parent && g.active > 0).sort((a, b) => b.ccu - a.ccu);
  const rows = families.map((g) => ({ key: g.tag, label: g.label, value: g.share, href: href("genero", g.tag), tip: `${int(g.ccu)} jogadores em ${int(g.active)} jogos` }));
  const views = categoryViews({
    id: "publico-por-genero", label: "Público por gênero", format: (v) => pct(v, 1), rows: rows.slice(0, all ? undefined : 11),
    pie: { note: "Todas as famílias da base. As menores estão somadas em Outros.", parts: rows, format: (v) => `${pct(v, 1)} dos jogadores` },
  });
  const pie = useView(views)?.kind === "pizza";
  return (
    <Panel title="Público por gênero" source="calculated" className="span-5" sub="Parte dos jogadores de cada família. Cada jogo conta em um gênero só."
      actions={<a className="ghost" href={href("generos")}>Explorar</a>} views={views}>
      {!pie && families.length > 11 && <button className="link" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mais ${families.length - 11} gêneros`}</button>}
    </Panel>
  );
}
