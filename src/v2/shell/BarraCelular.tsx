/* =====================================================================
   BARRA DE ABAS DO CELULAR (03/12, dono: "um ambiente para iPhone e Android que funcione bem…
   exatamente as mesmas funcionalidades do notebook, principalmente o chat").
   Embaixo da tela, no lugar do polegar: as 4 telas mais usadas do ambiente e o "Menu", que abre a
   gaveta com TODO o resto (a mesma barra lateral do computador, por cima do conteúdo). Os itens
   vêm prontos do shell (mesmo filtro de papel, mesmos ícones e contadores da barra lateral).
   Só existe na zona "gaveta" (≤760px); no computador não monta.
   ===================================================================== */
import { NavLink } from 'react-router-dom';
import type { ItemBarra } from './BarraAlfa';
import './celular.css';

const IcMenu = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);

export function BarraCelular({ itens, menuAberto, aoMenu }: { itens: ItemBarra[]; menuAberto: boolean; aoMenu: () => void }) {
  return (
    <nav className="cel-barra" aria-label="Atalhos do celular">
      {itens.map((i) => {
        const temBadge = !!i.badge && i.badge > 0;
        return (
          <NavLink key={i.slug} to={`/${i.slug}`} className={({ isActive }) => (isActive && !menuAberto ? 'cel-aba on' : 'cel-aba')} title={i.rotulo}>
            <span className="cel-ico">{i.icone}{temBadge && <span className="cel-badge num" aria-label={i.badgeTitulo}>{(i.badge ?? 0) > 99 ? '99+' : i.badge}</span>}</span>
            <span className="cel-tx">{i.rotulo}</span>
          </NavLink>
        );
      })}
      <button type="button" className={menuAberto ? 'cel-aba on' : 'cel-aba'} onClick={aoMenu} aria-controls="ba-barra" aria-expanded={menuAberto} title="Menu">
        <span className="cel-ico"><IcMenu /></span>
        <span className="cel-tx">Menu</span>
      </button>
    </nav>
  );
}

/** As abas do ambiente: os primeiros slugs preferidos que a pessoa vê; completa com os primeiros itens do menu. */
export function abasDoCelular(itens: ItemBarra[], preferidos: string[], max = 4): ItemBarra[] {
  const porSlug = new Map(itens.map((i) => [i.slug, i] as const));
  const escolhidos: ItemBarra[] = [];
  for (const s of preferidos) { const it = porSlug.get(s); if (it && !escolhidos.includes(it)) escolhidos.push(it); if (escolhidos.length >= max) return escolhidos; }
  for (const it of itens) { if (!escolhidos.includes(it)) escolhidos.push(it); if (escolhidos.length >= max) break; }
  return escolhidos;
}
