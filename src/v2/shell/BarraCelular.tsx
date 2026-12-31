/* =====================================================================
   BARRA DE ABAS DO CELULAR (03/12, dono: "um ambiente para iPhone e Android que funcione bem…
   exatamente as mesmas funcionalidades do notebook, principalmente o chat").
   Embaixo da tela, no lugar do polegar. 30/12 (dono): SÓ as três telas que a equipe usa —
   WhatsApp, Planilha de clientes e Ligações — sem aba de Menu (o resto abre no ☰ do topo).
   Os itens vêm prontos do shell (mesmo filtro de papel, mesmos ícones e contadores da barra lateral).
   Só existe na zona "gaveta" (≤760px); no computador não monta.
   ===================================================================== */
import { NavLink } from 'react-router-dom';
import type { ItemBarra } from './BarraAlfa';
import './celular.css';

export function BarraCelular({ itens }: { itens: ItemBarra[] }) {
  return (
    <nav className="cel-barra" aria-label="Atalhos do celular">
      {itens.map((i) => {
        const temBadge = !!i.badge && i.badge > 0;
        return (
          <NavLink key={i.slug} to={`/${i.slug}`} className={({ isActive }) => (isActive ? 'cel-aba on' : 'cel-aba')} title={i.rotulo}>
            <span className="cel-ico">{i.icone}{temBadge && <span className="cel-badge num" aria-label={i.badgeTitulo}>{(i.badge ?? 0) > 99 ? '99+' : i.badge}</span>}</span>
            <span className="cel-tx">{i.rotulo}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

/** As abas do ambiente: os primeiros slugs preferidos que a pessoa vê; completa com os primeiros itens do menu. */
export function abasDoCelular(itens: ItemBarra[], preferidos: string[], max = 3): ItemBarra[] {
  const porSlug = new Map(itens.map((i) => [i.slug, i] as const));
  const escolhidos: ItemBarra[] = [];
  for (const s of preferidos) { const it = porSlug.get(s); if (it && !escolhidos.includes(it)) escolhidos.push(it); if (escolhidos.length >= max) return escolhidos; }
  // 30/12 (dono: "só isso que precisa ter ali embaixo"): faltando uma tela preferida, a barra fica
  // menor — NÃO puxa outra tela para a vaga; o socorro só vale se nenhuma preferida existir
  if (escolhidos.length === 0) for (const it of itens) { escolhidos.push(it); if (escolhidos.length >= max) break; }
  return escolhidos;
}
