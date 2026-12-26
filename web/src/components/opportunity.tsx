import { CircleAlert, CircleCheck } from "lucide-react";
import type { Opportunity } from "../../../shared/types.ts";
import { useCatalog } from "../lib/data.ts";
import { explore, href } from "../lib/state.ts";
import { gameTitle, Icon, Score } from "./ui.tsx";

const CONFIDENCE = { alta: "Confiança alta", media: "Confiança média", baixa: "Confiança baixa" };

export function OpportunityCard({ item }: { item: Opportunity }) {
  const { data } = useCatalog();
  const examples = item.examples.flatMap((id) => data?.byId.get(id) ?? []);
  return (
    <article className="opp">
      <header>
        <h3>{item.theme ? <button className="link strong" onClick={() => explore({ genre: item.tag, theme: item.theme! })}>{item.title}</button> : <a href={href("genero", item.tag)}>{item.title}</a>}</h3>
        <Score value={item.score} />
      </header>
      <ul>
        {item.why.map((w) => <li key={w}><CircleCheck size={15} className="good" aria-label="A favor" />{w}</li>)}
        {item.risks.map((r) => <li key={r}><CircleAlert size={15} className="risk" aria-label="Risco" />{r}</li>)}
      </ul>
      <footer>
        <span className="stack">{examples.map((g) => <a key={g.id} href={href("jogo", g.id)} title={gameTitle(g.name)}><Icon game={g} size={32} /></a>)}</span>
        <small>{CONFIDENCE[item.confidence]}</small>
      </footer>
    </article>
  );
}
