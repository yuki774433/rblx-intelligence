/**
 * Público a partir do qual uma estreia "vingou". Com 100, quase todo jogo da base passaria, porque
 * jogos sem público raramente são encontrados; 500 separa menos da metade deles.
 */
export const TRACTION_CCU = 500;

/** Peso de cada parte na nota de oportunidade de um gênero. */
export const OPPORTUNITY_WEIGHTS = { demand: 0.25, entry: 0.3, openness: 0.15, growth: 0.2, engagement: 0.1 } as const;
