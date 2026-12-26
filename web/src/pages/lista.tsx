import { X } from "lucide-react";
import { useState } from "react";
import { Delta, Empty, GameLink, Loading, Panel, Score, Spark, StageTag } from "../components/ui.tsx";
import { isStatic, post, useCatalog } from "../lib/data.ts";
import { ago, dec, int, short } from "../lib/format.ts";
import { toggle, watchlist } from "../lib/state.ts";
import { Picker } from "./comparar.tsx";
import { useQueryClient } from "@tanstack/react-query";

export default function Lista() {
  const { data } = useCatalog();
  const ids = watchlist.use();
  if (!data) return <Loading />;
  const games = ids.flatMap((id) => data.byId.get(id) ?? []);
  return (
    <>
      <div className="headline slim"><h1>Minha lista</h1><p>Concorrentes e referências que você quer acompanhar. A lista fica salva neste navegador.</p></div>
      <div className="picks"><Picker rows={data.rows} chosen={ids} placeholder="Acompanhar um jogo da base" onPick={(id) => toggle(watchlist, id)} />{!isStatic && <TrackByLink />}</div>
      {!games.length ? <Empty title="Sua lista está vazia">Busque acima ou use o botão Acompanhar na janela de qualquer jogo.</Empty> : (
        <Panel title={`${int(games.length)} ${games.length === 1 ? "jogo" : "jogos"}`} source="calculated">
          <div className="scroll"><table>
            <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">24 h</th><th className="num">7 dias</th><th className="num">Tração</th><th className="num">Visitas em 24 h</th><th className="num">Aprovação</th><th>Fase</th><th className="num">Atualizado</th><th>Histórico</th><th /></tr></thead>
            <tbody>{games.map((g) => (
              <tr key={g.id}><td><GameLink game={g} /></td><td className="num"><b>{int(g.ccu)}</b></td><td className="num"><Delta value={g.g24} /></td><td className="num"><Delta value={g.g7} /></td><td className="num"><Score value={g.momentum} tone="heat" /></td><td className="num">{short(g.visits24)}</td><td className="num">{g.likePct == null ? "sem dado" : `${dec(g.likePct)}%`}</td><td><StageTag stage={g.stage} /></td><td className="num">{ago(g.updated)}</td><td><Spark values={g.spark} /></td>
                <td><button className="square" aria-label="Tirar da lista" onClick={() => toggle(watchlist, g.id)}><X size={16} /></button></td></tr>
            ))}</tbody>
          </table></div>
        </Panel>
      )}
    </>
  );
}

function TrackByLink() {
  const [link, setLink] = useState("");
  const [state, setState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });
  const client = useQueryClient();
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setState({ busy: true, message: null });
    try {
      const { id } = await post<{ id: number }>("./api/track", { link });
      await client.invalidateQueries({ queryKey: ["catalog"] });
      watchlist.set((ids) => (ids.includes(id) ? ids : [...ids, id]));
      setLink("");
      setState({ busy: false, message: "Jogo adicionado à base e à sua lista." });
    } catch (error) {
      setState({ busy: false, message: (error as Error).message });
    }
  };
  return (
    <form className="track" onSubmit={submit}>
      <input id="track-link" type="text" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Ou cole o link de um jogo do Roblox" aria-label="Link do jogo" />
      <button className="primary" disabled={!link || state.busy}>{state.busy ? "Lendo…" : "Adicionar"}</button>
      {state.message && <p role="status">{state.message}</p>}
    </form>
  );
}
