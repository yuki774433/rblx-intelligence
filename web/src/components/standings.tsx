import type { Checkup, Standing } from "../../../shared/ideas.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import { categoryViews } from "../charts/kinds.tsx";
import { dec, int, short, signed } from "../lib/format.ts";
import type { Views } from "./chart-tools.tsx";

const FORMAT: Record<Standing["unit"], (v: number) => string> = {
  jogadores: (v) => short(v),
  "%": (v) => `${dec(v)}%`,
  min: (v) => `${dec(v, 0)} min`,
  x: (v) => `${dec(v)}x`,
  crescimento: signed,
  dias: (v) => (v < 1 ? "menos de 1" : `${int(v)} ${Math.round(v) === 1 ? "dia" : "dias"}`),
  "por mil": (v) => dec(v),
};

const place = (p: number) => (p >= 0.995 ? "No topo" : p <= 0.005 ? "No fim da lista" : p >= 0.5 ? `Melhor que ${int(p * 100)}%` : `Atrás de ${int((1 - p) * 100)}%`);
export const isWeak = (s: Standing) => s.p < 0.35;
export const isStrong = (s: Standing) => s.p >= 0.7;

export function standingViews(data: Checkup): Views {
  const count = (test: (s: Standing) => boolean) => data.standings.filter(test).length;
  return categoryViews({
    id: "lugar-no-genero", label: "Lugar no gênero", format: (v) => int(v), max: 100,
    note: "Posição entre os jogos do gênero em cada medida: 100 é o primeiro, 50 é o jogo mediano.",
    rows: data.standings.map((s) => ({ key: s.key, label: s.label, value: s.p * 100, note: `${FORMAT[s.unit](s.value)}, mediano ${FORMAT[s.unit](s.median)}` })),
    own: { kind: "faixas", draw: () => <Standings data={data} /> },
    pie: {
      note: "Em quantas medidas o jogo está na frente, no meio ou atrás do gênero.", ordered: true, format: (v) => `${int(v)} de ${data.standings.length} medidas`,
      parts: [{ label: "Entre os 30% melhores", value: count(isStrong), color: "#4fc06a" }, { label: "No meio", value: count((s) => !isStrong(s) && !isWeak(s)), color: "#8d909c" }, { label: "Entre os 35% piores", value: count(isWeak), color: "#f0686c" }],
    },
  });
}

/** Onde o jogo está entre os do mesmo gênero: 0 é o último, 100 o primeiro, a linha marca o mediano. */
function Standings({ data }: { data: Checkup }) {
  return (
    <ul className="standings">
      {data.standings.map((s) => (
        <li key={s.key} title={`${place(s.p)}, entre ${int(data.peers)} jogos ativos de ${tagLabel(data.scope)}`}>
          <span className="bar-label">{s.label}<small>Jogo mediano: {FORMAT[s.unit](s.median)}</small></span>
          <span className="stand-track"><i className={isStrong(s) ? "pos" : isWeak(s) ? "neg" : ""} style={{ left: `${s.p * 100}%` }} /></span>
          <b>{FORMAT[s.unit](s.value)}</b>
          <small>{place(s.p)}</small>
        </li>
      ))}
    </ul>
  );
}
