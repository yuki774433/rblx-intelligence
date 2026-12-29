# RBLX Intelligence

Inteligência de mercado para quem cria jogos no Roblox. A plataforma acompanha milhares de jogos, guarda o histórico de cada um e mostra o que está crescendo, o que está cheio e onde há espaço.

- **Painel**: tamanho do mercado, maiores altas e quedas, emergentes, público por gênero.
- **Explorar**: busca e filtros por gênero, tema, mecânica, público, idade e fase, com exportação em CSV.
- **Tendências**: emergentes, ciclo de vida de cada gênero e tema, fórmulas de nome que estão sendo copiadas, o que sobe e desce, quanto duram as ondas.
- **Gêneros**: 22 famílias e 88 subgêneros com saturação, oportunidade e o motivo de cada nota.
- **Mercado**: mapa de saturação, oportunidades, o que os vencedores têm a mais, lacunas entre gênero e tema.
- **Janela do jogo**: descrição, capas, números, histórico interativo, pontos fortes e riscos, concorrentes.
- **Sofisticação**: quantos jogos parecidos o público de cada subgênero já viu, em qual dos cinco estágios de Eugene Schwartz ele está e o que um jogo novo precisa mostrar. As regras e os cortes são desta plataforma e estão na tela Dados.
- **Criar**: testar uma ideia escrita em português, montar um conceito com gênero, tema e mecânicas, e diagnosticar um jogo contra os do mesmo gênero.
- **Comparar** e **Minha lista**: até 5 jogos lado a lado e uma lista sua, salva no navegador.

Todo gráfico troca de forma: linhas, barras ou pizza. A escolha fica guardada no navegador, e uma nota no gráfico diz o que as fatias somam quando o dado original não é um todo.

## De onde vêm os números

| Selo | O que é |
|---|---|
| Verificado | Lido da API pública do Roblox, sem alteração |
| Calculado | Conta feita sobre dados verificados, com a fórmula em **Dados e método** |
| Análise | Conclusão de regras automáticas ou de IA. Pode errar |
| Hipótese | Aposta que precisa ser testada |
| Importado | Medição real de outro projeto, com crédito |

Um dado que falta aparece como "sem dado" ou "aguardando". Nada é preenchido com estimativa.

O histórico entre outubro e dezembro de 2026 vem do [Roblox Trend Tracker](https://github.com/Smoove061/roblox-trend-tracker), um projeto aberto que lê a mesma API. Ele fica em tabela separada e aparece identificado nos gráficos. Para não usar, crie a variável `IMPORT_HISTORY` com o valor `off` (em *Settings → Secrets and variables → Actions → Variables*).

As leituras de 18 e 19 de novembro de 2026 em `historico/leituras-2026-11.json` foram feitas pela versão anterior da plataforma, direto na API do Roblox. Elas servem para medir quantas visitas cada jogo ganhou desde então.

## Rodando no GitHub, sem computador ligado

O arquivo [`coleta.yml`](.github/workflows/coleta.yml) lê o Roblox de hora em hora, guarda o banco em uma *release* chamada `banco` e publica o site no GitHub Pages.

1. Deixe o repositório **público** (*Settings → General → Change visibility*). Minutos de Actions e Pages são gratuitos em repositórios públicos.
2. Em *Settings → Pages*, escolha **GitHub Actions** em *Source*.
3. Em *Settings → Environments*, crie o ambiente `intervalo`, marque **Wait timer** e coloque **45** minutos. É ele que mantém o ritmo de hora em hora: o agendador do GitHub sozinho pula a maior parte dos horários.
4. Em *Actions → Coleta e publicação*, clique em **Run workflow**. Cada execução leva cerca de 20 minutos. O site fica no endereço mostrado em *Settings → Pages*.

Mudanças no código não esperam a coleta: [`publicar.yml`](.github/workflows/publicar.yml) põe a interface nova no ar em cerca de um minuto, com os dados da última coleta.

A *release* `banco` contém todo o histórico. Não apague o arquivo mais novo. O ramo `semente` guarda o banco inicial e só é usado se a *release* não existir.

## Rodando no seu computador

Precisa do [Node.js](https://nodejs.org) 22.18 ou mais novo.

```bash
npm install
npm run build
npm start
```

Abra <http://localhost:4870>. A coleta roda a cada 15 minutos enquanto a janela estiver aberta. Neste modo dá para adicionar qualquer jogo pelo link, em **Minha lista**.

| Comando | O que faz |
|---|---|
| `npm start` | Site, API e coleta contínua |
| `npm run worker` | Só a coleta |
| `npm run collect` | Um ciclo de coleta; com `-- --deep`, percorre todos os termos de busca |
| `npm run export` | Gera o site estático em `site/` |
| `npm run status` | Resumo do banco |
| `npm test` | Testes automáticos |

Para aproveitar o histórico do GitHub, baixe o arquivo mais novo da *release* `banco`, descompacte com `zstd -d` e salve como `data/rblx.db`.

### Ajustes

| Variável | Padrão | Para que serve |
|---|---|---|
| `PORT` | 4870 | Porta do site |
| `HOST` | 127.0.0.1 | Use `0.0.0.0` para abrir na rede; nesse caso defina `ADMIN_TOKEN` |
| `DB_PATH` | data/rblx.db | Local do banco |
| `MAX_GAMES` | 10000 | Teto de jogos acompanhados. No GitHub está em 12000. Com a base cheia, jogo em alta toma o lugar do mais parado |
| `CYCLE_MINUTES` | 15 | Intervalo entre ciclos |
| `RAW_RETENTION_DAYS` | 14 | Dias de leituras completas; depois viram médias por hora |
| `HOURLY_RETENTION_DAYS` | 120 | Dias de médias por hora; depois viram resumos diários, guardados para sempre |

## Como o código está dividido

```
shared/     tipos, taxonomia de gêneros, busca e estatística usados pelos dois lados
server/     coletor, banco SQLite, classificador, análises, API e exportação
  roblox/     cliente das APIs públicas, com cota por minuto descoberta em uso
  collector/  descoberta, leituras, resumos, importação e ciclo
  classify/   gênero, tema e mecânica a partir de nome, descrição e gênero oficial
  analytics/  crescimento, tração, saturação, oportunidade, ondas, padrões
web/        interface em React; a mesma lê a API ou os arquivos estáticos
relatorios/ leituras do mercado escritas por IA, um arquivo por data
historico/  resumo diário do mercado e leituras reais anteriores a esta coleta
tests/      testes com um Roblox simulado
```

Para criar um gênero, tema ou mecânica, edite `shared/taxonomy.ts`. A base inteira é reclassificada na análise seguinte.

## Limites

- A base não tem todos os jogos do Roblox. Jogos que ninguém joga quase não aparecem, então as taxas de sucesso são mais altas que as reais.
- O Roblox não informa receita, e a plataforma não estima.
- As mecânicas são as que o criador cita na descrição.
- Projeto independente, sem ligação com a Roblox Corporation.
