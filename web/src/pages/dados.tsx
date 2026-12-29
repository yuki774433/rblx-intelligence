import { useState } from "react";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { RunInfo } from "../../../shared/types.ts";
import { Loading, Panel, PROVENANCE, Source, Stat } from "../components/ui.tsx";
import { isStatic, post, useMeta } from "../lib/data.ts";
import { ago, dateTime, dec, int, short } from "../lib/format.ts";

const METHOD: [string, string, string][] = [
  ["Crescimento 24 h", "calculated", "Divide os dias em blocos de 3 horas e compara cada bloco com o mesmo horário do dia anterior. Horas sem leitura saem dos dois lados. Exige 3 blocos em comum."],
  ["Crescimento 7 e 30 dias", "calculated", "Mesma ideia contra a semana ou os 30 dias anteriores."],
  ["Crescimento com histórico importado", "calculated", "Enquanto a coleta própria é curta, o 24 h compara ontem com anteontem e o 7 dias compara os mesmos dias da semana, só com dias de 12 ou mais leituras."],
  ["Visitas em 24 h", "calculated", "Diferença entre duas leituras do contador oficial de visitas, ajustada para 24 horas exatas."],
  ["Tempo por visita", "calculated", "Lei de Little: média de jogadores simultâneos × 1.440 ÷ visitas do dia. É a média por visita, não por pessoa."],
  ["Aceleração", "calculated", "Visitas em 24 h divididas pela média diária da vida inteira do jogo. Acima de 1, o jogo está melhor que a própria história."],
  ["Tração", "calculated", "Nota de 0 a 100 com a posição do jogo entre todos os que têm 10 ou mais jogadores: 30% crescimento de 7 dias, 25% de 24 h, 20% aceleração, 10% jogadores em relação às visitas diárias, 10% juventude, 5% listas oficiais. O que ainda não tem dado sai da conta."],
  ["Gênero, tema e mecânica", "calculated", "Regras de texto sobre nome, descrição e gênero oficial. Cada jogo conta em um gênero principal. A evidência aparece na janela do jogo, na aba Por que funciona."],
  ["Estreias que vingam", "calculated", `Parte dos jogos de 14 a 180 dias na base que segura ${TRACTION_CCU} jogadores ou mais. Quem nasceu e sumiu sem ser visto não está na base, então a taxa real é menor.`],
  ["Saturação", "calculated", "30% público nos 3 maiores, 30% estreias que não vingam, 25% proporção de jogos novos, 15% jogos por jogador. Cada parte é a posição entre gêneros do mesmo nível."],
  ["Oportunidade", "calculated", "30% estreias que vingam, 25% público do jogo mediano e dos 10% melhores, 20% movimento, 15% abertura, 10% aprovação e tempo por visita. Gêneros com menos de 8 jogos ativos ficam sem nota."],
  ["Vencedores", "calculated", "Os 20% com mais jogadores dentro da própria faixa de idade: até 90 dias, até 1 ano, até 3 anos ou mais. Sem separar por idade, jogo velho pareceria causa de sucesso."],
  ["Fatia do mercado", "calculated", "Público do grupo dividido pelo público de todos os jogos da mesma cesta no mesmo dia. Como todos são lidos juntos, a hora da leitura, o fim de semana e as férias se cancelam."],
  ["Ondas", "calculated", "Começam quando a parte de um gênero no mercado sobe 25% acima do piso de 14 dias e terminam quando ele devolve metade do ganho."],
  ["Ciclo de vida", "calculated", "Começando: onda com até 14 dias. No embalo: mais de 14 dias e auge nos últimos 5. Passou do auge: auge mais antigo, sem devolver metade do ganho. Esfriou: devolveu metade nos últimos 30 dias. Estável: nenhuma onda e variação de até 15% no período."],
  ["Lugar no gênero", "calculated", "Posição do jogo entre os jogos ativos do mesmo gênero, medida por medida. Com menos de 12 jogos no subgênero, a comparação usa a família."],
  ["Exposição", "calculated", "De 0 a 100, a média entre a posição do subgênero em número de jogos ativos e em visitas somadas, contra os outros subgêneros. É o quanto o público já viu de jogos assim."],
  ["Mecânica padrão", "calculated", "Citada em 30% ou mais dos jogos do gênero que contam alguma mecânica, e 1,5 vez mais comum ali que na base. Códigos, bônus de grupo e outros recursos de divulgação não contam."],
  ["Sofisticação de mercado", "hypothesis", "Encaixa cada subgênero em um dos cinco estágios de Eugene Schwartz. Exposição abaixo de 20: 1, novidade. De 20 a 39: 2, promessa maior. De 40 para cima: 5, identidade, se 60% do público está em jogos com mais de 1 ano e os 3 maiores têm 60% dele ou as estreias vingam 25% menos que na base; senão 4, mecanismo turbinado, com 2 ou mais mecânicas padrão; senão 3, mecanismo novo. Os cortes são escolha nossa."],
  ["Leitura de ideia", "hypothesis", `Compara as estreias do gênero (ou do gênero com o tema, se houver 8 jogos ativos) com as da base. Espaço aberto: estreias passam de ${TRACTION_CCU} jogadores ao menos 10% mais vezes que na base e os 3 maiores têm menos de 65% do público. Difícil: 25% menos vezes, ou os 3 maiores com 85% ou mais. O resto é disputado.`],
];
const LIMITS = [
  "A base não tem todos os jogos do Roblox. Ela parte das listas oficiais, de mais de 200 buscas, das listas de 20 países e dos outros jogos de cada criador. Jogos que ninguém joga quase não aparecem, então as taxas de sucesso são mais altas que as reais.",
  "A base tem um teto de jogos. Quando ela enche, um jogo encontrado com pelo menos o dobro do público toma o lugar do mais parado; jogos com menos de 30 dias entram com um quarto disso. Quem sai para de ser lido e volta se crescer.",
  "O Roblox não informa receita. A plataforma não estima faturamento.",
  "Jogos que saíram do ar antes de a coleta começar não entram em nenhum histórico.",
  "As mecânicas são as que o criador escreveu na descrição. Um jogo pode ter mecânicas que não cita.",
  "O número de jogadores vem da API pública, que atualiza com alguns minutos de atraso.",
];
const STATUS: Record<RunInfo["status"], string> = { ok: "Completa", partial: "Com falhas", failed: "Falhou", running: "Em andamento" };

export default function Dados() {
  const { data: meta, error, refetch } = useMeta();
  const [message, setMessage] = useState<string | null>(null);
  if (!meta) return <Loading error={error} />;
  const collect = async () => {
    try {
      await post("./api/collect");
      setMessage("Coleta iniciada. A tela se atualiza quando ela terminar.");
      void refetch();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  return (
    <>
      <div className="headline slim"><h1>Dados e método</h1><p>De onde vem cada número, com que frequência é lido e o que ele não consegue dizer.</p></div>
      <dl className="stats six">
        <Stat label="Jogos acompanhados" value={int(meta.games)} note={`${int(meta.activeGames)} com 5 ou mais jogadores`} />
        <Stat label="Leituras guardadas" value={short(meta.snapshots)} note={`${short(meta.daily)} resumos diários`} />
        <Stat label="Coleta desde" value={dateTime(meta.firstSnapshotAt)} note={`${int(meta.coverageHours)} horas com leitura`} />
        <Stat label="Última leitura" value={ago(meta.lastSnapshotAt)} note={dateTime(meta.lastSnapshotAt)} />
        <Stat label="Histórico importado" value={meta.importedDays ? short(meta.importedDays) : "Nenhum"} note={meta.importedGames ? `dias de ${int(meta.importedGames)} jogos` : "Só a coleta própria"} />
        <Stat label="Tamanho do banco" value={`${dec(meta.dbBytes / 1e6)} MB`} note={isStatic ? "Site publicado em arquivos" : "Servidor próprio"} />
      </dl>
      <Panel title="Como ler os selos" sub="Todo painel diz a origem do que mostra.">
        <dl className="legend">{Object.entries(PROVENANCE).map(([k, p]) => <div key={k}><dt><Source of={k as keyof typeof PROVENANCE} /></dt><dd>{p.help}</dd></div>)}</dl>
      </Panel>
      <div className="grid">
        <Panel title="Fontes" className="span-6">
          <ul className="sources">{meta.sources.map((s) => <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a> <Source of={s.provenance} /><p>{s.role}</p></li>)}</ul>
        </Panel>
        <Panel title="Frequência de leitura" className="span-6" sub="Jogos maiores e mais novos são lidos mais vezes.">
          <div className="scroll"><table><thead><tr><th>Faixa</th><th className="num">A cada</th><th className="num">Jogos</th><th className="num">Atrasados</th></tr></thead>
            <tbody>{meta.tiers.map((t) => <tr key={t.tier}><td>{t.label}</td><td className="num">{t.everyMinutes < 60 ? `${t.everyMinutes} min` : `${dec(t.everyMinutes / 60)} h`}</td><td className="num">{int(t.games)}</td><td className="num">{int(t.overdue)}</td></tr>)}</tbody></table></div>
        </Panel>
      </div>
      <Panel title="Como cada métrica é feita">
        <dl className="method">{METHOD.map(([name, of, text]) => <div key={name}><dt>{name} <Source of={of as "calculated" | "hypothesis"} /></dt><dd>{text}</dd></div>)}</dl>
      </Panel>
      <Panel title="Limites que você precisa saber"><ul className="limits">{LIMITS.map((l) => <li key={l}>{l}</li>)}</ul></Panel>
      <Panel title="Registro de coletas" fold="open" actions={!isStatic && <button className="ghost" onClick={collect}>Coletar agora</button>}>
        {message && <p role="status">{message}</p>}
        <div className="scroll tall"><table><thead><tr><th>Início</th><th>Resultado</th><th className="num">Jogos lidos</th><th className="num">Pedidos</th><th className="num">Limitados</th><th className="num">Erros</th><th className="num">Duração</th><th>Observação</th></tr></thead>
          <tbody>{meta.runs.map((r) => <tr key={r.id}><td>{dateTime(r.startedAt)}</td><td><span className={`run r-${r.status}`}>{STATUS[r.status]}</span></td><td className="num">{int(r.items)}</td><td className="num">{int(r.requests)}</td><td className="num">{int(r.throttled)}</td><td className="num">{int(r.errors)}</td><td className="num">{r.finishedAt ? `${int(r.finishedAt - r.startedAt)} s` : ""}</td><td>{r.note}</td></tr>)}</tbody></table></div>
      </Panel>
    </>
  );
}
