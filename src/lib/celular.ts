/* É um CELULAR? (03/12) — toque + lado menor da tela física ≤ 600px (invariante à rotação; o iPad fica de fora).
   Fonte única para a camada de dados (carga leve do inbox) e para a casca. Checagem no momento da chamada. */
export const ehCelular = (): boolean =>
  typeof window !== 'undefined'
  && window.matchMedia('(pointer: coarse)').matches
  && Math.min(window.screen.width, window.screen.height) <= 600;
