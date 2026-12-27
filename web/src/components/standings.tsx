import type { Checkup, Standing } from "../../../shared/ideas.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import { dec, int, short, signed } from "../lib/format.ts";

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

/** Onde o jogo está entre os do mesmo gênero: 0 é o último, 100 o primeiro, a linha marca o mediano. */
export function Standings({ data }: { data: Checkup }) {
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
