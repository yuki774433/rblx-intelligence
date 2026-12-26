import { Layers, Search, User } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { normalizeText, queryGames } from "../../../shared/query.ts";
import { GENRES } from "../../../shared/taxonomy.ts";
import { useCatalog } from "../lib/data.ts";
import { short } from "../lib/format.ts";
import { explore, go } from "../lib/state.ts";
import { Dialog } from "./dialog.tsx";
import { gameTitle, Icon } from "./ui.tsx";

export function SearchPalette({ onClose }: { onClose: () => void }) {
  const { data } = useCatalog();
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const query = useDeferredValue(text);

  const items = useMemo(() => {
    const rows = data?.rows ?? [];
    const needle = normalizeText(query);
    const games = queryGames(rows, needle ? { q: query, size: 8 } : { sort: "momentum", size: 8 }).rows.map((g) => ({
      key: `g${g.id}`, icon: <Icon game={g} size={34} />, title: gameTitle(g.name), note: `${short(g.ccu)} jogando, ${g.creator}`, run: () => go("jogo", g.id),
    }));
    if (!needle) return games;
    const genres = GENRES.filter((g) => normalizeText(g.label).includes(needle)).slice(0, 3).map((g) => ({
      key: `t${g.id}`, icon: <Layers size={18} />, title: g.label, note: "Gênero", run: () => go("genero", g.id),
    }));
    const creators = [...new Map(rows.filter((r) => normalizeText(r.creator).includes(needle)).map((r) => [r.creatorId, r])).values()].slice(0, 3).map((r) => ({
      key: `c${r.creatorId}`, icon: <User size={18} />, title: r.creator, note: "Criador", run: () => explore({ creator: r.creatorId }),
    }));
    return [...genres, ...games, ...creators];
  }, [data, query]);

  const run = (index: number) => {
    const item = items[index];
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <Dialog label="Buscar" className="palette" onClose={onClose}>
      <label className="palette-input">
        <Search size={19} aria-hidden />
        <input
          autoFocus id="busca-global" type="text" placeholder="Nome do jogo, criador ou gênero" value={text} role="combobox" aria-expanded aria-controls="busca-lista" aria-activedescendant={items[cursor]?.key}
          onChange={(e) => { setText(e.target.value); setCursor(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => (c + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(items.length, 1));
            } else if (e.key === "Enter") run(cursor);
          }}
        />
      </label>
      {!query && <p className="palette-hint">Com mais tração agora</p>}
      <ul id="busca-lista" role="listbox">
        {items.map((item, i) => (
          <li key={item.key} id={item.key} role="option" aria-selected={i === cursor} onPointerEnter={() => setCursor(i)} onClick={() => run(i)}>
            <span className="palette-icon">{item.icon}</span><span className="palette-title">{item.title}</span><small>{item.note}</small>
          </li>
        ))}
        {!items.length && <li className="nothing">Nenhum jogo da base bate com “{query}”.</li>}
      </ul>
    </Dialog>
  );
}
