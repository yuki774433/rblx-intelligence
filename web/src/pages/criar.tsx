import { CircleAlert, CircleCheck, ClipboardCheck, ClipboardCopy, FlaskConical, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { checkup, mechanicLifts, nameClashes, readIdea, studyIdea, themePairings, winnersOf } from "../../../shared/ideas.ts";
import type { IdeaStudy, Reading, Scope } from "../../../shared/ideas.ts";
import { inGenre } from "../../../shared/query.ts";
import { median } from "../../../shared/stats.ts";
import { childrenOf, GENRES, MECHANICS, tagLabel, THEMES } from "../../../shared/taxonomy.ts";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { GameRow, GenreStats } from "../../../shared/types.ts";
import { isWeak, standingViews } from "../components/standings.tsx";
import { Delta, Empty, GameLink, gameTitle, GenreLink, Loading, Panel, Score, Source, StageTag, Tabs } from "../components/ui.tsx";
import { useCatalog, useDetail, useGenres, useSophistication } from "../lib/data.ts";
import { age, date, dec, int, NONE, pct, short, signed } from "../lib/format.ts";
import { EMPTY_IDEA, explore, go, href, ideaDraft } from "../lib/state.ts";
import type { IdeaDraft } from "../lib/state.ts";
import { SOPH_STAGES } from "../../../shared/sophistication.ts";
import { Picker } from "./comparar.tsx";
import { StageMark } from "./sofisticacao.tsx";

type Tool = "testar" | "conceito" | "diagnostico";
const INTRO: Record<Tool, string> = {
  testar: "Descreva um jogo e veja o que já existe parecido, quem domina e quantas estreias deram certo.",
  conceito: "Escolha gênero, tema e mecânicas olhando o que segura público hoje, e saia com uma ficha pronta.",
  diagnostico: "Compare um jogo com os do mesmo gênero e veja onde ele fica para trás.",
};

export default function Criar({ arg }: { arg: string | null }) {
  const { data } = useCatalog();
  const { data: genres, error } = useGenres();
  if (!data || !genres) return <Loading error={error} />;
  const tool: Tool = arg?.startsWith("diagnostico") ? "diagnostico" : arg === "conceito" ? "conceito" : "testar";
  return (
    <>
      <div className="headline slim">
        <h1>Criar um jogo <Tabs label="Ferramenta" value={tool} onChange={(t) => go("criar", t === "testar" ? null : t)} options={[["testar", "Testar ideia"], ["conceito", "Montar conceito"], ["diagnostico", "Diagnosticar jogo"]]} /></h1>
        <p>{INTRO[tool]}</p>
      </div>
      {tool === "testar" && <TestIdea rows={data.rows} byId={data.byId} />}
      {tool === "conceito" && <Concept rows={data.rows} byId={data.byId} genres={genres} at={data.at} />}
      {tool === "diagnostico" && <Diagnose rows={data.rows} id={Number(arg?.split("-")[1]) || null} at={data.at} />}
    </>
  );
}

const change = (patch: Partial<IdeaDraft>) => ideaDraft.set((d) => ({ ...d, ...patch }));
const hasIdea = (d: IdeaDraft) => d.genre != null || d.theme != null || d.mechanics.length > 0;

/** "Escape Room com tema School, com Cooperação e Rodadas curtas". */
function pitch(d: IdeaDraft): string {
  const mechanics = d.mechanics.map(tagLabel);
  const list = mechanics.length > 1 ? `${mechanics.slice(0, -1).join(", ")} e ${mechanics.at(-1)}` : mechanics[0];
  return [d.genre ? tagLabel(d.genre) : "Jogo sem gênero definido", d.theme && `tema ${tagLabel(d.theme)}`, list && `com ${list}`].filter(Boolean).join(", ");
}

function GenreSelect({ value, onChange }: { value: string | null; onChange: (tag: string | null) => void }) {
  return (
    <select id="i-genre" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Não reconhecido</option>
      {GENRES.filter((g) => !g.parent).map((f) => (
        <optgroup key={f.id} label={f.label}><option value={f.id}>{f.label} (geral)</option>{childrenOf(f.id).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>
      ))}
    </select>
  );
}

const SAMPLES = ["Jogo de terror em equipe dentro de uma escola, com anomalias", "Tycoon de restaurante com clientes estranhos e melhorias", "Roube ovos dos outros jogadores e leve para a sua base"];

function TestIdea({ rows, byId }: { rows: GameRow[]; byId: ReadonlyMap<number, GameRow> }) {
  const draft = ideaDraft.use();
  const settled = useDeferredValue(draft);
  const study = useMemo(() => (hasIdea(settled) ? studyIdea(rows, settled) : null), [rows, settled]);
  const clashes = useMemo(() => nameClashes(rows, settled.name), [rows, settled.name]);
  const write = (text: string) => change(draft.manual ? { text } : { text, ...readIdea(text) });
  const fix = (patch: Partial<IdeaDraft>) => change({ ...patch, manual: true });
  const similar = (study?.similar ?? []).flatMap((s) => { const game = byId.get(s.id); return game ? [{ game, shared: s.shared }] : []; });

  return (
    <>
      <div className="grid">
        <Panel title="Sua ideia" className="span-5" actions={draft.text || hasIdea(draft) ? <button className="ghost" onClick={() => ideaDraft.set(EMPTY_IDEA)}>Limpar</button> : undefined}>
          <div className="form">
            <label>Descreva em uma ou duas frases, em português ou inglês
              <textarea id="i-text" rows={4} value={draft.text} placeholder={SAMPLES[0]} onChange={(e) => write(e.target.value)} />
            </label>
            {!draft.text && <div className="samples"><span>Experimente:</span>{SAMPLES.map((s) => <button key={s} className="link" onClick={() => change({ text: s, manual: false, ...readIdea(s) })}>{s}</button>)}</div>}
            <div className="pair">
              <label>Gênero<GenreSelect value={draft.genre} onChange={(genre) => fix({ genre })} /></label>
              <label>Tema<select id="i-theme" value={draft.theme ?? ""} onChange={(e) => fix({ theme: e.target.value || null })}><option value="">Sem tema</option>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            </div>
            <label>Mecânicas
              <select id="i-mech" value="" onChange={(e) => e.target.value && fix({ mechanics: [...draft.mechanics, e.target.value] })}><option value="">Adicionar mecânica</option>{MECHANICS.filter((m) => !draft.mechanics.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
            </label>
            {draft.mechanics.length > 0 && <div className="chips">{draft.mechanics.map((m) => <button key={m} className="chip" title="Tirar" onClick={() => fix({ mechanics: draft.mechanics.filter((x) => x !== m) })}>{tagLabel(m)} <X size={12} aria-hidden /></button>)}</div>}
            <label>Nome pensado, se já tiver<input id="i-name" type="text" value={draft.name} onChange={(e) => change({ name: e.target.value })} /></label>
            <p className="quiet">
              {draft.manual
                ? <>Você ajustou as etiquetas à mão. <button className="link" onClick={() => change({ manual: false, ...readIdea(draft.text) })}>Ler do texto de novo</button></>
                : "Gênero, tema e mecânicas são lidos do texto por palavras. Confira e corrija antes de confiar na leitura."}
            </p>
          </div>
        </Panel>
        <Panel title="Leitura da ideia" source="hypothesis" className="span-7">
          {study ? <Verdict study={study} draft={settled} /> : <Empty title="Descreva a ideia ao lado">A leitura aparece assim que um gênero, tema ou mecânica for reconhecido.</Empty>}
        </Panel>
      </div>
      {study && <Numbers study={study} draft={settled} />}
      {draft.name.trim().length >= 3 && (
        <Panel title={`Nomes parecidos com “${draft.name.trim()}”`} source="verified" sub="Procura só entre os jogos da base. Nome repetido atrapalha a busca e pode ser denunciado como cópia.">
          {clashes.length ? <ul className="list">{clashes.map((g) => <li key={g.id}><GameLink game={g} meta={g.creator} /><b>{int(g.ccu)}</b><span className="quiet">{age(g.ageDays)}</span></li>)}</ul> : <p className="quiet">Nenhum jogo da base usa esse nome.</p>}
        </Panel>
      )}
      {similar.length > 0 && (
        <Panel title="O que já existe mais perto disso" source="calculated" sub="Mesmo gênero ou família, com mais etiquetas em comum primeiro. Jogue estes antes de começar."
          actions={draft.genre && <button className="ghost" onClick={() => explore({ genre: draft.genre!, theme: draft.theme ?? undefined })}>Ver no explorador</button>}>
          <div className="scroll"><table>
            <thead><tr><th>Jogo</th><th className="num">Jogando</th><th className="num">Tendência</th><th className="num">Aprovação</th><th className="num">Idade</th><th>Fase</th><th>Em comum</th></tr></thead>
            <tbody>{similar.map(({ game: g, shared }) => <tr key={g.id}><td><GameLink game={g} /></td><td className="num"><b>{int(g.ccu)}</b></td><td className="num"><Delta value={g.g7 ?? g.g24} /></td><td className="num">{g.likePct == null ? NONE : `${dec(g.likePct)}%`}</td><td className="num">{age(g.ageDays)}</td><td><StageTag stage={g.stage} /></td><td className="shared">{shared.length ? shared.map(tagLabel).join(", ") : "Só o gênero"}</td></tr>)}</tbody>
          </table></div>
        </Panel>
      )}
    </>
  );
}

const READING: Record<Reading, { label: string; tone: string; text: string }> = {
  aberto: { label: "Espaço aberto", tone: "v-oportunidade", text: "Estreias passam do corte mais vezes que na base inteira, e os líderes deixam público para os outros." },
  disputado: { label: "Disputado", tone: "v-disputado", text: "Dá para entrar, mas nada nos números facilita. Vai depender da execução." },
  dificil: { label: "Difícil de entrar", tone: "v-saturado", text: "Poucas estreias passam do corte ou os líderes seguram quase todo o público." },
  "sem-exemplos": { label: "Sem exemplos suficientes", tone: "", text: "Há menos de 8 jogos ativos parecidos na base. Não dá para medir." },
};

const confidence = (entrants: number) => (entrants >= 40 ? "alta" : entrants >= 15 ? "média" : "baixa");

function Verdict({ study, draft }: { study: IdeaStudy; draft: IdeaDraft }) {
  const reading = READING[study.reading];
  const scope = study.basis === "mistura" ? study.mix : study.basis === "genero" ? study.genre : null;
  const market = useSophistication()?.genres.find((g) => g.tag === draft.genre);
  return (
    <div className="reading">
      <p className="reading-pitch">{pitch(draft)}</p>
      <p><span className={`verdict big ${reading.tone}`}>{reading.label}</span></p>
      <p>{reading.text}</p>
      <Points pros={study.pros} cons={study.cons} />
      {market && <p>Sofisticação do gênero: <StageMark stage={market.stage} link={market.tag} /> {SOPH_STAGES[market.stage - 1]!.play}</p>}
      <p className="quiet">
        {scope && <>Confiança {confidence(scope.entrants)}: {int(scope.entrants)} estreias de 14 a 180 dias medidas {study.basis === "mistura" ? "com esse gênero e tema" : "nesse gênero"}. </>}
        A leitura compara com jogos que já existem. Ela não sabe se o seu vai ser bom e não prevê resultado.
      </p>
      {draft.genre && <div className="row"><a className="primary" href={href("criar", "conceito")}>Montar o conceito</a><a className="ghost" href={href("genero", draft.genre)}>Estudo de {tagLabel(draft.genre)}</a></div>}
    </div>
  );
}

function Points({ pros, cons }: { pros: string[]; cons: string[] }) {
  if (!pros.length && !cons.length) return null;
  return (
    <ul className="points">
      {pros.map((t) => <li key={t}><CircleCheck size={15} className="good" aria-label="A favor" />{t}</li>)}
      {cons.map((t) => <li key={t}><CircleAlert size={15} className="risk" aria-label="Risco" />{t}</li>)}
    </ul>
  );
}

/** Diferença entre duas porcentagens, em pontos. */
const points = (diff: number) => {
  const n = Math.round(diff * 100);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)} ${Math.abs(n) === 1 ? "ponto" : "pontos"}`;
};
const rate = (s: Scope) => (s.entrantRate == null ? `poucas (${s.entrants})` : `${pct(s.entrantRate)} (${int(s.entrantsOk)} de ${int(s.entrants)})`);

function Numbers({ study, draft }: { study: IdeaStudy; draft: IdeaDraft }) {
  const columns: [string, Scope][] = [["Base inteira", study.market]];
  if (study.genre) columns.push([tagLabel(draft.genre!), study.genre]);
  if (study.mix) columns.push([`${tagLabel(draft.genre!)} com tema ${tagLabel(draft.theme!)}`, study.mix]);
  const lines: [string, string, (s: Scope) => ReactNode][] = [
    ["Jogos ativos", "Com 5 ou mais jogadores", (s) => int(s.games)],
    ["Público do jogo mediano", "Metade dos jogos ativos tem mais que isto", (s) => int(s.median)],
    ["Parte dos 3 maiores", "Quanto do público fica com os líderes", (s) => pct(s.top3Share)],
    ["Estreias que vingam", `De 14 a 180 dias de vida, com ${TRACTION_CCU} jogadores ou mais`, rate],
    ["Nascidos em 30 dias", "Concorrência que acabou de chegar", (s) => int(s.born30)],
    ["Variação em 7 dias", "Do jogo mediano, para um gigante não puxar a conta", (s) => (s.g7 == null ? NONE : signed(s.g7))],
  ];
  return (
    <Panel title="Os números por trás" source="calculated">
      <div className="scroll"><table className="side">
        <thead><tr><th>Medida</th>{columns.map(([label]) => <th key={label} className="num">{label}</th>)}</tr></thead>
        <tbody>{lines.map(([label, help, cell]) => <tr key={label}><th scope="row">{label}<small>{help}</small></th>{columns.map(([key, scope]) => <td key={key} className="num">{cell(scope)}</td>)}</tr>)}</tbody>
      </table></div>
    </Panel>
  );
}

function Concept({ rows, byId, genres, at }: { rows: GameRow[]; byId: ReadonlyMap<number, GameRow>; genres: GenreStats[]; at: number }) {
  const draft = ideaDraft.use();
  const [allGenres, setAllGenres] = useState(false);
  const [allThemes, setAllThemes] = useState(false);
  const [allMechanics, setAllMechanics] = useState(false);
  const ranked = useMemo(() => genres.filter((g) => g.opportunity != null).sort((a, b) => b.opportunity! - a.opportunity!), [genres]);
  const { genre } = draft;
  const pairs = useMemo(() => (genre ? themePairings(rows, genre) : []), [rows, genre]);
  const lifts = useMemo(() => (genre ? mechanicLifts(rows, genre) : []), [rows, genre]);
  const pick = (patch: Partial<IdeaDraft>) => change({ ...patch, manual: true });
  /** Os primeiros da lista e, se ficou de fora, o que já está escolhido. */
  const cut = <T extends { tag: string }>(list: T[], all: boolean, size: number, chosen: (tag: string) => boolean) => (all ? list : list.filter((x, i) => i < size || chosen(x.tag)));

  return (
    <>
      <div className="grid">
        <Panel title="1. Gênero" source="calculated" className="span-6" sub="Do maior para o menor em nota de oportunidade: demanda comprovada, estreias que vingam e folga na concorrência.">
          <table className="choices">
            <thead><tr><th>Gênero</th><th className="num">Oportunidade</th><th className="num">Estreias que vingam</th><th className="num">Saturação</th></tr></thead>
            <tbody>{cut(ranked, allGenres, 10, (t) => t === genre).map((g) => (
              <tr key={g.tag} className={g.tag === genre ? "on" : ""}>
                <td><label className="check"><input type="radio" name="c-genre" checked={g.tag === genre} onChange={() => pick({ genre: g.tag })} />{g.label}</label></td>
                <td className="num"><Score value={g.opportunity} /></td><td className="num">{g.entrantCount < 5 ? <span className="none">poucas</span> : pct(g.entrantSuccess)}</td><td className="num">{int(g.saturation)}</td>
              </tr>
            ))}</tbody>
          </table>
          <button className="link" onClick={() => setAllGenres(!allGenres)}>{allGenres ? "Mostrar menos" : `Mostrar os ${ranked.length}`}</button>
        </Panel>
        <Panel title="2. Tema" source="calculated" className="span-6" sub={genre ? `Temas usados em ${tagLabel(genre)}. A ordem puxa amostras pequenas para a média do gênero, então 2 acertos em 2 não contam como 100%.` : undefined}>
          {!genre ? <Empty title="Escolha um gênero primeiro" /> : !pairs.length ? <Empty title="Nenhum tema com 3 ou mais jogos neste gênero" /> : (
            <>
              <table className="choices">
                <thead><tr><th>Tema</th><th className="num">Jogos</th><th className="num">Estreias que vingam</th><th className="num">Jogo mediano</th></tr></thead>
                <tbody>
                  <tr className={draft.theme ? "" : "on"}><td><label className="check"><input type="radio" name="c-theme" checked={!draft.theme} onChange={() => pick({ theme: null })} />Sem tema definido</label></td><td /><td /><td /></tr>
                  {cut(pairs, allThemes, 9, (t) => t === draft.theme).map((p) => (
                    <tr key={p.tag} className={p.tag === draft.theme ? "on" : ""}>
                      <td><label className="check"><input type="radio" name="c-theme" checked={p.tag === draft.theme} onChange={() => pick({ theme: p.tag })} />{p.label}</label></td>
                      <td className="num">{int(p.scope.games)}</td><td className="num">{p.scope.entrants ? `${int(p.scope.entrantsOk)} de ${int(p.scope.entrants)}` : <span className="none">nenhuma</span>}</td><td className="num">{int(p.scope.median)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {pairs.length > 9 && <button className="link" onClick={() => setAllThemes(!allThemes)}>{allThemes ? "Mostrar menos" : `Mostrar os ${pairs.length}`}</button>}
            </>
          )}
        </Panel>
      </div>
      <div className="grid">
        <Panel title="3. Mecânicas" source="calculated" className="span-6"
          sub={genre ? `Quanto cada mecânica aparece nos 25% maiores de ${tagLabel(genre)}, contra os outros da mesma faixa de idade. Linhas apagadas podem ser acaso. É associação: copiar a mecânica não garante o público.` : undefined}>
          {!genre ? <Empty title="Escolha um gênero primeiro" /> : !lifts.length ? <Empty title="Poucos jogos para comparar">São precisos pelo menos 8 jogos no grupo dos maiores.</Empty> : (
            <>
              <table className="choices">
                <thead><tr><th>Mecânica citada</th><th className="num">25% maiores</th><th className="num">Outros</th><th className="num">Diferença</th></tr></thead>
                <tbody>{cut(lifts, allMechanics, 10, (t) => draft.mechanics.includes(t)).map((m) => {
                  const on = draft.mechanics.includes(m.tag);
                  return (
                    <tr key={m.tag} className={`${on ? "on" : ""} ${m.sure ? "" : "weak"}`}>
                      <td><label className="check"><input type="checkbox" checked={on} onChange={() => pick({ mechanics: on ? draft.mechanics.filter((x) => x !== m.tag) : [...draft.mechanics, m.tag] })} />{m.label}</label></td>
                      <td className="num">{pct(m.winners)}</td><td className="num">{pct(m.others)}</td><td className="num">{points(m.diff)}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
              {lifts.length > 10 && <button className="link" onClick={() => setAllMechanics(!allMechanics)}>{allMechanics ? "Mostrar menos" : `Mostrar as ${lifts.length}`}</button>}
            </>
          )}
        </Panel>
        <Sheet rows={rows} byId={byId} draft={draft} at={at} />
      </div>
    </>
  );
}

function Sheet({ rows, byId, draft, at }: { rows: GameRow[]; byId: ReadonlyMap<number, GameRow>; draft: IdeaDraft; at: number }) {
  const [copied, setCopied] = useState<"sim" | "falhou" | null>(null);
  const study = useMemo(() => (draft.genre ? studyIdea(rows, draft) : null), [rows, draft]);
  const habits = useMemo(() => {
    if (!draft.genre) return null;
    const { winners } = winnersOf(rows, draft.genre);
    if (winners.length < 8) return null;
    return {
      games: winners.length, server: median(winners.flatMap((r) => r.maxPlayers ?? [])), likes: median(winners.flatMap((r) => r.likePct ?? [])),
      update: median(winners.map((r) => (at - r.updated) / 86_400)), paid: winners.filter((r) => r.price).length,
    };
  }, [rows, draft.genre, at]);
  if (!study || !draft.genre) return <Panel title="Ficha do conceito" source="hypothesis" className="span-6"><Empty title="A ficha se monta com as suas escolhas">Comece pelo gênero.</Empty></Panel>;

  const references = study.similar.slice(0, 5).flatMap((s) => byId.get(s.id) ?? []);
  const reading = READING[study.reading];
  const facts: [string, string][] = habits ? [
    ["Jogadores por servidor", int(habits.server)], ["Aprovação", habits.likes == null ? NONE : `${dec(habits.likes)}%`],
    ["Última atualização", habits.update == null ? NONE : habits.update < 1 ? "há menos de 1 dia" : `há ${int(habits.update)} ${Math.round(habits.update) === 1 ? "dia" : "dias"}`], ["Cobram para entrar", `${int(habits.paid)} de ${int(habits.games)}`],
  ] : [];
  const copy = async () => {
    const text = [
      `# ${draft.name.trim() || "Conceito sem nome"}`, pitch(draft), draft.text ? `Ideia: ${draft.text}` : null, "",
      `Leitura (hipótese): ${reading.label}. ${reading.text}`, ...study.pros.map((p) => `+ ${p}`), ...study.cons.map((c) => `- ${c}`), "",
      ...(habits ? [`O jogo mediano entre os ${habits.games} maiores do gênero:`, ...facts.map(([k, v]) => `- ${k}: ${v}`), ""] : []),
      "Referências para jogar:", ...references.map((g) => `- ${gameTitle(g.name)}: ${int(g.ccu)} jogando, https://www.roblox.com/games/${g.placeId}`), "",
      `Dados públicos do Roblox lidos pelo RBLX Intelligence em ${date(at)}.`,
    ].filter((line) => line != null).join("\n");
    setCopied(await navigator.clipboard.writeText(text).then(() => "sim" as const, () => "falhou" as const));
    setTimeout(() => setCopied(null), 2500);
  };
  return (
    <Panel title="Ficha do conceito" source="hypothesis" className="span-6"
      actions={<button className="ghost" onClick={() => void copy()}>{copied === "sim" ? <ClipboardCheck size={15} aria-hidden /> : <ClipboardCopy size={15} aria-hidden />} {copied === "sim" ? "Copiada" : copied === "falhou" ? "O navegador não deixou copiar" : "Copiar ficha"}</button>}>
      <div className="reading">
        <label className="form-line">Nome<input id="c-name" type="text" value={draft.name} placeholder="Conceito sem nome" onChange={(e) => change({ name: e.target.value })} /></label>
        <p className="reading-pitch">{pitch(draft)}</p>
        <p><span className={`verdict ${reading.tone}`}>{reading.label}</span></p>
        <Points pros={study.pros} cons={study.cons} />
        {habits && <div><h3>O jogo mediano entre os {int(habits.games)} maiores <Source of="calculated" /></h3><dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>}
        {references.length > 0 && <div><h3>Referências para jogar</h3><ul className="list">{references.map((g) => <li key={g.id}><GameLink game={g} size={28} /><b>{short(g.ccu)}</b><Delta value={g.g7 ?? g.g24} /></li>)}</ul></div>}
      </div>
    </Panel>
  );
}

/** O que os números públicos não mostram e o dono do jogo consegue ver. Sem metas inventadas. */
const CHECKS: Record<string, { title: string; text: string }> = {
  publico: { title: "De onde vêm os jogadores", text: "Em Aquisição, veja se as visitas chegam pela página inicial, pela busca ou por fora. Público abaixo do gênero com aprovação boa costuma ser falta de exposição, não de qualidade." },
  crescimento: { title: "Ícone, miniatura e título", text: "Compare a taxa de clique das impressões antes e depois da última troca de imagem. Queda com o gênero parado aponta para a vitrine ou para o fim de um evento." },
  aprovacao: { title: "Os primeiros minutos", text: "Veja em que passo do começo as pessoas saem e leia os comentários recentes. Aprovação baixa costuma vir de erro, espera ou propaganda que promete outra coisa." },
  favoritos: { title: "Motivo para voltar", text: "Olhe a retenção no dia seguinte e em 7 dias. Poucos favoritos por visita sugerem que a pessoa testa e não planeja voltar." },
  sessao: { title: "Onde a sessão acaba", text: "Compare o tempo médio de sessão com os outros jogos do gênero no próprio painel e procure o ponto em que a progressão trava." },
  ritmo: { title: "Fim do impulso", text: "Visitas de hoje abaixo da média da vida do jogo indicam que o auge passou. Veja se a queda começou junto de uma atualização, evento ou anúncio." },
  atualizacao: { title: "Ritmo de atualização", text: "Os concorrentes atualizam mais. Veja se as suas atualizações passadas mexeram no público antes de investir em outra." },
};

function Diagnose({ rows, id, at }: { rows: GameRow[]; id: number | null; at: number }) {
  const row = id ? rows.find((r) => r.id === id) : undefined;
  const picker = <div className="picks"><Picker rows={rows} chosen={[]} placeholder="Nome ou link do jogo" onPick={(game) => go("criar", `diagnostico-${game}`)} /></div>;
  if (!id) return <>{picker}<Empty title="Escolha um jogo da base">Pode ser o seu ou o de um concorrente. Você também pode colar o link do Roblox.</Empty></>;
  if (!row) return <>{picker}<Empty title="Este jogo não está na base">A base acompanha {int(rows.length)} jogos com público. Um jogo novo entra sozinho quando aparece nas buscas ou nas listas do Roblox.</Empty></>;
  return <>{picker}<Report key={row.id} row={row} rows={rows} at={at} /></>;
}

function Report({ row, rows, at }: { row: GameRow; rows: GameRow[]; at: number }) {
  const { data: detail, error } = useDetail(row.id);
  const result = useMemo(() => checkup(rows, row, at), [rows, row, at]);
  const weak = (result?.standings ?? []).filter(isWeak).sort((a, b) => a.p - b.p).slice(0, 4);
  const insights = (detail?.insights ?? []).filter((i) => i.kind === "forca" || i.kind === "risco" || i.kind === "hipotese");
  const position = row.genre ? rows.filter((r) => inGenre(r, row.genre!) && (r.ccu ?? 0) > (row.ccu ?? 0)).length + 1 : null;
  return (
    <>
      <div className="grid">
        <Panel title="Lugar entre os do mesmo gênero" source="calculated" className="span-7" views={result ? standingViews(result) : undefined}
          before={<div className="report-game"><GameLink game={row} size={48} meta={<>{int(row.ccu)} jogando{position && `, nº ${int(position)} em ${tagLabel(row.genre!)}`}</>} />{row.genre && <GenreLink tag={row.genre} />}<StageTag stage={row.stage} /></div>}
          sub={result ? <>Contra {int(result.peers)} jogos ativos de {tagLabel(result.scope)}. À direita da linha, melhor que o jogo mediano.</> : undefined}>
          {!result && <Empty title="Faltam jogos parecidos">São precisos 12 jogos ativos do mesmo gênero para comparar.</Empty>}
        </Panel>
        <Panel title="Pontos fortes e riscos" source="analysis" className="span-5" sub="Por regras, sobre os números públicos.">
          {!detail ? <Loading error={error} /> : insights.length ? (
            <ul className="points">{insights.map((i) => (
              <li key={i.title}>{i.kind === "forca" ? <CircleCheck size={15} className="good" aria-label="Ponto forte" /> : i.kind === "risco" ? <CircleAlert size={15} className="risk" aria-label="Risco" /> : <FlaskConical size={15} className="risk" aria-label="Hipótese" />}<span><b>{i.title}.</b> {i.detail}</span></li>
            ))}</ul>
          ) : <Empty title="Nada foge do comum neste jogo" />}
        </Panel>
      </div>
      <Panel title="O que conferir no Creator Hub" source="hypothesis" sub="Retenção, cliques e receita só aparecem para o dono do jogo. Esta lista usa os pontos fracos acima para dizer por onde começar.">
        {weak.length ? <div className="checks">{weak.map((s) => <article key={s.key}><h4>{CHECKS[s.key]!.title}</h4><small>Aqui o jogo está atrás de {int((1 - s.p) * 100)}% do gênero em {s.label.toLowerCase()}</small><p>{CHECKS[s.key]!.text}</p></article>)}</div>
          : <Empty title={result ? "Nenhuma medida pública ficou para trás" : "Sem comparação, sem pistas"}>{result && "O jogo está no meio do gênero ou acima em tudo o que dá para ver de fora."}</Empty>}
      </Panel>
    </>
  );
}
