import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, ExternalLink, Scale, Stethoscope, X } from "lucide-react";
import { useMemo, useState } from "react";
import { checkup } from "../../../shared/ideas.ts";
import { comparePeriods } from "../../../shared/periods.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import type { GameDetail, GameHistory, Insight } from "../../../shared/types.ts";
import { historyViews, periodViews } from "../charts/game-charts.tsx";
import { useCatalog, useDetail, useHistories } from "../lib/data.ts";
import { age, ago, date, dateTime, dateUtc, dec, int, NONE, pct, short } from "../lib/format.ts";
import { closeGame, compareList, explore, href, MAX_COMPARE, toggle, watchlist } from "../lib/state.ts";
import { Switchable } from "./chart-tools.tsx";
import { Dialog } from "./dialog.tsx";
import { standingViews } from "./standings.tsx";
import { Delta, Empty, GameLink, GenreLink, Icon, Loading, Panel, Score, Source, StageTag, Stat, Tabs, gameTitle } from "./ui.tsx";

type Tab = "resumo" | "porque" | "rivais" | "registro";
const RANGES: [string, string][] = [["24h", "24 h"], ["7d", "7 dias"], ["30d", "30 dias"], ["90d", "90 dias"], ["1a", "1 ano"], ["tudo", "Tudo"]];

export default function GameModal({ id }: { id: number }) {
  const { data, error } = useDetail(id);
  return (
    <Dialog key={id} label={data ? data.row.name : "Jogo"} className="game-modal" onClose={closeGame}>
      <header className="titlebar">
        <b>Propriedades</b>{data && <span>Jogo “{gameTitle(data.row.name)}”</span>}
        <button className="close" onClick={closeGame} aria-label="Fechar"><X size={16} /></button>
      </header>
      {data ? <Content detail={data} /> : <Loading error={error} />}
    </Dialog>
  );
}

function Content({ detail }: { detail: GameDetail }) {
  const { row, thumbs } = detail;
  const [tab, setTab] = useState<Tab>("resumo");
  const [cover, setCover] = useState(0);
  const watching = watchlist.use().includes(row.id);
  const comparing = compareList.use().includes(row.id);
  const full = compareList.use().length >= MAX_COMPARE;
  return (
    <>
      <div className="hero">
        {thumbs[cover] && <img className="cover" src={thumbs[cover]} alt="" onError={(e) => { e.currentTarget.hidden = true; }} />}
        <div className="hero-text">
          <Icon game={row} size={72} />
          <div>
            <h1>{gameTitle(row.name)}</h1>
            <p>
              <button className="link" onClick={() => explore({ creator: row.creatorId })}>{row.creator}</button>
              {row.verified && " (verificado)"} · {row.creatorType === "Group" ? "grupo" : "usuário"} · <StageTag stage={row.stage} />
            </p>
          </div>
        </div>
        {thumbs.length > 1 && (
          <div className="dots">{thumbs.map((t, i) => <button key={t} aria-label={`Imagem ${i + 1}`} aria-pressed={i === cover} onClick={() => setCover(i)} />)}</div>
        )}
      </div>
      <div className="modal-actions">
        <a className="primary" href={`https://www.roblox.com/games/${row.placeId}`} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden /> Abrir no Roblox</a>
        <button aria-pressed={watching} onClick={() => toggle(watchlist, row.id)}>{watching ? <BookmarkCheck size={16} aria-hidden /> : <Bookmark size={16} aria-hidden />} {watching ? "Na sua lista" : "Acompanhar"}</button>
        <button aria-pressed={comparing} disabled={!comparing && full} title={!comparing && full ? `Máximo de ${MAX_COMPARE} jogos` : undefined} onClick={() => toggle(compareList, row.id, MAX_COMPARE)}><Scale size={16} aria-hidden /> {comparing ? "Na comparação" : "Comparar"}</button>
        <Tabs label="Seções" value={tab} onChange={setTab} options={[["resumo", "Resumo"], ["porque", "Por que funciona"], ["rivais", "Concorrentes"], ["registro", "Registro"]]} />
      </div>
      <div className="modal-body">
        {tab === "resumo" && <Summary detail={detail} />}
        {tab === "resumo" && <Gallery images={thumbs} name={gameTitle(row.name)} />}
        {tab === "porque" && <Why detail={detail} />}
        {tab === "rivais" && <Rivals detail={detail} />}
        {tab === "registro" && <Log detail={detail} />}
      </div>
    </>
  );
}

/** Imagens que o criador publicou na página do jogo. */
function Gallery({ images, name }: { images: string[]; name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (images.length < 2) return null;
  const step = (by: number) => setOpen((i) => (i == null ? i : (i + by + images.length) % images.length));
  return (
    <section>
      <h3>Imagens oficiais <Source of="verified" /></h3>
      <div className="gallery">{images.map((src, i) => <button key={src} aria-label={`Ampliar imagem ${i + 1}`} onClick={() => setOpen(i)}><img src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.parentElement!.hidden = true; }} /></button>)}</div>
      {open != null && (
        <Dialog label={`Imagem ${open + 1} de ${name}`} className="viewer" onClose={() => setOpen(null)}>
          <div onKeyDown={(e) => { if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); }}>
            <img src={images[open]} alt={`Imagem ${open + 1} de ${name}`} />
            <footer>
              <button className="square" aria-label="Imagem anterior" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
              <span>{open + 1} de {images.length}</span>
              <button className="square" aria-label="Próxima imagem" autoFocus onClick={() => step(1)}><ChevronRight size={18} /></button>
              <button className="square" aria-label="Fechar imagem" onClick={() => setOpen(null)}><X size={16} /></button>
            </footer>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function historyTable(history: GameHistory): { head: string[]; rows: (string | number)[][] } {
  const line = (source: string, daily: boolean) => (p: GameHistory["own"][number]) => ({ t: p.t, cells: [daily ? dateUtc(p.t) : dateTime(p.t), int(p.avg), int(p.min), int(p.max), int(p.visits), source] });
  const rows = [...(history.imported?.points.map(line("Importado", true)) ?? []), ...history.own.map(line("Nossa coleta", history.resolution === "day"))];
  return { head: ["Quando", "Jogadores", "Mínimo", "Máximo", "Total de visitas", "Fonte"], rows: rows.sort((a, b) => b.t - a.t).map((r) => r.cells) };
}

/** Posição do jogo na base inteira, pela medida escolhida. */
function useRank(row: GameDetail["row"], key: "ccu" | "visits") {
  const rows = useCatalog().data?.rows;
  return useMemo(() => (rows && row[key] != null ? { place: rows.filter((r) => (r[key] ?? 0) > row[key]!).length + 1, total: rows.length } : null), [rows, row, key]);
}

function Summary({ detail }: { detail: GameDetail }) {
  const { row, passes, genreRank, earlier } = detail;
  const byCcu = useRank(row, "ccu");
  const byVisits = useRank(row, "visits");
  const [range, setRange] = useState(row.historySource === "own+imported" ? "90d" : "7d");
  const [metric, setMetric] = useState<"ccu" | "visits">("ccu");
  const { data, error, isPlaceholderData } = useHistories([row.id], range);
  const history = data?.[0];
  const points = (history?.own.length ?? 0) + (history?.imported?.points.length ?? 0);
  return (
    <>
      <dl className="stats six">
        <Stat label="Jogando agora" value={int(row.ccu)} note={<>{byCcu && `nº ${int(byCcu.place)} de ${int(byCcu.total)}. `}Lido {ago(row.lastAt)}</>} />
        <Stat label="24 horas" value={<Delta value={row.g24} empty="Aguardando" />} note={row.g24 != null && row.gImported && row.avg24 == null ? "Ontem contra anteontem, histórico importado" : row.g24 == null ? row.gFirst != null ? <>{<Delta value={row.gFirst} />} em {dec(row.gFirstHours)} h</> : "Precisa de 2 dias de leitura" : `Média de ${int(row.avg24)}`} />
        <Stat label="7 dias" value={<Delta value={row.g7} empty="Aguardando" />} note={row.g7 == null ? "Precisa de 8 dias de leitura" : row.gImported ? "Contra a semana anterior, com histórico importado" : "Contra a semana anterior"} />
        {row.importedPeak && row.importedPeak > (row.peak ?? 0)
          ? <Stat label="Maior pico visto" value={short(row.importedPeak)} note={`Em ${dateUtc(row.importedPeakDay! * 86_400)}, no histórico importado`} />
          : <Stat label="Maior pico visto" value={short(row.peak)} note={dateTime(row.peakAt)} />}
        <Stat label="Visitas" value={short(row.visits)} note={row.visits24 != null ? `+${short(row.visits24)} em 24 h` : `${short(row.vpd)} por dia desde a criação`} />
        <Stat label="Aprovação" value={row.likePct == null ? "sem dado" : `${dec(row.likePct)}%`} note={`${short(row.up)} a favor, ${short(row.down)} contra`} />
      </dl>

      <Panel title="Histórico" exportTitle={`Histórico de ${gameTitle(row.name)}`} className="history" table={history && points >= 2 ? historyTable(history) : undefined}
        views={!error && history && points >= 2 ? historyViews(history, metric, isPlaceholderData) : undefined}
        actions={<><Tabs label="Métrica" value={metric} onChange={setMetric} options={[["ccu", "Jogadores"], ["visits", "Visitas por dia"]]} /><Tabs label="Período" value={range} onChange={setRange} options={RANGES} /></>}>
        {error ? <Loading error={error} /> : !history ? <Loading /> : points < 2 && <Empty title="O histórico deste jogo está começando">Primeira leitura em {dateTime(row.firstSeen)}. O gráfico aparece a partir da segunda.</Empty>}
      </Panel>
      <div className="credits">
        <p><Source of="verified" /> Em azul: leituras da nossa coleta desde {date(row.firstSeen)}.</p>
        {history?.imported && <p><Source of="imported" /> Em cinza: média diária do <a href={history.imported.url} target="_blank" rel="noreferrer">{history.imported.source}</a>. Até 14 de dezembro ele lia poucas vezes por dia, então o número oscila com a hora da leitura.</p>}
      </div>

      <Periods id={row.id} />

      <div className="two">
        <div>
          <h3>Sobre o jogo</h3>
          <Description text={detail.description} />
        </div>
        <dl className="facts">
          <div><dt>Gênero <Source of="calculated" /></dt><dd>{row.genre ? <GenreLink tag={row.genre} /> : "Sem classificação"} {genreRank && genreRank.total > 1 && <small>nº {genreRank.rank} de {genreRank.total}</small>}</dd></div>
          <div><dt>Gênero no Roblox</dt><dd>{[row.og1, row.og2].filter(Boolean).join(" / ") || "Não informado"}</dd></div>
          <div><dt>Criado</dt><dd>{date(row.created)} ({age(row.ageDays)})</dd></div>
          <div><dt>Última atualização</dt><dd>{date(row.updated)} ({ago(row.updated)})</dd></div>
          <div><dt>Visitas</dt><dd>{int(row.visits)} {byVisits && <small>nº {int(byVisits.place)} da base</small>}</dd></div>
          {earlier && row.visits != null && row.visits >= earlier.visits && <div><dt>Em {date(earlier.t)} <Source of="verified" note="Leitura guardada pela versão anterior da plataforma, feita direto na API do Roblox." /></dt><dd>{int(earlier.ccu)} jogando <small>+{short(row.visits - earlier.visits)} visitas desde então</small></dd></div>}
          <div><dt>Favoritos</dt><dd>{int(row.favorites)}</dd></div>
          <div><dt>Curtidas e descurtidas</dt><dd>{int(row.up)} <small>e</small> {int(row.down)}</dd></div>
          <div><dt>Jogadores por servidor</dt><dd>{int(row.maxPlayers)}</dd></div>
          <div><dt>Acesso</dt><dd>{row.price ? `${int(row.price)} Robux` : "Grátis"}</dd></div>
          <div><dt>Passes à venda</dt><dd>{passes ? passes.count === 0 ? "Nenhum" : `${passes.count >= 100 ? "100 ou mais" : passes.count}${passes.median != null ? `, mediana de ${int(passes.median)} Robux` : ""}` : "Ainda não lido"}</dd></div>
          <div><dt>Tempo por visita <Source of="calculated" note="Jogadores simultâneos médios × 1.440 ÷ visitas do dia (Lei de Little)." /></dt><dd>{row.session == null ? "Precisa de 24 h de leitura" : `cerca de ${dec(row.session, 0)} min`}</dd></div>
          <div><dt>Tração <Source of="calculated" /></dt><dd><Score value={row.momentum} tone="heat" /></dd></div>
          <div><dt>Universe ID e Place ID</dt><dd className="ids">{row.id}<br />{row.placeId}</dd></div>
        </dl>
      </div>
    </>
  );
}

function Periods({ id }: { id: number }) {
  const { data } = useHistories([id], "90d");
  const now = useCatalog().data?.at ?? 0;
  const [days, setDays] = useState(7);
  const comparison = useMemo(() => (data?.[0] && now ? comparePeriods(data[0], days, now) : null), [data, days, now]);
  if (!comparison || !comparison.points.some((p) => p.current != null && p.previous != null)) return null;
  const rows: [string, { current: number; previous: number } | null][] = [["Média de jogadores", comparison.avg], ["Pico", comparison.peak], ["Visitas ganhas", comparison.visits]];
  return (
    <section className="periods">
      <header>
        <h3>Período contra período <Source of="calculated" /></h3>
        <Tabs label="Tamanho do período" value={String(days)} onChange={(v) => setDays(Number(v))} options={[["7", "7 dias"], ["14", "14 dias"], ["30", "30 dias"]]} />
      </header>
      <div className="two">
        <Switchable views={periodViews(comparison)} title="Período contra período" />
        <div>
          <table>
            <thead><tr><th>Medida</th><th className="num">Atual</th><th className="num">Anterior</th><th className="num">Variação</th></tr></thead>
            <tbody>{rows.map(([label, v]) => <tr key={label}><td>{label}</td><td className="num">{v ? short(v.current) : NONE}</td><td className="num">{v ? short(v.previous) : NONE}</td><td className="num"><Delta value={v?.previous ? v.current / v.previous - 1 : null} /></td></tr>)}</tbody>
          </table>
          <p className="quiet">Até ontem, dia da semana contra dia da semana. {comparison.paired === days ? "Todos os dias têm leituras suficientes." : `${comparison.paired} de ${days} dias têm leituras suficientes dos dois lados; ${comparison.avg ? "só eles entram na média e no pico." : "é pouco para comparar média e pico."}`}</p>
        </div>
      </div>
    </section>
  );
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return <p className="quiet">O criador não escreveu uma descrição.</p>;
  const long = text.length > 420;
  return (
    <>
      <p className="description">{long && !open ? `${text.slice(0, 400).trimEnd()}…` : text}</p>
      {long && <button className="link" onClick={() => setOpen(!open)}>{open ? "Mostrar menos" : "Ler tudo"}</button>}
    </>
  );
}

const KIND: Record<Insight["kind"], string> = { forca: "Pontos fortes", risco: "Riscos", contexto: "Contexto", hipotese: "Hipóteses para testar" };

function Why({ detail }: { detail: GameDetail }) {
  const { data: catalog } = useCatalog();
  const place = useMemo(() => (catalog ? checkup(catalog.rows, detail.row, catalog.at) : null), [catalog, detail.row]);
  const groups = (["forca", "risco", "contexto", "hipotese"] as const).map((k) => [k, detail.insights.filter((i) => i.kind === k)] as const).filter(([, l]) => l.length);
  return (
    <>
      <p className="lead">Comparação automática com jogos do mesmo gênero. Mostra associação entre números, não prova a causa do sucesso.</p>
      {place && (
        <section>
          <h3>Lugar entre {int(place.peers)} jogos de {tagLabel(place.scope)} <Source of="calculated" /></h3>
          <Switchable views={standingViews(place)} title="Lugar no gênero" />
          <a className="ghost" href={href("criar", `diagnostico-${detail.row.id}`)}><Stethoscope size={15} aria-hidden /> Diagnóstico completo</a>
        </section>
      )}
      {!groups.length && <Empty title="Ainda não há o que comparar">Faltam jogos parecidos ou histórico para este jogo.</Empty>}
      <div className="why">
        {groups.map(([kind, list]) => (
          <section key={kind} className={`why-${kind}`}>
            <h3>{KIND[kind]}</h3>
            {list.map((i) => <article key={i.title}><h4>{i.title} <Source of={i.provenance} /></h4><p>{i.detail}</p></article>)}
          </section>
        ))}
      </div>
      <h3>Como foi classificado</h3>
      <p className="quiet">Etiquetas saem do nome, da descrição e do gênero oficial. Uma mecânica listada foi mencionada pelo criador; ninguém jogou para conferir.</p>
      <div className="scroll">
        <table className="evidence">
          <thead><tr><th>Etiqueta</th><th>Tipo</th><th>Evidência</th></tr></thead>
          <tbody>{detail.tags.map((t) => <tr key={t.kind + t.tag}><td>{tagLabel(t.tag)}</td><td>{{ genre: "Gênero", theme: "Tema", mechanic: "Mecânica" }[t.kind]}</td><td>{t.evidence}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

function Rivals({ detail }: { detail: GameDetail }) {
  const { data } = useCatalog();
  const list = (ids: number[]) => ids.flatMap((id) => data?.byId.get(id) ?? []);
  const block = (title: string, ids: number[], empty: string) => (
    <section>
      <h3>{title}</h3>
      {ids.length === 0 ? <p className="quiet">{empty}</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">Tendência</th><th className="num">Aprovação</th><th className="num">Idade</th></tr></thead>
            <tbody>{list(ids).map((g) => <tr key={g.id}><td><GameLink game={g} /></td><td className="num">{int(g.ccu)}</td><td className="num"><Delta value={g.g7 ?? g.g24} /></td><td className="num">{g.likePct == null ? "sem dado" : pct(g.likePct / 100)}</td><td className="num">{age(g.ageDays)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
  return <>{block("Mais parecidos", detail.similar, "Nenhum jogo parecido na base.")}{block("Outros jogos do mesmo criador", detail.sameCreator, "Nenhum outro jogo deste criador na base.")}</>;
}

const FIELD: Record<string, string> = { nome: "Mudou de nome", genero: "Mudou de gênero no Roblox", servidor: "Mudou o tamanho do servidor", preco: "Mudou o preço de acesso", atualizacao: "Publicou atualização" };

function Log({ detail }: { detail: GameDetail }) {
  return (
    <>
      <section>
        <h3>Listas oficiais do Roblox</h3>
        {detail.chartHistory.length === 0 ? <p className="quiet">Não apareceu em nenhuma lista desde que é acompanhado.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Lista</th><th className="num">Melhor posição</th><th className="num">Última posição</th><th className="num">Visto por último</th></tr></thead>
              <tbody>{detail.chartHistory.map((c) => <tr key={c.sort}><td>{c.label}</td><td className="num">{c.bestRank}º</td><td className="num">{c.lastRank}º</td><td className="num">{ago(c.lastSeen)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
      <section>
        <h3>Mudanças percebidas pela coleta</h3>
        {detail.changes.length === 0 ? <p className="quiet">Nenhuma mudança desde {date(detail.row.firstSeen)}.</p> : (
          <ol className="log">{detail.changes.map((c, i) => <li key={i}><time>{dateTime(c.t)}</time><span><b>{FIELD[c.field] ?? c.field}</b>{c.field !== "atualizacao" && <> de “{c.from ?? "vazio"}” para “{c.to ?? "vazio"}”</>}</span></li>)}</ol>
        )}
      </section>
    </>
  );
}
