import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, Database, Folder, Gauge, Layers, Lightbulb, Radar, Scale, Search, Store, TrendingUp } from "lucide-react";
import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Meta } from "../../shared/types.ts";
import { ExplorerDock } from "./components/explorer-dock.tsx";
import { SearchPalette } from "./components/search.tsx";
import { Empty, Loading } from "./components/ui.tsx";
import { ANALYSIS_KEYS, useCatalog, useMeta } from "./lib/data.ts";
import { ago, clock, dateTime, int } from "./lib/format.ts";
import { compareList, href, useKey, useRoute, watchlist } from "./lib/state.ts";

const Painel = lazy(() => import("./pages/painel.tsx"));
const Explorar = lazy(() => import("./pages/explorar.tsx"));
const Tendencias = lazy(() => import("./pages/tendencias.tsx"));
const Generos = lazy(() => import("./pages/generos.tsx"));
const Genero = lazy(() => import("./pages/genero.tsx"));
const Mercado = lazy(() => import("./pages/mercado.tsx"));
const Sofisticacao = lazy(() => import("./pages/sofisticacao.tsx"));
const Criar = lazy(() => import("./pages/criar.tsx"));
const Comparar = lazy(() => import("./pages/comparar.tsx"));
const Lista = lazy(() => import("./pages/lista.tsx"));
const Dados = lazy(() => import("./pages/dados.tsx"));
const GameModal = lazy(() => import("./components/game-modal.tsx"));

const NAV = [
  { page: "painel", label: "Painel", icon: Gauge },
  { page: "explorar", label: "Explorar", icon: Search },
  { page: "tendencias", label: "Tendências", icon: TrendingUp },
  { page: "generos", label: "Gêneros", icon: Folder },
  { page: "mercado", label: "Mercado", icon: Store },
  { page: "sofisticacao", label: "Sofisticação", icon: Layers },
  { page: "criar", label: "Criar", icon: Lightbulb },
  { page: "comparar", label: "Comparar", icon: Scale },
  { page: "lista", label: "Minha lista", icon: Bookmark },
  { page: "dados", label: "Dados", icon: Database },
];

/** Um erro em uma tela não derruba a navegação. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? <Empty title="Esta tela falhou">{this.state.error.message}. Volte ao Painel ou recarregue a página.</Empty> : this.props.children;
  }
}

/** Quando sai uma análise nova, os documentos abertos são trocados sem recarregar a página. */
function useLiveRefresh(analysisAt: number | null | undefined) {
  const client = useQueryClient();
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!analysisAt) return;
    if (seen.current != null && seen.current !== analysisAt) for (const key of ANALYSIS_KEYS) void client.invalidateQueries({ queryKey: [key] });
    seen.current = analysisAt;
  }, [analysisAt, client]);
}

function Freshness({ meta }: { meta: Meta }) {
  const stale = meta.lastSnapshotAt == null || Date.now() / 1000 - meta.lastSnapshotAt > meta.staleAfterMinutes * 60;
  return (
    <a className={`fresh ${stale ? "stale" : ""}`} href={href("dados")} title={`Última leitura: ${dateTime(meta.lastSnapshotAt)}`}>
      <i aria-hidden />{meta.lastSnapshotAt == null ? "Sem leituras" : `${stale ? "Desatualizado: lido" : "Lido"} ${ago(meta.lastSnapshotAt)}`}
    </a>
  );
}

const RESULT = { ok: "Coleta concluída", partial: "Coleta concluída com falhas", failed: "Coleta falhou", running: "Coletando agora" };

/** Última linha do registro de coletas, como a janela Output do Studio. */
function Output({ meta }: { meta: Meta }) {
  const run = meta.runs.find((r) => r.status !== "running") ?? meta.runs[0];
  return (
    <footer className="output">
      <a href={href("dados")} title="Abrir o registro de coletas">
        <b>Saída</b>
        {run
          ? <span className={`out-${run.status}`}>{clock(run.finishedAt ?? run.startedAt)} {RESULT[run.status]}: {int(run.items)} leituras, {int(run.requests)} pedidos, {run.errors ? `${int(run.errors)} ${run.errors === 1 ? "erro" : "erros"}` : "sem erros"}</span>
          : <span>Nenhuma coleta registrada</span>}
      </a>
      <span>{int(meta.games)} jogos</span>
      <Freshness meta={meta} />
    </footer>
  );
}

function Badge({ page }: { page: string }) {
  const watch = watchlist.use().length;
  const compare = compareList.use().length;
  const n = page === "lista" ? watch : page === "comparar" ? compare : 0;
  return n ? <em>{n}</em> : null;
}

export function App() {
  const { route, background } = useRoute();
  const [searching, setSearching] = useState(false);
  const { data: meta } = useMeta();
  const catalog = useCatalog();
  useLiveRefresh(meta?.analysisAt);
  useKey("/", (e) => {
    e.preventDefault();
    setSearching(true);
  });

  const active = background.page === "genero" ? "generos" : background.page;
  useEffect(() => {
    document.title = `${NAV.find((n) => n.page === active)?.label ?? "Painel"} | RBLX Intelligence`;
    // No celular o menu rola para o lado: a tela aberta precisa aparecer nele.
    document.querySelector("nav a[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active]);

  const page = () => {
    switch (background.page) {
      case "explorar": return <Explorar />;
      case "tendencias": return <Tendencias />;
      case "generos": return <Generos />;
      case "genero": return <Genero key={background.arg} tag={background.arg ?? ""} />;
      case "mercado": return <Mercado />;
      case "sofisticacao": return <Sofisticacao key={background.arg} tag={background.arg} />;
      case "criar": return <Criar arg={background.arg} />;
      case "comparar": return <Comparar />;
      case "lista": return <Lista />;
      case "dados": return <Dados />;
      default: return <Painel />;
    }
  };

  return (
    <div className="shell">
      <div className="menubar">
        <a className="brand" href={href("painel")}>
          <svg viewBox="0 0 32 32" width="20" height="20" aria-hidden><g transform="rotate(12 16 16)"><rect x="4" y="4" width="24" height="24" rx="2.5" fill="#e6e7eb" /><path d="M9 21v-4h3.6v4zm5.2 0v-8h3.6v8zm5.2 0V9H23v12z" fill="#16171c" /></g></svg>
          <span>RBLX Intelligence</span>
        </a>
        <nav aria-label="Principal">
          <ul>
            {NAV.map(({ page: p, label, icon: Icon }) => (
              <li key={p}><a href={href(p)} aria-current={active === p ? "page" : undefined}><Icon size={18} aria-hidden /><span>{label}</span><Badge page={p} /></a></li>
            ))}
          </ul>
        </nav>
        <button className="search-open" onClick={() => setSearching(true)}><Search size={14} aria-hidden /><span>Buscar jogo, criador ou gênero</span><kbd>/</kbd></button>
        {meta && <Freshness meta={meta} />}
      </div>
      <ExplorerDock />
      <div className="viewport">
        {meta?.synthetic && <p className="warning" role="alert"><Radar size={18} aria-hidden /> Modo de teste: todos os jogos e números desta tela são fictícios.</p>}
        <main>
          <Boundary key={`${background.page}-${background.arg}`}>
            {catalog.isPending || catalog.error ? <Loading error={catalog.error} /> : catalog.data.rows.length === 0
              ? <Empty title="Nenhum jogo na base ainda">A primeira coleta leva alguns minutos. Esta tela se atualiza sozinha quando ela terminar.</Empty>
              : <Suspense fallback={<Loading />}>{page()}</Suspense>}
          </Boundary>
        </main>
      </div>
      {meta && <Output meta={meta} />}
      {route.page === "jogo" && route.arg && <Suspense fallback={null}><Boundary key={route.arg}><GameModal id={Number(route.arg)} /></Boundary></Suspense>}
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
