import { X } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { queryGames } from "../../../shared/query.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import type { GameRow } from "../../../shared/types.ts";
import { SERIES } from "../charts/chart.tsx";
import { CompareChart } from "../charts/game-charts.tsx";
import { Delta, Empty, Icon, Loading, Panel, Score, StageTag, Tabs, gameTitle } from "../components/ui.tsx";
import { useCatalog, useHistories } from "../lib/data.ts";
import { age, ago, date, dec, int, short } from "../lib/format.ts";
import { compareList, href, MAX_COMPARE, toggle } from "../lib/state.ts";

const LINES: [string, (r: GameRow) => React.ReactNode, ((r: GameRow) => number | null)?][] = [
  ["Jogando agora", (r) => int(r.ccu), (r) => r.ccu], ["Média de 24 h", (r) => int(r.avg24), (r) => r.avg24], ["Crescimento 24 h", (r) => <Delta value={r.g24} />, (r) => r.g24],
  ["Crescimento 7 dias", (r) => <Delta value={r.g7} />, (r) => r.g7], ["Crescimento 30 dias", (r) => <Delta value={r.g30} />, (r) => r.g30], ["Pico visto", (r) => int(r.peak), (r) => r.peak],
  ["Visitas", (r) => short(r.visits), (r) => r.visits], ["Visitas em 24 h", (r) => short(r.visits24), (r) => r.visits24], ["Visitas por dia desde a criação", (r) => short(r.vpd), (r) => r.vpd],
  ["Aprovação", (r) => (r.likePct == null ? "sem dado" : `${dec(r.likePct)}%`), (r) => r.likePct], ["Favoritos", (r) => short(r.favorites), (r) => r.favorites], ["Tempo por visita", (r) => (r.session == null ? "sem dado" : `${dec(r.session, 0)} min`), (r) => r.session],
  ["Tração", (r) => <Score value={r.momentum} tone="heat" />, (r) => r.momentum], ["Fase", (r) => <StageTag stage={r.stage} />], ["Gênero", (r) => (r.genre ? <a href={href("genero", r.genre)}>{tagLabel(r.genre)}</a> : "Sem gênero")],
  ["Servidor", (r) => `${int(r.maxPlayers)} jogadores`], ["Criado", (r) => `${date(r.created)} (${age(r.ageDays)})`], ["Atualizado", (r) => ago(r.updated)], ["Criador", (r) => r.creator],
];

export default function Comparar() {
  const { data } = useCatalog();
  const ids = compareList.use();
  const [range, setRange] = useState("30d");
  const [mode, setMode] = useState<"abs" | "index">("abs");
  const games = ids.flatMap((id) => data?.byId.get(id) ?? []);
  const { data: histories, error, isPlaceholderData } = useHistories(games.map((g) => g.id), range);
  if (!data) return <Loading />;
  const mechanics = [...new Set(games.flatMap((g) => g.mechanics))].map((m) => ({ m, n: games.filter((g) => g.mechanics.includes(m)).length })).sort((a, b) => b.n - a.n);

  return (
    <>
      <div className="headline slim"><h1>Comparar jogos</h1><p>Até {MAX_COMPARE} jogos lado a lado.</p></div>
      <div className="picks">
        {games.map((g, i) => (
          <div key={g.id} className="pick">
            <i style={{ background: SERIES[i] }} /><a href={href("jogo", g.id)}><Icon game={g} size={44} /><span><b>{gameTitle(g.name)}</b><small>{int(g.ccu)} jogando</small></span></a>
            <button aria-label={`Tirar ${gameTitle(g.name)}`} onClick={() => toggle(compareList, g.id)}><X size={16} /></button>
          </div>
        ))}
        {games.length < MAX_COMPARE && <Picker rows={data.rows} chosen={ids} />}
      </div>
      {games.length < 2 ? <Empty title="Escolha pelo menos dois jogos">Busque acima, marque jogos no <a href={href("explorar")}>explorador</a> ou use o botão Comparar na janela de um jogo.</Empty> : (
        <>
          <Panel title="Jogadores ao longo do tempo" source="verified" sub={mode === "index" ? "Cada jogo começa em 100, para comparar ritmo e não tamanho." : "Leituras da nossa coleta, precedidas pelo histórico importado quando existe."}
            actions={<><Tabs label="Escala" value={mode} onChange={setMode} options={[["abs", "Jogadores"], ["index", "Começa em 100"]]} /><Tabs label="Período" value={range} onChange={setRange} options={[["24h", "24 h"], ["7d", "7 dias"], ["30d", "30 dias"], ["90d", "90 dias"], ["1a", "1 ano"]]} /></>}>
            {!histories ? <Loading error={error} /> : histories.some((h) => h.own.length + (h.imported?.points.length ?? 0) > 1)
              ? <CompareChart histories={histories} games={games} indexed={mode === "index"} busy={isPlaceholderData} />
              : <Empty title="Histórico começando">Os gráficos aparecem a partir da segunda leitura.</Empty>}
          </Panel>
          <Panel title="Lado a lado" source="calculated">
            <div className="scroll"><table className="side">
              <thead><tr><th>Medida</th>{games.map((g) => <th key={g.id} className="num">{gameTitle(g.name)}</th>)}</tr></thead>
              <tbody>{LINES.map(([label, cell, value]) => {
                const known = value ? games.map(value).filter((v): v is number => v != null) : [];
                const best = known.length > 1 && new Set(known).size > 1 ? Math.max(...known) : null;
                return <tr key={label}><th scope="row">{label}</th>{games.map((g) => <td key={g.id} className={`num ${best != null && value!(g) === best ? "best" : ""}`}>{cell(g)}</td>)}</tr>;
              })}</tbody>
            </table></div>
          </Panel>
          {mechanics.length > 0 && (
            <Panel title="Mecânicas citadas" source="calculated" sub="O que cada criador menciona na descrição.">
              <div className="scroll"><table className="side">
                <thead><tr><th>Mecânica</th>{games.map((g) => <th key={g.id} className="num">{gameTitle(g.name)}</th>)}</tr></thead>
                <tbody>{mechanics.map(({ m }) => <tr key={m}><th scope="row">{tagLabel(m)}</th>{games.map((g) => <td key={g.id} className="num">{g.mechanics.includes(m) ? <b>Sim</b> : <span className="none">Não</span>}</td>)}</tr>)}</tbody>
              </table></div>
            </Panel>
          )}
        </>
      )}
    </>
  );
}

export function Picker({ rows, chosen, onPick, placeholder = "Adicionar jogo" }: { rows: GameRow[]; chosen: number[]; onPick?: (id: number) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const found = query.trim() ? queryGames(rows, { q: query, size: 7 }).rows.filter((r) => !chosen.includes(r.id)) : [];
  const choose = (id: number) => {
    if (onPick) onPick(id);
    else toggle(compareList, id, MAX_COMPARE);
    setText("");
  };
  return (
    <div className="picker">
      <input id={`pick-${placeholder}`} type="search" value={text} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) choose(found[0].id); }} />
      {found.length > 0 && <ul>{found.map((g) => <li key={g.id}><button onClick={() => choose(g.id)}><Icon game={g} size={30} /><span>{gameTitle(g.name)}</span><small>{int(g.ccu)}</small></button></li>)}</ul>}
    </div>
  );
}
