/** Palavras de ligação e de versão: não dizem nada sobre a ideia do jogo. */
const STOPWORDS = new Set(
  "a an the of in on to for and or with your my by at from is it be as vs i you me we us new update upd alpha beta game games roblox v1 v2 v3 de do da o e um uma el la los x2 2x release released testing test event season part chapter remastered remake official the".split(" "),
);

/** "eggs" e "egg", "anomalies" e "anomaly" são a mesma ideia. O resultado é só uma chave de agrupamento, não texto para mostrar. */
const singular = (word: string) => (word.length <= 3 ? word : word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word).replace(/(?<=\w{3})(y|ie)$/, "i");

/** Trechos do nome, da forma no singular para a forma escrita. */
export function ngrams(name: string): Map<string, string> {
  const tokens = name.split(" ").filter(Boolean).slice(0, 10);
  const grams = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    for (let n = 1; n <= 3 && i + n <= tokens.length; n++) {
      const slice = tokens.slice(i, i + n);
      if (slice.every((t) => STOPWORDS.has(t) || /^\d+$/.test(t) || t.length < 2)) continue;
      // Artigo solto na frente não ajuda; no fim ("steal a") faz parte do padrão, e "for animals" também.
      if (n > 1 && STOPWORDS.has(slice[0]!) && slice[0] !== "for") continue;
      // A limpeza do nome troca o apóstrofo por espaço: "don t steal" volta a ser "don't steal".
      grams.set(slice.map(singular).join(" "), slice.join(" ").replace(/(?<=\w) ([ts])(?= |$)/g, "'$1"));
    }
  }
  return grams;
}
