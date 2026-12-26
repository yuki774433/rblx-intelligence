import { Download, LayoutGrid, RotateCcw, Rows3, Scale } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { queryGames } from "../../../shared/query.ts";
import { childrenOf, GENRES, MECHANICS, tagLabel, THEMES } from "../../../shared/taxonomy.ts";
import type { GameQuery, GameRow, SortKey } from "../../../shared/types.ts";
import { Delta, Empty, GameLink, Icon, Loading, Score, Spark, StageTag, gameTitle, stageLabel } from "../components/ui.tsx";
import { isStatic, useCatalog } from "../lib/data.ts";
import { age, ago, dec, int, NONE, short } from "../lib/format.ts";
import { compareList, explorerView, filters, go, href, MAX_COMPARE, toggle } from "../lib/state.ts";

const PRESETS: { label: string; help: string; query: GameQuery }[] = [
  { label: "Novos com tração", help: "Até 90 dias e 100 ou mais jogadores", query: { maxAge: 90, minCcu: 100, sort: "momentum" } },
  { label: "Acelerando", help: "Visitas muito acima da própria média", query: { minCcu: 50, sort: "accel" } },
  { label: "Bem avaliados e pequenos", help: "92% de aprovação com menos de 500 jogadores", query: { minLike: 92, minCcu: 20, maxCcu: 500, sort: "likePct" } },
  { label: "Sessões longas", help: "Onde as pessoas ficam mais tempo", query: { minCcu: 100, sort: "session" } },
  { label: "Em queda", help: "Perderam 20% ou mais", query: { stage: "queda", sort: "g7", dir: "asc", minCcu: 50 } },
  { label: "Gigantes", help: "10 mil jogadores ou mais", query: { minCcu: 10_000, sort: "ccu" } },
];

type Column = { key: SortKey; label: string; help: string; cell: (r: GameRow) => React.ReactNode };
const COLUMNS: Column[] = [
  { key: "ccu", label: "Jogando", help: "Jogadores na última leitura", cell: (r) => <b>{int(r.ccu)}</b> },
  { key: "g24", label: "24 h", help: "Contra os mesmos horários do dia anterior", cell: (r) => <Delta value={r.g24} /> },
  { key: "g7", label: "7 dias", help: "Contra a semana anterior", cell: (r) => <Delta value={r.g7} /> },
  { key: "momentum", label: "Tração", help: "Nota de 0 a 100 que junta crescimento, ritmo de visitas, idade e listas oficiais", cell: (r) => <Score value={r.momentum} tone="heat" /> },
  { key: "visits", label: "Visitas", help: "Total desde a criação", cell: (r) => short(r.visits) },
  { key: "likePct", label: "Aprovação", help: "Curtidas sobre o total de votos", cell: (r) => (r.likePct == null ? <span className="none">{NONE}</span> : `${dec(r.likePct)}%`) },
  { key: "ageDays", label: "Idade", help: "Tempo desde a criação", cell: (r) => age(r.ageDays) },
  { key: "updated", label: "Atualizado", help: "Última publicação do criador", cell: (r) => ago(r.updated) },
];
/** Só aparece na tabela enquanto a ordenação usa o campo. */
const EXTRA: Column[] = [
  { key: "g30", label: "30 dias", help: "Contra os 30 dias anteriores", cell: (r) => <Delta value={r.g30} /> },
  { key: "accel", label: "Aceleração", help: "Visitas do dia divididas pela média da vida do jogo", cell: (r) => (r.accel == null ? <span className="none">{NONE}</span> : `${dec(r.accel)}x`) },
  { key: "visits24", label: "Visitas 24 h", help: "Visitas ganhas em 24 horas", cell: (r) => short(r.visits24) },
  { key: "vpd", label: "Visitas/dia", help: "Média desde a criação", cell: (r) => short(r.vpd) },
  { key: "favorites", label: "Favoritos", help: "Total de favoritos", cell: (r) => short(r.favorites) },
  { key: "session", label: "Por visita", help: "Tempo médio por visita, calculado", cell: (r) => (r.session == null ? <span className="none">{NONE}</span> : `${dec(r.session, 0)} min`) },
  { key: "peak", label: "Pico visto", help: "Maior leitura da nossa coleta", cell: (r) => short(r.peak) },
];
const SORTS: [SortKey, string][] = [["ccu", "Jogando"], ["momentum", "Tração"], ["g24", "Crescimento 24 h"], ["g7", "Crescimento 7 dias"], ["g30", "Crescimento 30 dias"], ["accel", "Aceleração de visitas"], ["visits", "Visitas"], ["visits24", "Visitas em 24 h"], ["vpd", "Visitas por dia"], ["favorites", "Favoritos"], ["likePct", "Aprovação"], ["session", "Tempo por visita"], ["peak", "Pico visto"], ["created", "Mais novos"], ["updated", "Atualizados há pouco"], ["name", "Nome"]];
const CCU: [string, number | undefined, number | undefined][] = [["Todos", undefined, undefined], ["5 ou mais", 5, undefined], ["50 a 499", 50, 499], ["500 a 4.999", 500, 4999], ["5 mil a 49 mil", 5000, 49_999], ["50 mil ou mais", 50_000, undefined]];
const AGES: [string, number | undefined, number | undefined][] = [["Todas", undefined, undefined], ["Até 7 dias", undefined, 7], ["Até 30 dias", undefined, 30], ["Até 90 dias", undefined, 90], ["Até 1 ano", undefined, 365], ["Mais de 1 ano", 365, undefined], ["Mais de 3 anos", 1095, undefined]];
const SIZE = 50;

export default function Explorar() {
  const { data } = useCatalog();
  const query = filters.use();
  const view = explorerView.use();
  const compare = compareList.use();
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(query);
  const result = useMemo(() => (data ? queryGames(data.rows, { ...deferred, page, size: SIZE }) : null), [data, deferred, page]);
  if (!data || !result) return <Loading />;

  const set = (patch: GameQuery) => {
    setPage(1);
    filters.set((q) => ({ ...q, ...patch }));
  };
  const reset = () => {
    setPage(1);
    filters.set({ sort: "ccu", dir: "desc" });
  };
  const sortBy = (key: SortKey) => set(query.sort === key ? { dir: query.dir === "asc" ? "desc" : "asc" } : { sort: key, dir: key === "name" || key === "ageDays" ? "asc" : "desc" });
  const pages = Math.max(1, Math.ceil(result.total / SIZE));
  const creator = query.creator ? data.rows.find((r) => r.creatorId === query.creator)?.creator : null;
  const extra = EXTRA.find((c) => c.key === query.sort);
  const columns = extra ? [COLUMNS[0]!, extra, ...COLUMNS.slice(1, -1)] : COLUMNS;
  const rangeOf = (options: typeof CCU, lo?: number, hi?: number) => String(Math.max(0, options.findIndex((o) => o[1] === lo && o[2] === hi)));

  return (
    <>
      <div className="headline slim">
        <h1>Explorar jogos</h1>
        <p>{int(result.total)} jogos, {short(result.sumCcu)} pessoas jogando agora</p>
      </div>
      <div className="presets" role="group" aria-label="Filtros prontos">
        {PRESETS.map((p) => <button key={p.label} title={p.help} aria-pressed={JSON.stringify(query) === JSON.stringify({ dir: "desc", ...p.query })} onClick={() => { setPage(1); filters.set({ dir: "desc", ...p.query }); }}>{p.label}</button>)}
      </div>
      <form className="filters" onSubmit={(e) => e.preventDefault()}>
        <label className="grow">Buscar<input id="f-q" type="search" value={query.q ?? ""} placeholder="Nome ou criador" onChange={(e) => set({ q: e.target.value || undefined })} /></label>
        <label>Gênero<select id="f-genre" value={query.genre ?? ""} onChange={(e) => set({ genre: e.target.value || undefined })}>
          <option value="">Todos</option>
          {GENRES.filter((g) => !g.parent).map((f) => (
            <optgroup key={f.id} label={f.label}><option value={f.id}>{f.label} (todos)</option>{childrenOf(f.id).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>
          ))}
        </select></label>
        <label>Tema<select id="f-theme" value={query.theme ?? ""} onChange={(e) => set({ theme: e.target.value || undefined })}><option value="">Todos</option>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label>Mecânica<select id="f-mech" value={query.mechanic ?? ""} onChange={(e) => set({ mechanic: e.target.value || undefined })}><option value="">Todas</option>{MECHANICS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label>Público<select id="f-ccu" value={rangeOf(CCU, query.minCcu, query.maxCcu)} onChange={(e) => { const o = CCU[Number(e.target.value)]!; set({ minCcu: o[1], maxCcu: o[2] }); }}>{CCU.map((o, i) => <option key={o[0]} value={i}>{o[0]}</option>)}</select></label>
        <label>Idade<select id="f-age" value={rangeOf(AGES, query.minAge, query.maxAge)} onChange={(e) => { const o = AGES[Number(e.target.value)]!; set({ minAge: o[1], maxAge: o[2] }); }}>{AGES.map((o, i) => <option key={o[0]} value={i}>{o[0]}</option>)}</select></label>
        <label>Fase<select id="f-stage" value={query.stage ?? ""} onChange={(e) => set({ stage: e.target.value || undefined })}><option value="">Todas</option>{(["nascente", "ascendente", "pico", "estavel", "consolidado", "queda"] as const).map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></label>
        <label>Ordenar por<select id="f-sort" value={query.sort ?? "ccu"} onChange={(e) => set({ sort: e.target.value as SortKey, dir: e.target.value === "name" ? "asc" : "desc" })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <div className="filter-tools">
          <button type="button" className="square" onClick={reset} title="Limpar filtros" aria-label="Limpar filtros"><RotateCcw size={17} /></button>
          <button type="button" className="square" onClick={() => explorerView.set(view === "table" ? "cards" : "table")} title={view === "table" ? "Ver em cartões" : "Ver em tabela"} aria-label={view === "table" ? "Ver em cartões" : "Ver em tabela"}>{view === "table" ? <LayoutGrid size={17} /> : <Rows3 size={17} />}</button>
          <a className="square" href={isStatic ? "./data/jogos.csv" : `./api/games.csv?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))}`} download title={isStatic ? "Baixar a base em CSV" : "Baixar esta seleção em CSV"} aria-label="Baixar CSV"><Download size={17} /></a>
        </div>
      </form>
      {(creator || query.genre) && (
        <p className="active-filter">
          {creator && <button className="chip" onClick={() => set({ creator: undefined })}>Criador: {creator} ✕</button>}
          {query.genre && <label className="check"><input id="f-wide" type="checkbox" checked={query.wide ?? false} onChange={(e) => set({ wide: e.target.checked || undefined })} /> Incluir jogos em que {tagLabel(query.genre)} é secundário</label>}
        </p>
      )}

      {!result.rows.length ? <Empty title="Nenhum jogo com esses filtros">Tire um filtro ou <button className="link" onClick={reset}>comece de novo</button>.</Empty> : view === "table" ? (
        <div className="scroll panel flat">
          <table className="games">
            <thead>
              <tr>
                <th><span className="sr">Comparar</span></th><th>Jogo</th><th>Histórico</th>
                {columns.map((c) => <th key={c.key} className="num" aria-sort={query.sort === c.key ? (query.dir === "asc" ? "ascending" : "descending") : undefined}><button title={c.help} onClick={() => sortBy(c.key)}>{c.label}{query.sort === c.key ? (query.dir === "asc" ? " ↑" : " ↓") : ""}</button></th>)}
                <th>Fase</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.id} onClick={(e) => { if (!(e.target as Element).closest("a,button,input,label")) go("jogo", r.id); }}>
                  <td><input type="checkbox" aria-label={`Comparar ${gameTitle(r.name)}`} checked={compare.includes(r.id)} disabled={!compare.includes(r.id) && compare.length >= MAX_COMPARE} onChange={() => toggle(compareList, r.id, MAX_COMPARE)} /></td>
                  <td><GameLink game={r} size={40} /></td><td><Spark values={r.spark} /></td>
                  {columns.map((c) => <td key={c.key} className="num">{c.cell(r)}</td>)}
                  <td><StageTag stage={r.stage} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="cards wide-cards">
          {result.rows.map((r) => (
            <a key={r.id} className="card" href={href("jogo", r.id)}>
              <Icon game={r} size={72} />
              <div className="card-head"><b title={r.name}>{gameTitle(r.name)}</b><small>{r.genre ? tagLabel(r.genre) : "Sem gênero"}, {age(r.ageDays)}</small></div>
              <Spark values={r.spark} width={120} height={34} />
              <div className="card-foot"><strong>{short(r.ccu)}</strong><Delta value={r.g7 ?? r.g24} empty="" /><Score value={r.momentum} tone="heat" /></div>
            </a>
          ))}
        </div>
      )}
      <div className="pager">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
        <span>Página {page} de {int(pages)}</span>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button>
      </div>
      {compare.length > 0 && (
        <div className="tray">
          <span className="stack">{compare.flatMap((id) => data.byId.get(id) ?? []).map((g) => <Icon key={g.id} game={g} size={34} />)}</span>
          <a className="primary" href={href("comparar")}><Scale size={16} aria-hidden /> Comparar {compare.length}</a>
          <button onClick={() => compareList.set([])}>Limpar</button>
        </div>
      )}
    </>
  );
}
