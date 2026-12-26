import { useQueryClient } from "@tanstack/react-query";
import { Database, Gauge, Layers, ListChecks, Radar, Scale, Search, Store, TrendingUp } from "lucide-react";
import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SearchPalette } from "./components/search.tsx";
import { Empty, Loading } from "./components/ui.tsx";
import { ANALYSIS_KEYS, useCatalog, useMeta } from "./lib/data.ts";
import { ago, dateTime } from "./lib/format.ts";
import { compareList, href, useKey, useRoute, watchlist } from "./lib/state.ts";

const Painel = lazy(() => import("./pages/painel.tsx"));
const Explorar = lazy(() => import("./pages/explorar.tsx"));
const Tendencias = lazy(() => import("./pages/tendencias.tsx"));
const Generos = lazy(() => import("./pages/generos.tsx"));
const Genero = lazy(() => import("./pages/genero.tsx"));
const Mercado = lazy(() => import("./pages/mercado.tsx"));
const Comparar = lazy(() => import("./pages/comparar.tsx"));
const Lista = lazy(() => import("./pages/lista.tsx"));
const Dados = lazy(() => import("./pages/dados.tsx"));
const GameModal = lazy(() => import("./components/game-modal.tsx"));

const NAV = [
  { page: "painel", label: "Painel", icon: Gauge },
  { page: "explorar", label: "Explorar jogos", icon: Search },
  { page: "tendencias", label: "Tendências", icon: TrendingUp },
  { page: "generos", label: "Gêneros", icon: Layers },
  { page: "mercado", label: "Mercado", icon: Store },
  { page: "comparar", label: "Comparar", icon: Scale },
  { page: "lista", label: "Minha lista", icon: ListChecks },
  { page: "dados", label: "Dados e método", icon: Database },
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

function Freshness() {
  const { data: meta } = useMeta();
  const client = useQueryClient();
  const seen = useRef<number | null>(null);
  // Quando sai uma análise nova, os documentos abertos são trocados sem recarregar a página.
  useEffect(() => {
    if (!meta?.analysisAt) return;
    if (seen.current != null && seen.current !== meta.analysisAt) for (const key of ANALYSIS_KEYS) void client.invalidateQueries({ queryKey: [key] });
    seen.current = meta.analysisAt;
  }, [meta?.analysisAt, client]);
  if (!meta) return null;
  const stale = meta.lastSnapshotAt == null || Date.now() / 1000 - meta.lastSnapshotAt > meta.staleAfterMinutes * 60;
  return (
    <a className={`fresh ${stale ? "stale" : ""}`} href={href("dados")} title={`Última leitura: ${dateTime(meta.lastSnapshotAt)}`}>
      <i aria-hidden />{meta.lastSnapshotAt == null ? "Sem leituras" : `${stale ? "Desatualizado: lido" : "Lido"} ${ago(meta.lastSnapshotAt)}`}
    </a>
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
  useKey("/", (e) => {
    e.preventDefault();
    setSearching(true);
  });

  const active = background.page === "genero" ? "generos" : background.page;
  useEffect(() => {
    document.title = `${NAV.find((n) => n.page === active)?.label ?? "Painel"} | RBLX Intelligence`;
  }, [active]);

  const page = () => {
    switch (background.page) {
      case "explorar": return <Explorar />;
      case "tendencias": return <Tendencias />;
      case "generos": return <Generos />;
      case "genero": return <Genero key={background.arg} tag={background.arg ?? ""} />;
      case "mercado": return <Mercado />;
      case "comparar": return <Comparar />;
      case "lista": return <Lista />;
      case "dados": return <Dados />;
      default: return <Painel />;
    }
  };

  return (
    <div className="shell">
      <nav aria-label="Principal">
        <a className="brand" href={href("painel")}>
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden><g transform="rotate(12 16 16)"><rect x="4" y="4" width="24" height="24" rx="4" fill="#338ced" /><path d="M9 21v-4h3.6v4zm5.2 0v-8h3.6v8zm5.2 0V9H23v12z" fill="#fff" /></g></svg>
          <span>RBLX<br />Intelligence</span>
        </a>
        <ul>
          {NAV.map(({ page: p, label, icon: Icon }) => (
            <li key={p}><a href={href(p)} aria-current={active === p ? "page" : undefined}><Icon size={18} aria-hidden /><span>{label}</span><Badge page={p} /></a></li>
          ))}
        </ul>
      </nav>
      <div className="main">
        <div className="top">
          <button className="search-open" onClick={() => setSearching(true)}><Search size={17} aria-hidden /><span>Buscar jogo, criador ou gênero</span><kbd>/</kbd></button>
          <Freshness />
        </div>
        {meta?.synthetic && <p className="warning" role="alert"><Radar size={18} aria-hidden /> Modo de teste: todos os jogos e números desta tela são fictícios.</p>}
        <main>
          <Boundary key={`${background.page}-${background.arg}`}>
            {catalog.isPending || catalog.error ? <Loading error={catalog.error} /> : catalog.data.rows.length === 0
              ? <Empty title="Nenhum jogo na base ainda">A primeira coleta leva alguns minutos. Esta tela se atualiza sozinha quando ela terminar.</Empty>
              : <Suspense fallback={<Loading />}>{page()}</Suspense>}
          </Boundary>
        </main>
      </div>
      {route.page === "jogo" && route.arg && <Suspense fallback={null}><Boundary key={route.arg}><GameModal id={Number(route.arg)} /></Boundary></Suspense>}
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
