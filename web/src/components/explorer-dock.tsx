import { Bookmark, Box, ChevronRight, Folder, FolderOpen, Globe, Palette, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { normalizeText } from "../../../shared/query.ts";
import { familyOf, THEMES } from "../../../shared/taxonomy.ts";
import type { GenreStats } from "../../../shared/types.ts";
import { useCatalog, useGenres } from "../lib/data.ts";
import { short } from "../lib/format.ts";
import { explore, filters, href, treeOpen, useRoute, watchlist } from "../lib/state.ts";
import { gameTitle, Icon } from "./ui.tsx";

interface RowProps {
  depth: number;
  icon: ReactNode;
  label: string;
  value?: string;
  to: string;
  selected?: boolean;
  /** Sem valor, a linha não tem filhos. */
  open?: boolean;
  onToggle?: () => void;
  /** Prepara a tela antes de seguir o endereço. */
  onOpen?: () => void;
}

function Row({ depth, icon, label, value, to, selected, open, onToggle, onOpen }: RowProps) {
  return (
    <li className={`node ${selected ? "on" : ""}`} style={{ paddingLeft: 4 + depth * 15 }}>
      {onToggle
        ? <button className="node-twist" aria-expanded={open} aria-label={`${open ? "Fechar" : "Abrir"} ${label}`} onClick={onToggle}><ChevronRight size={13} aria-hidden /></button>
        : <span className="node-twist" />}
      <a href={to} aria-current={selected ? "true" : undefined} onClick={onOpen}>{icon}<span>{label}</span>{value && <em>{value}</em>}</a>
    </li>
  );
}

/** Árvore do mercado no formato do Explorer do Studio: famílias, subgêneros e os jogos da sua lista. */
export function ExplorerDock() {
  const { data: genres } = useGenres();
  const { data: catalog } = useCatalog();
  const { background } = useRoute();
  const watched = watchlist.use();
  const [filter, setFilter] = useState("");
  const open = new Set(treeOpen.use());
  const tag = background.page === "genero" ? background.arg : null;

  // Abrir um gênero por outro caminho também o revela na árvore.
  useEffect(() => {
    if (tag) treeOpen.set((current) => [...new Set([...current, "mercado", familyOf(tag)])]);
  }, [tag]);

  const tree = useMemo(() => {
    const byCcu = (a: GenreStats, b: GenreStats) => b.ccu - a.ccu;
    const list = (genres ?? []).filter((g) => g.games > 0);
    return list.filter((g) => g.parent === null).sort(byCcu).map((family) => ({ family, children: list.filter((g) => g.parent === family.tag).sort(byCcu) }));
  }, [genres]);

  const themes = useMemo(() => {
    const total = new Map<string, number>();
    for (const r of catalog?.rows ?? []) for (const t of r.themes) total.set(t, (total.get(t) ?? 0) + (r.ccu ?? 0));
    return THEMES.map((t) => ({ tag: t.id, label: t.label, ccu: total.get(t.id) ?? 0 })).filter((t) => t.ccu > 0).sort((a, b) => b.ccu - a.ccu);
  }, [catalog]);
  const picked = filters.use();
  const theme = background.page === "explorar" && !picked.genre ? picked.theme : undefined;

  const needle = normalizeText(filter);
  const shownThemes = themes.filter((t) => normalizeText(t.label).includes(needle));
  const hit = (g: GenreStats) => normalizeText(g.label).includes(needle);
  const shown = needle ? tree.flatMap((t) => {
    const children = hit(t.family) ? t.children : t.children.filter(hit);
    return children.length || hit(t.family) ? [{ family: t.family, children }] : [];
  }) : tree;
  const flip = (id: string) => treeOpen.set((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const isOpen = (id: string) => needle !== "" || open.has(id);
  const games = watched.flatMap((id) => catalog?.byId.get(id) ?? []);

  return (
    <aside className="dock" aria-label="Explorer">
      <header><h2>Explorer</h2></header>
      <label className="dock-filter"><Search size={13} aria-hidden /><input type="text" value={filter} placeholder="Filtrar gêneros e temas" aria-label="Filtrar gêneros e temas" onChange={(e) => setFilter(e.target.value)} /></label>
      <ul className="nodes">
        <Row depth={0} icon={<Globe size={15} className="i-root" aria-hidden />} label="Mercado" value={short(tree.reduce((s, t) => s + t.family.ccu, 0))} to={href("generos")} selected={background.page === "generos"} open={isOpen("mercado")} onToggle={() => flip("mercado")} />
        {isOpen("mercado") && shown.flatMap(({ family, children }) => {
          const expanded = isOpen(family.tag);
          return [
            <Row key={family.tag} depth={1} icon={expanded ? <FolderOpen size={15} className="i-folder" aria-hidden /> : <Folder size={15} className="i-folder" aria-hidden />} label={family.label} value={short(family.ccu)} to={href("genero", family.tag)} selected={tag === family.tag} open={expanded} onToggle={() => flip(family.tag)} />,
            ...(expanded ? children.map((g) => <Row key={g.tag} depth={2} icon={<Box size={14} className="i-part" aria-hidden />} label={g.label} value={short(g.ccu)} to={href("genero", g.tag)} selected={tag === g.tag} />) : []),
          ];
        })}
        {(!needle || shownThemes.length > 0) && <Row depth={0} icon={<Palette size={15} className="i-root" aria-hidden />} label="Temas" value={String(shownThemes.length)} to={href("tendencias")} open={isOpen("temas")} onToggle={() => flip("temas")} />}
        {isOpen("temas") && shownThemes.map((t) => <Row key={`t-${t.tag}`} depth={1} icon={<Box size={14} className="i-part" aria-hidden />} label={t.label} value={short(t.ccu)} to={href("explorar")} selected={theme === t.tag} onOpen={() => explore({ theme: t.tag })} />)}
        {needle && !shown.length && !shownThemes.length && <li className="node-empty">Nenhum gênero ou tema com esse nome</li>}
        <Row depth={0} icon={<Bookmark size={15} className="i-root" aria-hidden />} label="Minha lista" value={watched.length ? String(watched.length) : undefined} to={href("lista")} selected={background.page === "lista"} open={open.has("lista")} onToggle={games.length ? () => flip("lista") : undefined} />
        {open.has("lista") && games.map((g) => <Row key={g.id} depth={1} icon={<Icon game={g} size={16} />} label={gameTitle(g.name)} value={short(g.ccu)} to={href("jogo", g.id)} />)}
      </ul>
    </aside>
  );
}
