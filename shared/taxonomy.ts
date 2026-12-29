/**
 * Taxonomia da plataforma: gêneros (árvore de duas camadas), temas e mecânicas.
 *
 * Os padrões rodam sobre texto normalizado (minúsculo, sem acento, sem pontuação e sem emoji).
 *   n: padrão procurado no nome do jogo
 *   d: padrão procurado na descrição
 *   s: padrão tão típico do nome que decide sozinho ("steal a", "+1", "tower defense")
 *   o: gêneros ou subgêneros oficiais do Roblox que apontam para esta categoria
 * Para criar uma categoria nova basta acrescentar uma linha: o resto da plataforma a descobre sozinho.
 */

export interface GenreDef {
  id: string;
  parent: string | null;
  label: string;
  desc: string;
  n?: RegExp;
  d?: RegExp;
  s?: RegExp;
  o?: string[];
}

export interface TagDef {
  id: string;
  label: string;
  desc?: string;
  /** Recurso de divulgação ou de acesso, não de jogo: não conta como o que diferencia um jogo. */
  promo?: true;
  n?: RegExp;
  d?: RegExp;
}

const family = (id: string, label: string, desc: string, rules: Partial<GenreDef> = {}): GenreDef => ({ id, parent: null, label, desc, ...rules });
const sub = (parent: string, id: string, label: string, desc: string, rules: Partial<GenreDef>): GenreDef => ({ id, parent, label, desc, ...rules });

export const GENRES: GenreDef[] = [
  family("simulator", "Simulator", "Repetir uma ação para ganhar moeda, melhorar e abrir novas áreas.", {
    n: /\b(simulator|simulador|sim)\b/, o: ["Simulation"],
  }),
  sub("simulator", "classic-sim", "Classic Simulator", "O ciclo clássico: repetir, vender, melhorar e abrir a próxima área.", {
    o: ["Incremental Simulator"],
  }),
  sub("simulator", "collect-base", "Action for Loot", "Fazer uma ação (lançar, chutar, correr) para levar itens que geram renda na sua base.", {
    n: /\b(\w+ (an?|the|your|some) (egg|animal|brainrot|lucky block|dragon|catboy|catgirl|pet|sandworm|seed|streamer))\b/,
    s: /\b\w+ (for|to get) (\w+ ){0,2}(animals?|brainrots?|eggs?|monsters?|super ?hero(e?s)?|footballers?|players|cards|cars|anime|baddies|idols?|dinos?|treasures?|fish|lucky blocks?|pets?|loot|streamers?|chiikawas|characters|seeds|gems)$/,
    d: /\b(bring (it|them) (back )?to your base|earn (cash|money|income) (per|every|each) second|place (them|it) (in|on) your (base|plot))\b/,
  }),
  sub("simulator", "satisfying", "Satisfying & ASMR", "Limpar, descascar, estourar: a graça está na sensação de terminar.", {
    n: /\b(asmr|satisfying|clean(ing)?|sweep|tidy|squish\w*|polish|peel|squeeze|unscrew|pimples?|pop(ping)?|power ?wash\w*|unwrap|sort)\b/, s: /\b(asmr|satisfying|clean (the|a|every\w*|my)|deep clean)\b/, d: /\b(asmr|(super |so |oddly )?satisfying)\b/,
  }),
  sub("simulator", "pet-games", "Pet Games", "Chocar, juntar e evoluir pets é o centro do progresso.", {
    n: /\b(pets?|hatch(ing)?|bubble gum)\b/, d: /\b(hatch(ing)? (eggs?|pets?)|collect (\w+ )?pets|legendary pets|pets? to (boost|help))\b/,
  }),
  sub("simulator", "clicker", "Clicker", "Clicar ou tocar para acumular poder.", {
    n: /\b(click(er|ing)?|tap(ping)?|tapper)\b/, d: /\b(click to (earn|gain|get)|every click|tap to (earn|gain))\b/,
  }),
  sub("simulator", "collection", "Collection", "Completar coleções e índices de itens raros.", {
    n: /\b(collect(ing|or)?|catch|hunt(ing|er)?|index)\b/, d: /\b(complete (your|the) (collection|index)|collect them all|collect rare|fill (up )?your (index|collection))\b/,
  }),
  sub("simulator", "mining", "Mining", "Minerar blocos, minérios e camadas cada vez mais fundas.", {
    n: /\b(min(e|es|er|ers|ing)|ores?|pickaxe|quarry|drill(ing)?)\b/, d: /\b(mine (ores?|deeper|rare|gems)|mining|pickaxes?)\b/,
  }),
  sub("simulator", "digging", "Digging", "Cavar buracos e desenterrar achados.", {
    n: /\b(dig|digging|shovel|excavat\w+|treasure hunt)\b/, d: /\b(dig (up|down|deeper|for)|shovels?)\b/,
  }),
  sub("simulator", "fishing", "Fishing", "Pescar, vender e melhorar varas para peixes raros.", {
    n: /\b(fish(ing|es|er|erman)?|fisch|angler|rods?)\b/, d: /\b(fishing|catch (rare )?fish|fishing rods?)\b/,
  }),
  sub("simulator", "farming", "Farming & Garden", "Plantar, esperar crescer e vender a colheita.", {
    n: /\b(farm(ing|er|s)?|gardens?|harvest|crops?|plants?|orchard)\b/, d: /\b(plant (seeds?|crops?)|harvest|grow (your )?(garden|crops|plants)|seeds? shop)\b/,
  }),
  sub("simulator", "strength", "Training & Strength", "Treinar atributos para levantar, socar ou correr mais.", {
    n: /\b(strong(est|man)?|muscle|gym|lifting|train(ing)? (sim\w*|to)|punch|power(ful)?|arm wrestl\w+)\b/, d: /\b(train (your )?(strength|power|body)|gain (strength|power|muscle)|get stronger)\b/,
  }),
  sub("simulator", "speed", "Speed & +1", "Cada passo, segundo ou salto soma um ponto.", {
    n: /(\+ ?1\b|\b1 (speed|jump|size|power|wins?|strength|iq|blocks?|wing) (every|per|each)|\bevery (second|step|click)\b|\bspeed (run|sim\w*|race)\b|\bper (second|step|click)\b)/, s: /\+ ?1 /, d: /(\+ ?1 (speed|jump|size|power)|every (second|step) (you )?(gain|get|gives?))/,
  }),
  sub("simulator", "size", "Eat & Grow", "Comer ou absorver para ficar maior que os outros.", {
    n: /\b(eat(ing)?|grow(ing)? (big|huge|fat|size)|bigger|giant|fat|size|snake|blob|hole)\b/, d: /\b(eat (everything|food|the world|other)|grow (bigger|larger|in size)|become the biggest)\b/,
  }),
  sub("simulator", "job-sim", "Job & Work", "Cumprir turnos e tarefas de uma profissão.", {
    n: /\b(work at|job|worker|trucker|cashier|mechanic|power wash\w*|lawn|garbage|janitor|clinic|operator|deliver(y|ies)?)\b/, d: /\b(work (your )?shifts?|get a job|deliver (packages|goods)|earn money by working)\b/,
  }),

  family("incremental", "Incremental & Idle", "Números que crescem sozinhos, com camadas de reinício.", {
    n: /\b(incremental|idle|exponential|number go up)\b/, d: /\b(incremental( game)?|idle game)\b/, o: ["Idle"],
  }),
  sub("incremental", "idle", "Idle", "Progresso acontece mesmo parado ou offline.", {
    n: /\b(idle|afk)\b/, d: /\b(idle (game|earnings)|earn while (afk|offline|you sleep))\b/, o: ["Idle"],
  }),
  sub("incremental", "incremental-core", "Incremental", "Melhorias em camadas e prestígio como objetivo.", {
    n: /\b(incremental|exponential)\b/, s: /\bincremental\b/, d: /\bincremental\b/,
  }),
  sub("incremental", "merge", "Merge", "Juntar itens iguais para criar um nível acima.", {
    n: /\b(merge|merging|combine|fuse)\b/, d: /\bmerge\b/, o: ["Match & Merge"],
  }),

  family("tycoon", "Tycoon", "Construir um negócio que gera renda e se expande.", {
    n: /\b(tycoon|magnata)\b/, d: /\btycoon\b/, o: ["Tycoon"],
  }),
  sub("tycoon", "business-tycoon", "Shop & Restaurant", "Administrar loja, restaurante ou mercado.", {
    n: /\b(restaurant|cafe|bakery|pizza(ria|place)?|store|shop|supermarket|retail|burger|mall|market|diner|hotel|motel|salon|cook(ing)?|sushi|karinderya|kitchen|barber|office|storage)\b/, d: /\b(run your own (restaurant|store|shop|cafe|hotel|business)|serve customers|manage your (restaurant|store|shop))\b/,
  }),
  sub("tycoon", "factory", "Factory & Automation", "Linhas de produção, máquinas e automação.", {
    n: /\b(factory|factories|conveyor|automation|oil|refinery|industr\w+|lumber)\b/, d: /\b(factory|conveyors?|automate|production line)\b/,
  }),
  sub("tycoon", "park-tycoon", "Park & Zoo", "Parques, zoológicos e atrações com visitantes.", {
    n: /\b(theme park|zoo|aquarium|water park|amusement|roller ?coaster|museum)\b/, d: /\b(build your (own )?(theme park|zoo|aquarium|park|museum))\b/,
  }),
  sub("tycoon", "war-tycoon", "Combat Tycoon", "Base que gera renda e arma para atacar rivais.", {
    n: /\b((war|military|army|guns?|weapons?|ninja|super ?hero|powers?|ww2) (\w+ )?(tycoon|empire)|mini war|build an army)\b/, d: /\btycoon\b.*\b(attack|weapons?|fight|raid) (other|enemy|players)\b/,
  }),

  family("rng", "RNG & Gacha", "Sorte é a mecânica central: rolar, abrir e exibir raridades.", {
    n: /\b(rng|luck(y)?|roll(s|ing)?|gacha|spin|chance|1 in|rarity|auras?)\b/, d: /\b(rng|roll for|1 in \d|rare auras?|test your luck)\b/,
  }),
  sub("rng", "aura-rng", "Aura RNG", "Rolar por auras ou itens com chance de um em milhões.", {
    n: /\b(rng|auras?)\b/, s: /\brng\b/, d: /\b(roll (for )?(rare )?auras?|auras?)\b/,
  }),
  sub("rng", "unboxing", "Unboxing & Packs", "Abrir caixas, pacotes ou cartas.", {
    n: /\b(unbox(ing)?|cases?|crates?|packs?|card(s)? (opening|pack\w*)|loot ?box|lucky blocks?|mystery box)\b/, d: /\b(open (packs?|cases?|crates?|lucky blocks?)|unbox)\b/,
  }),

  family("steal", "Steal Games", "Roubar itens dos outros enquanto protege a própria base.", {
    n: /\b(steal(ing)?|rob(bing|bery)?|heist|thief|thieves|raid a|loot)\b/, d: /\b(steal (from )?(other|others|players|brainrots?|their|your friends)|protect your base|lock your base)\b/,
  }),
  sub("steal", "steal-a", "Steal a X", "Comprar ou roubar itens que geram renda na sua base.", {
    n: /\bsteal\b/, s: /\bsteal (a|an|the|some|my|and|with|from|or|eggs?|brainrots?|\w+ eggs?)\b|\b(and|to) steal\b/, d: /\b(steal (from )?(other|others|players|brainrots?)|lock (your )?base)\b/,
  }),
  sub("steal", "heist", "Heist & Robbery", "Planejar assaltos e fugir com o dinheiro.", {
    n: /\b(heist|bank robbery|rob(bing|bery)? |jailbreak|thief|escape prison|criminal)\b/, d: /\b(rob (banks?|stores?|houses?)|heists?)\b/,
  }),

  family("horror", "Horror", "Tensão, sustos e fuga de algo que persegue.", {
    n: /\b(horror|scary|creepy|haunted|nightmare|terror|backrooms|asylum|ghosts?|doors|granny|fnaf|freddy)\b/, d: /\b(horror|jumpscares?|scary|terrifying)\b/,
  }),
  sub("horror", "story-horror", "Story Horror", "Capítulos, enredo e finais.", {
    n: /\b(chapter|story|sleepover|camping|night(s)? at)\b/, d: /\b(horror\b.*\b(story|chapters?|endings?)|(story|chapters?|endings?)\b.*\bhorror)\b/,
  }),
  sub("horror", "liminal", "Backrooms & Liminal", "Espaços vazios, níveis e entidades.", {
    n: /\b(backrooms|liminal|level 0|pools?rooms?|apeirophobia|entity|entities)\b/, d: /\b(backrooms|liminal|entities)\b/,
  }),
  sub("horror", "coop-horror", "Co-op Horror", "Equipe coopera para coletar, investigar e sair viva.", {
    n: /\b(lethal|ghost hunt\w*|specter|spectre|phasmo\w*|blair)\b/, d: /\b(horror\b.*\b(co ?op|with friends|team)|(co ?op|with friends|team up)\b.*\bhorror|investigate)\b/,
  }),
  sub("horror", "anomaly", "Anomaly & Night Shift", "Rotina de trabalho ou viagem em que algo está errado e é preciso notar.", {
    n: /\b(anomal(y|ies)|night (shift|guard)|skinwalkers?|mimic)\b/, s: /\banomal(y|ies)\b/, d: /\b(anomal(y|ies)|night shift|skinwalkers?)\b/,
  }),
  sub("horror", "asym-horror", "1 vs All", "Um assassino contra um grupo de sobreviventes.", {
    n: /\b(killer|forsaken|dead by|slasher|piggy|murderer|die of death)\b/, d: /\b(one (player )?(is )?(the )?(killer|monster)|survive (from )?the killer|survivors? (vs|versus|against)|play as the killer)\b/, o: ["1 vs All"],
  }),

  family("survival", "Survival", "Aguentar ondas, desastres ou a natureza pelo maior tempo.", {
    n: /\b(surviv(e|al|or|ors|ing)|apocalypse|stranded|last to|nights?|days)\b/, d: /\b(surviv(e|al) (the|as|for|in|against)|how long can you survive)\b/, o: ["Survival"],
  }),
  sub("survival", "craft-survival", "Craft & Base", "Coletar recursos, fabricar e montar abrigo.", {
    n: /\b(island|forest|raft|wilderness|booga|craft(ing)?|nights in|frontier)\b/, d: /\b(gather (resources|materials|wood)|craft (tools|weapons|items)|build (a |your )?(base|shelter|camp))\b/, o: ["Open World & Survival RPG"],
  }),
  sub("survival", "zombie-survival", "Zombies", "Hordas de mortos-vivos e defesa.", {
    n: /\b(zombies?|undead|infect(ed|ion)|outbreak|walkers)\b/, d: /\b(zombies?|undead|infected)\b/,
  }),
  sub("survival", "disaster", "Disasters", "Desastres aleatórios a cada rodada.", {
    n: /\b(disasters?|tornado(es)?|tsunami|earthquake|flood|volcano|meteor|lava|avalanche|acid rain)\b/, d: /\b(natural disasters?|random disasters?|tsunami|rising lava|floor is lava)\b/,
  }),
  sub("survival", "escape", "Escape", "Achar a saída antes que algo alcance você.", {
    n: /\b(escape|run from|evade|chase|getaway|nextbots?)\b/, d: /\b(escape (the|from|before)|run away from|nextbots?)\b/, o: ["Escape"],
  }),

  family("obby", "Obby & Platformer", "Percursos de salto e obstáculos.", {
    n: /\b(obby|obbies|parkour|jump(ing)?|platformer|obstacle)\b/, d: /\b(obby|parkour|obstacle course)\b/, o: ["Obby & Platformer"],
  }),
  sub("obby", "classic-obby", "Classic Obby", "Fases numeradas com pontos de salvamento.", {
    n: /\b(obby|obbies|stages?|mega fun|easy obby|rainbow)\b/, d: /\b(\d+ stages|checkpoints?)\b/, o: ["Classic Obby"],
  }),
  sub("obby", "tower-obby", "Tower Obby", "Subir torres, quase sempre sem salvamento.", {
    n: /\b(tower of|towers? (obby|climb)|climb(ing)?|only up|to the top|jjs?t|eternal towers)\b/, d: /\b(climb (the|to|up)|reach the top|no checkpoints)\b/, o: ["Tower Obby"],
  }),
  sub("obby", "troll-obby", "Escape Obby & Runner", "Fugir de cenário temático correndo para a frente.", {
    n: /\b(barry|prison run|escape (the )?\w+ (obby|run)|runner|endless run|troll)\b/, d: /\b(escape (the )?\w+ obby|endless runner)\b/, o: ["Runner"],
  }),
  sub("obby", "glide", "Slide, Glide & Fling", "Deslizar, planar ou se lançar o mais longe possível.", {
    n: /\b(slide|sled|glid(e|er|ing)|fling|launch|cart ride|fly|wings?)\b/, d: /\b(slide down|glide|fling yourself|launch yourself|as far as)\b/,
  }),

  family("action", "Action & Open World", "Ação livre em mapa aberto: crime, poderes e confronto entre grupos.", {
    n: /\b(open world)\b/, d: /\bopen ?world\b/, o: ["Action"],
  }),
  sub("action", "open-world", "Open World Action", "Cidade ou mapa aberto com facções, armas e economia.", {
    n: /\b(open world|outlaw|bandit|westbound|prison life|jailbreak)\b/, d: /\b(open ?world (action|crime|city)?|rob banks|factions?|dominate the city)\b/, o: ["Open World Action"],
  }),
  sub("action", "superhero", "Superheroes & Powers", "Jogar com poderes de herói ou vilão.", {
    n: /\b(super ?hero(e?s)?|supes|spider ?man|iron man|batman|villains?|invincible|web rush|super ?powers?)\b/, d: /\b(super ?heroe?s?|supes|super ?powers?)\b/,
  }),

  family("fighting", "Fighting", "Combate corpo a corpo entre jogadores.", {
    n: /\b(fight(ing|ers?)?|battlegrounds?|brawl|combat|duels?|punch|boxing|martial|kung fu|arena|sword(s)?)\b/, d: /\b(battlegrounds?|fight (other )?players|combos?|pvp combat)\b/, o: ["Battlegrounds & Fighting"],
  }),
  sub("fighting", "battlegrounds", "Battlegrounds & PvP", "Arena de combate entre jogadores, com personagens e golpes especiais.", {
    n: /\b(battlegrounds?|strongest)\b/, d: /\b(battlegrounds?|choose your character|movesets?)\b/, o: ["Battlegrounds & Fighting"],
  }),
  sub("fighting", "sword", "Sword & Blade", "Duelos de espada, lâmina e tempo de defesa.", {
    n: /\b(sword(s)?|blade(s)?|katana|slash|parry|knight|saber)\b/, d: /\b(sword fight\w*|parry|deflect|katana)\b/,
  }),
  sub("fighting", "boxing", "Boxing & Martial Arts", "Luta esportiva com treino e estilos.", {
    n: /\b(boxing|boxer|mma|martial|karate|kung fu|wrestling|punch)\b/, d: /\b(boxing|martial arts|fighting styles?)\b/,
  }),
  sub("fighting", "slap", "Slap & Knockout", "Empurrões e tapas exagerados para derrubar os outros.", {
    n: /\b(slap|knockout|bonk)\b/, d: /\b(slap (other )?players|knock (them|players|others) off)\b/,
  }),

  family("shooter", "Shooter", "Tiro em primeira ou terceira pessoa.", {
    n: /\b(shoot(er|ing)?|guns?|fps|sniper|bullet|weapons?|aim|gunfight|paintball|strike)\b/, s: /\bfps\b/, d: /\b(fps|shooter|first person|loadouts?|guns)\b/, o: ["Shooter"],
  }),
  sub("shooter", "arena-shooter", "Arena & Duels", "Partidas rápidas com placar de abates.", {
    n: /\b(arsenal|rivals|duels?|deathmatch|frontlines|phantom forces|counter|gun game|1v1|hypershot)\b/, d: /\b(deathmatch|1v1|duels?|ranked matches|team vs team)\b/, o: ["Deathmatch Shooter"],
  }),
  sub("shooter", "battle-royale", "Battle Royale", "O último vivo vence enquanto a zona fecha.", {
    n: /\b(battle royale|royale|last one standing)\b/, d: /\b(battle royale|last (one|player|man) standing|storm closes)\b/, o: ["Battle Royale"],
  }),
  sub("shooter", "street", "Street & Hood", "Mapa urbano com armas, gangues e economia.", {
    n: /\b(hood|da hood|gang|streets?|bronx|philly|chicago|cali|rideout|hoodside)\b/, d: /\b(gangs?|the hood|street life)\b/,
  }),
  sub("shooter", "military-shooter", "Military & War", "Exércitos, trincheiras e veículos de guerra.", {
    n: /\b(war|military|army|soldiers?|tanks?|trench(es)?|naval|warfare|ww(1|2|i|ii)|battlefield|special forces)\b/, d: /\b(military|warfare|tanks?|army|soldiers?|capture (points?|the))\b/,
  }),
  sub("shooter", "pve-shooter", "PvE Shooter", "Equipe atira em ondas controladas pelo jogo.", {
    n: /\b(zombie (attack|rush|uprising)|criminality|dead rails|aliens?|swat)\b/, d: /\b(waves? of (enemies|zombies|monsters)|pve)\b/, o: ["PvE Shooter"],
  }),

  family("rpg", "RPG", "Níveis, atributos, equipamento e exploração.", {
    n: /\b(rpg|quest|dungeons?|adventure|legends?|kingdom|realm|souls?|chronicles)\b/, d: /\b(rpg|level up your (character|stats)|open world adventure|skill tree|classes)\b/, o: ["RPG"],
  }),
  sub("rpg", "anime-rpg", "Anime Grind", "Frutas, clãs, poderes e ilhas inspirados em anime.", {
    n: /\b(blox fruits|fruits?|piece|shinobi|ninja|jujutsu|demon (slayer|fall)|slayer|bleach|soul reaper|saiyan|ghoul|titan|hunter x|shindo|kaisen|haze|peroxide|deepwoken|sailor)\b/, d: /\b(devil fruits?|breathing styles?|clans?|bloodlines?|curse[ds]?|inspired by (the )?anime)\b/,
  }),
  sub("rpg", "dungeon", "Dungeon Crawler", "Salas de inimigos, chefes e saque por rodada.", {
    n: /\b(dungeons?|raids?|boss(es| (fight|raid|rush)s?)|rogue ?like|crawler|treasure quest)\b/, d: /\b(dungeons?|boss (fights?|raids?)|rogue ?like)\b/,
  }),
  sub("rpg", "action-rpg", "Action RPG", "Combate em tempo real com habilidades e chefes.", {
    d: /\b(real time combat|bosses|skills? and (weapons|abilities)|grind)\b/, o: ["Action RPG"],
  }),
  sub("rpg", "monster-rpg", "Monster Taming", "Capturar criaturas e batalhar por turnos.", {
    n: /\b(pokemon|monsters?|loomian|creatures?|doodle|tamer|dragon (adventures|city))\b/, d: /\b(catch (and train )?(monsters|creatures|doodles|loomians)|(tame|train) (monsters|creatures))\b/,
  }),
  sub("rpg", "turn-based", "Turn-Based RPG", "Combate por turnos com equipe e tipos.", {
    d: /\bturn based\b/, o: ["Turn-based RPG"],
  }),
  sub("rpg", "adventure", "Story & Exploration", "Aventura guiada por enredo e descoberta.", {
    n: /\b(adventure|story|journey|expedition|explore|road trip|trip)\b/, d: /\b(explore|story driven|endings?|adventure)\b/, o: ["Adventure", "Story", "Exploration"],
  }),

  family("tower-defense", "Tower Defense", "Posicionar torres ou unidades contra ondas.", {
    n: /\b(tower defen[sc]e|td|defen[sc]e|defenders?)\b/, d: /\b(tower defen[sc]e|place (your )?(towers|units)|waves? of enemies)\b/, o: ["Tower Defense"],
  }),
  sub("tower-defense", "anime-td", "Anime TD", "Invocar personagens de anime como torres.", {
    n: /\b((anime|all star|astd|ultimate) .*(defen\w+|td|vanguards|adventures|last stand)|anime (vanguards|adventures|last stand|crusaders|reborn))\b/, s: /\banime (\w+ )?(defen\w+|vanguards|td)\b/, d: /\b(summon (units|characters|heroes)|anime (characters|units)|evolve units)\b/,
  }),
  sub("tower-defense", "classic-td", "Classic TD", "Mapas, torres melhoráveis e modos de dificuldade.", {
    n: /\b(tower (defen[sc]e|battles|blitz)|tds)\b/, s: /\btower defen[sc]e\b/, d: /\b(upgrade (your )?towers|place towers)\b/, o: ["Tower Defense"],
  }),
  sub("tower-defense", "base-defense", "Base Defense", "Defender um castelo, casa ou trem de ataques.", {
    n: /\b(defend (the|your)|build to survive|castle|siege|plants? vs|vs (brainrots?|zombies))\b/, d: /\b(defend your (base|castle|house|brainrots?|garden)|protect your (castle|house|tower))\b/,
  }),

  family("roleplay", "Roleplay & Life", "Viver um papel, com casa, trabalho e vida social.", {
    n: /\b(rp|roleplay|role ?play|life|family|city|town|neighbou?rhood|high ?school|brookhaven|bloxburg|berry avenue|livetopia)\b/, d: /\b(role ?play|be (whoever|anything|who) you want|live your)\b/, o: ["Roleplay & Avatar Sim"],
  }),
  sub("roleplay", "life-rp", "City & Life", "Casa, carro, emprego e vizinhança.", {
    n: /\b(brookhaven|bloxburg|city|town|life|house|neighbou?rhood|berry avenue|livetopia|mansion|apartment)\b/, d: /\b(own (a )?house|decorate your (house|home)|jobs?|vehicles and houses|city life)\b/, o: ["Life"],
  }),
  sub("roleplay", "school-rp", "School & Royal", "Escola, realeza e academias mágicas.", {
    n: /\b(school|academy|royale high|college|princess|teacher|campus|class)\b/, d: /\b(attend (school|classes)|high school|students?|academy)\b/,
  }),
  sub("roleplay", "family-rp", "Family & Care", "Cuidar de bebês, adotar e formar família.", {
    n: /\b(adopt|baby|babies|daycare|family|mom|dad|pregnan\w+|twilight)\b/, d: /\b(adopt (a )?(baby|child|pets?)|take care of|raise a (baby|family))\b/, o: ["Pet Care"],
  }),
  sub("roleplay", "animal-rp", "Animals & Creatures", "Jogar como animal, dinossauro ou criatura.", {
    n: /\b(warrior cats|wolves|wolf|horses?|horse|dinosaurs?|dino|creatures? of|dragon|cats?|dogs?|animal|sharkbite|wild)\b/, d: /\b(play as (a |an )?(animal|wolf|cat|dog|horse|dinosaur|dragon|creature)|survive as (a |an )?(animal|creature|dinosaur))\b/, o: ["Animal Sim"],
  }),
  sub("roleplay", "service-rp", "Police, Army & Services", "Polícia, bombeiros, prisões e governos.", {
    n: /\b(police|emergency|liberty county|prison|jail|border|sheriff|fire ?fighter|swat|state|county|airport|airlines?|cabin crew|hospital|court)\b/, d: /\b(police|criminals?|firefighters?|emergency services|border patrol|law enforcement)\b/,
  }),
  sub("roleplay", "morph-rp", "Morphs", "Trocar de corpo ou personagem.", {
    n: /\b(morphs?|transform|be a|become a|find the .* morphs)\b/, d: /\b(morphs?|transform into)\b/, o: ["Morph Roleplay"],
  }),

  family("vehicles", "Racing & Vehicles", "Dirigir, voar, correr e personalizar veículos.", {
    n: /\b(rac(e|es|ing|er)|car|cars|driv(e|er|ing)|vehicles?|drift|motor\w*|bikes?|trucks?|trains?|plane|planes|flight|boats?|ships?)\b/, d: /\b(racing|drive (your|cars)|vehicles?|customize your car)\b/, o: ["Racing", "Vehicle Sim"],
  }),
  sub("vehicles", "racing", "Racing", "Corridas e tempo de volta.", {
    n: /\b(rac(e|es|ing|er)|speedway|formula|kart|nascar|grand prix)\b/, d: /\b(races?|racing|lap)\b/, o: ["Racing"],
  }),
  sub("vehicles", "car-sim", "Car Sim & Drift", "Comprar, preparar e passear com carros.", {
    n: /\b(car|cars|drift(ing)?|driving|dealership|greenville|midnight|vehicle legends|garage|tuning|ride ?outs?|crash(es|ing)?)\b/, d: /\b(car dealership|drift(ing)?|tune your car|\d+ ?\+? cars)\b/, o: ["Vehicle Sim"],
  }),
  sub("vehicles", "transport", "Planes, Trains & Boats", "Pilotar aviões, trens, navios e ônibus.", {
    n: /\b(planes?|flight|pilot|aviation|trains?|railway|subway|metro|boats?|ships?|sail(ing)?|bus|trucks?|truckers?)\b/, d: /\b(fly (a |your )?planes?|pilot|drive (a )?trains?|sail)\b/,
  }),

  family("sports", "Sports", "Esportes de bola, luta e atletismo.", {
    n: /\b(football|soccer|futebol|basketball|hoops?|volleyball|haikyuu|baseball|golf|tennis|hockey|blue lock|goal|league|cricket|bowling|skate\w*|ski|surf\w*|dodgeball|sports?)\b/, d: /\b(soccer|football|basketball|volleyball|score goals)\b/, o: ["Sports"],
  }),
  sub("sports", "soccer", "Soccer", "Futebol, incluindo os de estilo anime.", {
    n: /\b(soccer|futebol|futsal|blue lock|goal|penalty|striker|world cup|azure latch|super league|football (league|fusion)?)\b/, d: /\b(soccer|score goals|blue lock|goalkeeper)\b/,
  }),
  sub("sports", "basketball", "Basketball", "Arremesso, dribles e parques.", {
    n: /\b(basketball|hoops?|dunk|nba|courts?|kuroko|slam)\b/, d: /\b(basketball|dunk|three pointers?)\b/,
  }),
  sub("sports", "volleyball", "Volleyball", "Vôlei em equipe com habilidades.", {
    n: /\b(volleyball|haikyuu|spike|volley)\b/, d: /\b(volleyball|spike the ball)\b/,
  }),
  sub("sports", "other-sports", "Other Sports", "Futebol americano, golfe, skate, beisebol e outros.", {
    n: /\b(american football|baseball|golf|tennis|hockey|cricket|bowling|skate\w*|ski|surf\w*|dodgeball|nfl|ultimate football|snowboard)\b/, d: /\b(baseball|golf|hockey|skateboard|touchdown|dodgeball)\b/,
  }),

  family("party", "Party & Minigames", "Rodadas curtas para jogar com amigos.", {
    n: /\b(minigames?|mini games?|party|squid game|red light)\b/, d: /\b(minigames?|mini games|party game|round based)\b/, o: ["Party & Casual", "Minigame"],
  }),
  sub("party", "minigames", "Minigames", "Sequência de desafios sorteados.", {
    n: /\b(minigames?|mini games?|squid game|ink game|red light|mingle|glass bridge)\b/, s: /\bmini ?games?\b/, d: /\b(minigames?|mini games|squid game)\b/, o: ["Minigame"],
  }),
  sub("party", "social-deduction", "Mystery & Deduction", "Descobrir quem mente, mata ou trapaceia.", {
    n: /\b(murder mystery|murder(er)?|impostor|imposter|detective|mafia|traitor|suspects?|who is|flee|liar|bluff)\b/, s: /\bmurder mystery\b/, d: /\b(murderer|innocents?|impostor|traitors?|find out who|liar)\b/,
  }),
  sub("party", "hide-seek", "Hide & Seek, Tag", "Esconder, camuflar ou perseguir.", {
    n: /\b(hide|seek|tag|prop hunt|hider|hiders|camouflage|blend|manhunt|find me|paint (and|or|to) (hide|seek))\b/, d: /\b(hide and seek|seekers?|hiders?|prop hunt|tag game|camouflage)\b/, o: ["Childhood Game"],
  }),
  sub("party", "quiz", "Quiz & Trivia", "Perguntas, palavras e adivinhação.", {
    n: /\b(quiz|trivia|guess|spell(ing)?|word|longest answer|typing|math|would you rather|emoji|flags?|letters?|what am i|adedonha|stop|palabras|palavras|bingo)\b/, d: /\b(trivia|guess the|quiz|answer (questions|the question))\b/, o: ["Quiz", "Word"],
  }),
  sub("party", "hot-potato", "Last One Standing", "Eliminação rápida: bomba, plataforma, bola.", {
    n: /\b(bomb|tnt|hot potato|blade ball|death ball|dodge|spleef|musical chairs|last to leave|falling|color block|platform)\b/, d: /\b(pass the bomb|last (one|player) standing|deflect the ball|eliminat(e|ed|ion))\b/,
  }),

  family("sandbox", "Building & Sandbox", "Construir livremente e testar física.", {
    n: /\b(build(ing|er)?|sandbox|create|creator|craft|lego|blocks?|bricks?|destroy|destruction|physics)\b/, d: /\b(build (anything|your own|whatever)|sandbox|create your own)\b/, o: ["Sandbox", "Physics Sim"],
  }),
  sub("sandbox", "build", "Build & Create", "Blocos, casas, veículos e mundos do jogador.", {
    n: /\b(build (a|your|to)|building|obby creator|theme park|islands?|bricks?|blocks?|craft)\b/, d: /\b(build (a|your|anything)|blocks to build|building tools)\b/, o: ["Sandbox"],
  }),
  sub("sandbox", "destruction", "Destruction & Physics", "Destruir, explodir e ver a física reagir.", {
    n: /\b(destroy|destruction|demolish\w*|explo(de|sion|sive)\w*|break|smash|crash|physics|crush\w*|shred\w*|nuke)\b/, d: /\b(destroy (everything|the|buildings)|destruction|physics)\b/, o: ["Physics Sim"],
  }),
  sub("sandbox", "ragdoll", "Ragdoll Physics", "Bonecos moles, quedas e acidentes por diversão.", {
    n: /\b(ragdolls?|playground)\b/, s: /\bragdolls?\b/, d: /\bragdolls?\b/,
  }),

  family("social", "Social & Fashion", "Conversar, vestir e aparecer.", {
    n: /\b(hangout|chill|vibe|voice|vc|club|talk|mic up|social|dance|podcasts?)\b/, d: /\b(hang ?out|chill|make (new )?friends|voice chat|meet new people)\b/, o: ["Social", "Shopping"],
  }),
  sub("social", "fashion", "Dress Up & Fashion", "Montar visuais, desfilar e votar.", {
    n: /\b(dress|fashion|outfits?|makeover|makeup|style|runway|model|beauty|nails?|hair|drip|avatar|catalog|thrift)\b/, d: /\b(dress up|fashion|runway|outfits?|try on)\b/, o: ["Dress Up", "Avatar Shopping"],
  }),
  sub("social", "hangout", "Hangout & Voice", "Espaços para conversar por voz ou texto.", {
    n: /\b(hangout|vibe|voice|vc|mic up|chill|talk|lounge|plaza|donat\w+|podcasts?)\b/, d: /\b(hang ?out|voice chat|chill|meet (new )?people)\b/, o: ["Social"],
  }),
  sub("social", "music", "Music & Rhythm", "Ritmo, dança, shows e instrumentos.", {
    n: /\b(music|rhythm|dance|piano|karaoke|sing|concert|friday night|funk\w*|beatbox|sprunki|dj)\b/, d: /\b(rhythm game|music|play the piano|dance)\b/, o: ["Music & Rhythm", "Music & Audio"],
  }),

  family("strategy", "Strategy & Cards", "Planejar, comandar e negociar.", {
    n: /\b(strategy|conquer|conquest|empire|nations?|war of|chess|cards?|risk|territor\w+|commander|countries|country ?balls?|rise of)\b/, d: /\b(strategy|conquer|command your army|control (a |your )?(country|nation))\b/, o: ["Strategy"],
  }),
  sub("strategy", "conquest", "Conquest & RTS", "Países, territórios e exércitos em mapa.", {
    n: /\b(conquer|conquest|empire|nations?|rise of|territor\w+|world domination|countries|country ?balls?|control europe|rts|kingdoms?)\b/, d: /\b(conquer|real time strategy|control (a |your )?(country|nation)|command your)\b/,
  }),
  sub("strategy", "cards", "Board & Card Games", "Tabuleiro, cartas e apostas simbólicas.", {
    n: /\b(chess|cards?|uno|poker|blackjack|deck|board|domino|checkers|casino|connect 4|monopoly)\b/, d: /\b(card game|board game|chess|deck)\b/, o: ["Board & Card Games"],
  }),

  family("puzzle", "Puzzle & Discovery", "Enigmas, salas de fuga e caça a itens escondidos.", {
    n: /\b(puzzles?|riddle|maze|logic|escape room|find the|brain|iq|minesweeper)\b/, d: /\b(puzzles?|solve|riddles?|clues?)\b/, o: ["Puzzle"],
  }),
  sub("puzzle", "find-the", "Find the X", "Encontrar dezenas de versões escondidas de algo.", {
    n: /\b(find (the|all|every)|scavenger|spot the|hidden)\b/, d: /\b(find (all|the hidden|every)|hidden around|hiding spots?)\b/, o: ["Scavenger Hunt"],
  }),
  sub("puzzle", "escape-room", "Escape Room & Teamwork", "Enigmas em dupla ou equipe para abrir a próxima sala.", {
    n: /\b(escape room|teamwork|2 player|two player|duo|together|co ?op|puzzles?|logic|maze)\b/, d: /\b(escape rooms?|teamwork puzzles?|2 players?|work together to)\b/, o: ["Escape Room"],
  }),

  family("creative", "Art, Learning & Showcase", "Desenho, ensino, demonstrações e utilidades.", {
    n: /\b(art|draw(ing)?|paint(ing)?|showcase|learn|coding|studio|test|testing|demo)\b/, d: /\b(draw|paint|showcase|learn (how|to)|educational)\b/, o: ["Education", "Entertainment", "Utility & Other"],
  }),
  sub("creative", "drawing", "Drawing & Art", "Desenhar, pintar, expor e votar.", {
    n: /\b(draw(ing)?|paint(ing)?|art|sketch|colou?ring|pixel art|spray)\b/, d: /\b(draw (anything|your|the)|paint|canvas|artists?)\b/, o: ["Coloring & Drawing"],
  }),
  sub("creative", "showcase", "Showcase & Education", "Demonstração visual, ensino ou portal para outros jogos.", {
    n: /\b(showcase|graphics|learn|education\w*|hub|museum|tour)\b/, d: /\b(showcase|educational|graphics)\b/, o: ["Showcase & Hub", "Education", "Video"],
  }),
];

export const THEMES: TagDef[] = [
  { id: "brainrot", label: "Brainrot & Memes", n: /\b(brainrots?|skibidi|sigma|67|6 7|meme|memes|italian|tung|tralalero|rizz|ohio|sprunki|labubu)\b/, d: /\b(brainrots?|skibidi|memes?)\b/ },
  { id: "anime", label: "Anime", n: /\b(anime|piece|jujutsu|naruto|shinobi|dragon ball|saiyan|demon slayer|slayer|bleach|kaisen|haikyuu|blue lock|titan|ghoul|jojo|stand|hunter x|leveling|manga|ninja|katana)\b/, d: /\banime\b/ },
  { id: "zombies", label: "Zombies", n: /\b(zombies?|undead|infected|apocalypse)\b/, d: /\bzombies?\b/ },
  { id: "animals", label: "Animals", n: /\b(animals?|cats?|dogs?|kitty|puppy|wolf|wolves|horses?|bees?|birds?|capybaras?|monkeys?|frogs?|ducks?|bears?|zoo|farm animals|chickens?|sharks?|ants?|spiders?)\b/, d: /\banimals?\b/ },
  { id: "dinosaurs", label: "Dinosaurs", n: /\b(dinos?|dinosaurs?|jurassic|t rex|raptor|prehistoric)\b/, d: /\bdinosaurs?\b/ },
  { id: "dragons", label: "Dragons & Fantasy", n: /\b(dragons?|magic|wizards?|witch(es)?|fairy|fantasy|elf|elves|mythic\w*|enchant\w*|spells?|unicorn)\b/, d: /\b(dragons?|magic(al)?|wizards?|fantasy)\b/ },
  { id: "medieval", label: "Medieval", n: /\b(medieval|knights?|castles?|kingdoms?|vikings?|throne|king|queen)\b/, d: /\b(medieval|knights?|castle)\b/ },
  { id: "military", label: "War & Military", n: /\b(war|military|army|soldiers?|tanks?|navy|naval|trench\w*|ww(1|2|i|ii)|missiles?)\b/, d: /\b(military|army|warfare)\b/ },
  { id: "space", label: "Space & Sci-Fi", n: /\b(space|planets?|galaxy|mars|moon|alien|aliens|astronaut|rockets?|cosmic|sci ?fi|star wars|robots?|mechs?|cyber\w*|future)\b/, d: /\b(outer space|planets?|galaxy|aliens?|robots?)\b/ },
  { id: "ocean", label: "Ocean & Water", n: /\b(ocean|sea|underwater|sharks?|submarine|island|beach|pirates?|fish\w*|fisch|boat|deep)\b/, d: /\b(ocean|underwater|the sea)\b/ },
  { id: "pirates", label: "Pirates", n: /\b(pirates?|treasure|piece|captain|sail\w*)\b/, d: /\bpirates?\b/ },
  { id: "school", label: "School", n: /\b(school|academy|teacher|class(room)?|students?|college|detention|homework)\b/, d: /\b(school|teachers?|classroom)\b/ },
  { id: "food", label: "Food", n: /\b(food|pizza|burger|cook\w*|restaurant|bakery|cake|candy|donuts?|cafe|chef|ramen|sushi|ice cream|eat(ing)?|kitchen)\b/, d: /\b(food|cook|pizza|burgers?)\b/ },
  { id: "cars", label: "Cars", n: /\b(cars?|drift|driving|garage|supercar|vehicle|truck|racing)\b/, d: /\b(cars|supercars?)\b/ },
  { id: "superheroes", label: "Heroes & Villains", n: /\b(super ?hero(es)?|hero(es)?|villains?|spider ?man|batman|marvel|avengers|invincible|omni|my hero|powers?)\b/, d: /\b(superheroes?|villains?|superpowers?)\b/ },
  { id: "monsters", label: "Monsters & Kaiju", n: /\b(monsters?|kaiju|godzilla|titans?|giants?|beasts?|creatures?|scp|cryptid|bigfoot|siren head)\b/, d: /\b(monsters?|kaiju|creatures?)\b/ },
  { id: "backrooms", label: "Backrooms & Liminal", n: /\b(backrooms|liminal|pools?rooms?|level 0)\b/, d: /\b(backrooms|liminal)\b/ },
  { id: "crime", label: "Crime & Prison", n: /\b(prison|jail\w*|criminal|cops?|police|robbery|heist|thief|mafia|gang|hood|bank)\b/, d: /\b(prison|criminals?|police)\b/ },
  { id: "garden", label: "Garden & Nature", n: /\b(gardens?|plants?|flowers?|seeds?|trees?|nature|forest|mushrooms?)\b/, d: /\b(garden|plants|seeds)\b/ },
  { id: "eggs", label: "Eggs & Pets", n: /\b(eggs?|pets?|hatch\w*)\b/, d: /\b(eggs?|pets)\b/ },
  { id: "toys", label: "Toys & Plush", n: /\b(toys?|doll|plush\w*|blind box|labubu|poppy|huggy|lego|barbie)\b/, d: /\b(toys?|plushies?|dolls?)\b/ },
  { id: "money", label: "Money & Luxury", n: /\b(money|cash|rich|billionaire|millionaire|gold|diamonds?|bank|robux|luxury|mansion)\b/, d: /\b(become (rich|a millionaire|a billionaire)|get rich)\b/ },
  { id: "holiday", label: "Seasonal", n: /\b(christmas|santa|snow|winter|halloween|pumpkin|easter|valentines?|new year|xmas|advent)\b/, d: /\b(christmas|halloween|easter)\b/ },
  { id: "disaster-theme", label: "Natural Disasters", n: /\b(disasters?|tornado|tsunami|volcano|lava|earthquake|flood|meteor|storm)\b/, d: /\b(tornado|tsunami|volcano|disasters?)\b/ },
  { id: "fashion-theme", label: "Fashion & Beauty", n: /\b(fashion|dress|makeup|beauty|outfits?|style|runway|princess|kpop|idol)\b/, d: /\b(fashion|makeup|outfits?)\b/ },
  { id: "aviation", label: "Trains & Planes", n: /\b(planes?|flight|airport|airlines?|trains?|railway|rails|subway|metro)\b/, d: /\b(airplanes?|trains?|airport)\b/ },
  { id: "football-theme", label: "Ball Sports", n: /\b(soccer|football|basketball|volleyball|blue lock|haikyuu|baseball|goal)\b/, d: /\b(soccer|basketball|volleyball)\b/ },
  { id: "vampires", label: "Vampires & Gothic", n: /\b(vampires?|werewolf|werewolves|gothic|dracula|demons?|hell|devil)\b/, d: /\b(vampires?|werewol(f|ves)|demons?)\b/ },
];

export const MECHANICS: TagDef[] = [
  { id: "rebirth", label: "Rebirth / Prestige", d: /\b(rebirth(s|ing)?|prestige|ascend|ascension|transcend)\b/ },
  { id: "pets", label: "Pets que ajudam", d: /\b(pets?|companions?)\b/, n: /\b(pets?)\b/ },
  { id: "eggs-hatch", label: "Chocar ovos", d: /\b(hatch(ing)?|open eggs?)\b/ },
  { id: "luck-rolls", label: "Sorteio e raridade", d: /\b(rng|roll(s|ing)?|rarit(y|ies)|1 in \d+|luck|gacha|summon|spins?)\b/, n: /\b(rng|roll)\b/ },
  { id: "mutations", label: "Mutações e traços", d: /\b(mutations?|mutated|traits?|variants?|shiny|enchant(s|ments?)?)\b/ },
  { id: "trading", label: "Trocas entre jogadores", d: /\b(trad(e|es|ing))\b/, n: /\btrad(e|ing)\b/ },
  { id: "codes", promo: true, label: "Códigos de resgate", d: /\b(codes?|redeem)\b/ },
  { id: "daily", promo: true, label: "Recompensa diária", d: /\b(daily (rewards?|quests?|login|spins?|gifts?)|login streak|play ?time rewards?|free gifts?)\b/ },
  { id: "group-reward", promo: true, label: "Bônus por grupo ou like", d: /\b(join (the|our) (group|community)|group (members|rewards?|chest)|like (and|the game|for)|favou?rite (the game|for|and)|\d+k? likes)\b/ },
  { id: "offline", label: "Ganhos offline / AFK", d: /\b(offline (earnings|progress|rewards?|cash)|while (you re |you are )?(offline|afk|away)|afk)\b/, n: /\bafk\b/ },
  { id: "upgrades", label: "Árvore de melhorias", d: /\b(upgrades?|skill trees?|unlock (new|better|more))\b/ },
  { id: "worlds", label: "Mundos ou ilhas liberáveis", d: /\b(new (worlds?|islands?|areas?|zones?|maps?)|unlock (new )?(worlds?|islands?|areas?|zones?)|explore (new )?(worlds?|islands?|areas?))\b/ },
  { id: "base", label: "Base própria", d: /\b(your (own )?(base|plot|house|garden|castle|island|camp|shelter)|build (a |your )?(base|house|shelter))\b/ },
  { id: "stealing", label: "Roubo entre jogadores", d: /\b(steal(ing)?|rob (other|players)|raid (other|bases?))\b/, n: /\bsteal\b/ },
  { id: "pvp", label: "PvP", d: /\b(pvp|fight (other |against )?(players|friends|others)|battle (other )?players|duels?|1v1|kill (other )?players)\b/, n: /\b(pvp|battlegrounds?|duels?|1v1|rivals)\b/ },
  { id: "coop", label: "Cooperação", d: /\b(co ?op|with (your )?friends|team ?up|work together|together with|teamwork|squad)\b/, n: /\b(co ?op|2 player|duo)\b/ },
  { id: "bosses", label: "Chefes e raids", d: /\b(boss(es)?|raids?|world boss)\b/, n: /\b(boss|raid)\b/ },
  { id: "waves", label: "Ondas de inimigos", d: /\b(waves?|hordes?)\b/ },
  { id: "rounds", label: "Rodadas curtas", d: /\b(rounds?|each match|every match|intermission|lobby)\b/ },
  { id: "quests", label: "Missões", d: /\b(quests?|missions?|bount(y|ies))\b/ },
  { id: "crafting", label: "Fabricação", d: /\b(craft(ing)?|forge|recipes?|blueprints?)\b/ },
  { id: "leaderboard", label: "Ranking público", d: /\b(leader ?boards?|top players|global rank\w*)\b/ },
  { id: "ranked", label: "Modo ranqueado", d: /\b(ranked|elo|competitive)\b/ },
  { id: "characters", label: "Personagens com habilidades", d: /\b(characters?|abilit(y|ies)|movesets?|classes|powers)\b/ },
  { id: "story", label: "Capítulos e finais", d: /\b(chapters?|endings?|story ?(mode|line)?|lore|act \d)\b/, n: /\b(chapter|story|act \d)\b/ },
  { id: "chase", label: "Perseguição", d: /\b(chas(e|es|ed|ing)|run (away )?from|escape (from|the|before)|hunted)\b/, n: /\b(escape|run|chase)\b/ },
  { id: "customization", label: "Personalização", d: /\b(customi[sz]\w+|decorate|skins?|outfits?|cosmetics?)\b/ },
  { id: "voice", label: "Chat de voz", d: /\b(voice chat|proximity (voice|chat)|vc)\b/, n: /\b(vc|voice|mic up)\b/ },
  { id: "events", label: "Eventos ao vivo", d: /\b(limited( time)?|events?|admin abuse|seasonal|weather)\b/, n: /\b(event|admin abuse|limited)\b/ },
  { id: "weekly-updates", promo: true, label: "Promessa de atualização", d: /\b(updates? (every|weekly|each)|weekly updates?|new update|update \d|every (week|saturday|friday|sunday))\b/, n: /\b(update|upd|new)\b/ },
  { id: "permadeath", label: "Uma vida ou sem salvamento", d: /\b(one life|perma ?death|no checkpoints|hardcore)\b/ },
  { id: "premium", promo: true, label: "Benefício Premium", d: /\b(premium (players?|members?|benefits?|users?|gets?)|roblox premium|vip)\b/ },
  { id: "early-access", promo: true, label: "Alpha, beta ou teste", d: /\b(alpha|beta|early access|in development|wip|expect bugs)\b/, n: /\b(alpha|beta|testing|early access|wip)\b/ },
];

const genreById = new Map(GENRES.map((g) => [g.id, g]));
const themeById = new Map(THEMES.map((t) => [t.id, t]));
const mechanicById = new Map(MECHANICS.map((m) => [m.id, m]));

export function genreDef(id: string): GenreDef | undefined {
  return genreById.get(id);
}

export function familyOf(id: string): string {
  return genreById.get(id)?.parent ?? id;
}

export function childrenOf(id: string): GenreDef[] {
  return GENRES.filter((g) => g.parent === id);
}

export function tagLabel(id: string): string {
  return genreById.get(id)?.label ?? themeById.get(id)?.label ?? mechanicById.get(id)?.label ?? id;
}

export function isFamily(id: string): boolean {
  return genreById.get(id)?.parent === null;
}
