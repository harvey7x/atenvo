/* Tela "Usuários" — só ADMIN (dono 28/09: "o administrador consegue ter a tela de
   configuração/adm para remover usuários, adicionar, alterar senha, excluir do sistema?").
   Adicionar · editar nome e login · senha (gerar temporária OU definir) · papel ·
   desativar/reativar (reversível) · EXCLUIR do sistema (definitivo, digitando o login;
   nunca a si mesmo nem o último admin). Mesma linguagem do Painel (painel.css, pn-*).
   Real: profiles + Edge Function reviza-admin. Demo: store local (usuarios.ts).
   AMBIENTES (11/11): a mesma tela vale para os dois ambientes — fica em Cobranças → Usuários e em
   Atendimento → Configurações → Usuários. Cada pessoa tem os ambientes que enxerga (data/modulos.ts). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BotaoPrimario, BotaoSec, CardVidro, DrawerV2, EstadoVazio, ModalV2 } from '../components';
import {
  bloqueioDesativar, bloqueioExclusao, loginValido, senhaFraca,
  useCriarUsuario, useDefinirAmbientes, useDefinirAreas, useDefinirAtivo, useDefinirPapel, useDefinirSenha, useEditarUsuario, useExcluirUsuario,
  useMeuId, useResetarSenha, useUsuarios, type UsuarioRow,
} from '../data/cobranca/usuarios';
import type { Papel } from '../data/cobranca/types';
import { temRecurso, temCadastroAtendimento } from '../data/config/recursos';
import { AMBIENTES, ROTULO_AMBIENTE, alternarAmbiente, ambientesCadastrados as ambientesDoPerfil, ambientesFixos, type Ambiente } from '../data/modulos';
import { AREAS, areasPossiveis, resumoAreas } from '../data/config/areas';
import { lerDesfazer, useDesfazerEstado } from '../data/desfazer';
import { AcoesNoTopo, MenuMais } from './comunicacao/MenuMais';
import './painel/painel.css';
import './usuarios-allana.css';

const PAPEL_ROTULO: Record<Papel, string> = { admin: 'Administrador', gestor: 'Gestor', comercial: 'Comercial', financeiro: 'Financeiro', cadastro: 'Cadastro', atendente: 'Atendente' };
// papéis por decisão do dono (11/09): comercial/financeiro/admin + cadastro; "gestor" só p/ exibir contas antigas
// + atendente (11/11): quem trabalha só no Atendimento
// o que esta instalação tem no servidor (config/recursos.ts): sem o Atendimento não há papel de atendente nem
// escolha de ambiente; sem as telas por pessoa não há a coluna nem o campo de telas
// (23/11) o Atendimento pode ser CADASTRADO antes de estar ligado (recurso "acessos"): papel, ambientes e equipes
const TEM_ATD = temCadastroAtendimento(), TEM_TELAS = temRecurso('telas');
const PAPEIS: Papel[] = TEM_ATD ? ['comercial', 'financeiro', 'cadastro', 'atendente', 'admin'] : ['comercial', 'financeiro', 'cadastro', 'admin'];
const PAPEL_DESC: Record<Papel, string> = {
  comercial: 'Painel com os clientes dele, Novos, Gestão, Calendário, Régua, Conversas, Números e Envios. Vê só a própria carteira.',
  financeiro: 'Painel geral, Novos, Financeiro, Gestão, Atendentes e Avisos. Confere pagamentos e aprova o ciclo.',
  cadastro: 'Novos, Gestão e Avisos. Acompanha reclamações, marca débito parado e aprova o ciclo — sem painel nem números.',
  atendente: 'Só o Atendimento: WhatsApp, Presenciais, Scripts, Kanban e as Ferramentas. Não vê as Cobranças.',
  admin: 'Vê e faz tudo nos dois ambientes, inclusive gerenciar os usuários.',
  gestor: 'Papel antigo — equivale a administrador sem a tela de usuários.',
};
const opcoesPapel = (atual?: Papel): Papel[] => (atual && !PAPEIS.includes(atual) ? [atual, ...PAPEIS] : PAPEIS);
const iniciais = (n: string) => (n || '?').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const desde = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', ''); };


/* ambientes da pessoa: chips Cobranças / Atendimento. Administrador e Atendente têm acesso fixo
   (chips travados, com o porquê na dica); os demais ligam/desligam (sempre fica pelo menos um). */
function Ambientes({ papel, modulos, aoMudar, travado, rotulo }: {
  papel: Papel; modulos: readonly Ambiente[] | null | undefined; aoMudar: (l: Ambiente[]) => void; travado?: string; rotulo: string;
}) {
  const fixos = ambientesFixos(papel);
  const atuais = ambientesDoPerfil(papel, modulos);
  const motivo = travado || (fixos ? (papel === 'admin' ? 'O administrador vê os dois ambientes.' : 'O atendente vê só o Atendimento.') : '');
  return (
    <span className="pn-us-amb" role="group" aria-label={rotulo}>
      {AMBIENTES.map((a) => {
        const on = atuais.includes(a);
        const unico = on && atuais.length === 1;
        return (
          <button key={a} type="button" className={on ? 'chip on' : 'chip'} aria-pressed={on} disabled={!!motivo || unico}
            title={motivo || (unico ? 'Pelo menos um ambiente fica marcado' : on ? `Tirar o acesso ao ${ROTULO_AMBIENTE[a]}` : `Dar acesso ao ${ROTULO_AMBIENTE[a]}`)}
            onClick={() => aoMudar(alternarAmbiente(atuais, a))}>
            {ROTULO_AMBIENTE[a]}
          </button>
        );
      })}
    </span>
  );
}

/* TELAS da pessoa (dono 22/11: "definir o que as pessoas vão poder fazer, quais áreas a pessoa vai
   poder acessar"). O papel é o teto; dentro dele, e dos ambientes dela, o administrador liga e
   desliga cada tela. Tudo marcado = sem restrição (grava null: as do papel, inclusive as que vierem). */
const TODAS_AS_TELAS = AREAS.map((a) => a.slug);
/** o que gravar: null quando nada foi tirado; senão só as marcadas que o papel alcança */
function telasParaGravar(papel: Papel, ambientes: readonly Ambiente[], marcadas: readonly string[]): string[] | null {
  if (papel === 'admin') return null;
  const possiveis = areasPossiveis(papel, ambientes).map((a) => a.slug);
  const ficam = possiveis.filter((sl) => marcadas.includes(sl));
  return ficam.length === possiveis.length ? null : ficam;
}
/* ------------------------------------------------------------------
   ACESSOS — versão profissional (dono 14/12: "no acessos eu preciso de algo bem mais profissional para que ele
   consiga editar, criar novos acessos… mais completo"). No desenho da Allana:
   · números no topo (pessoas, ativas, 1º acesso, administradores, desativadas);
   · filtro por situação, por papel e busca; a linha abre a FICHA da pessoa (gaveta à direita);
   · a ficha tem abas Acesso (papel, ambientes, telas por grupo + a prévia do menu que a pessoa vê),
     Perfil (nome e login) e Segurança (senha, desativar, excluir, ver o que fez);
   · criar em passos (Quem é → O que acessa → Senha → Revisar), com "copiar o acesso de outra pessoa".
   As mesmas regras e as mesmas chamadas de antes (nada mudou no servidor).
   ------------------------------------------------------------------ */
const COR_PAPEL: Record<Papel, string> = { admin: '#7C5CFF', gestor: '#7C5CFF', comercial: '#2F80ED', financeiro: '#1F9D61', cadastro: '#D9930B', atendente: '#E0568A' };

function SeloPapel({ papel }: { papel: Papel }) {
  return <span className="us-papel" style={{ ['--c' as string]: COR_PAPEL[papel] }}><i aria-hidden />{PAPEL_ROTULO[papel]}</span>;
}
function Avatar({ nome, papel, grande }: { nome: string; papel: Papel; grande?: boolean }) {
  return <span className={grande ? 'us-av grande' : 'us-av'} style={{ ['--c' as string]: COR_PAPEL[papel] }} aria-hidden>{iniciais(nome)}</span>;
}
function Chave({ on, aoMudar, rotulo, desabilitado }: { on: boolean; aoMudar: (v: boolean) => void; rotulo: string; desabilitado?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={rotulo} className={on ? 'us-chave on' : 'us-chave'} disabled={desabilitado} onClick={() => aoMudar(!on)}>
      <i aria-hidden />
    </button>
  );
}

/* TELAS da pessoa, por ambiente e por grupo do menu, com chave liga/desliga em cada tela e em cada grupo.
   O papel é o teto; dentro dele o administrador tira o que a pessoa não precisa ver. */
function Telas({ papel, ambientes, marcadas, aoMudar }: {
  papel: Papel; ambientes: readonly Ambiente[]; marcadas: readonly string[]; aoMudar: (l: string[]) => void;
}) {
  if (papel === 'admin') return <p className="us-nota">O administrador vê todas as telas dos dois ambientes e as Configurações.</p>;
  const possiveis = areasPossiveis(papel, ambientes);
  const liga = (slugs: string[], on: boolean) => aoMudar(on ? [...new Set([...marcadas, ...slugs])] : marcadas.filter((sl) => !slugs.includes(sl)));
  return (
    <div className="us-telas">
      {ambientes.map((amb) => {
        const doAmb = possiveis.filter((a) => a.ambiente === amb);
        if (!doAmb.length) return null;
        const grupos = [...new Set(doAmb.map((a) => a.grupo))];
        const n = doAmb.filter((a) => marcadas.includes(a.slug)).length;
        return (
          <section key={amb} className="us-telas-amb" aria-label={`Telas de ${ROTULO_AMBIENTE[amb]}`}>
            <header>
              <b>{ROTULO_AMBIENTE[amb]}</b>
              <span className="num">{n} de {doAmb.length}</span>
              <button type="button" className="us-link" onClick={() => liga(doAmb.map((a) => a.slug), n < doAmb.length)}>{n < doAmb.length ? 'Liberar todas' : 'Tirar todas'}</button>
            </header>
            {grupos.map((g) => {
              const doG = doAmb.filter((a) => a.grupo === g);
              const todasG = doG.every((a) => marcadas.includes(a.slug));
              return (
                <div key={g} className="us-telas-grupo">
                  <div className="us-telas-g-cab"><span>{g}</span><Chave on={todasG} rotulo={`Todas as telas de ${g}`} aoMudar={(v) => liga(doG.map((a) => a.slug), v)} /></div>
                  {doG.map((a) => (
                    <label key={a.slug} className={marcadas.includes(a.slug) ? 'us-tela on' : 'us-tela'}>
                      <span>{a.rotulo}</span>
                      <Chave on={marcadas.includes(a.slug)} rotulo={a.rotulo} aoMudar={(v) => liga([a.slug], v)} />
                    </label>
                  ))}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

/** como fica o menu da pessoa: as telas que ela vai ver, no mesmo jeito da barra lateral */
function PreviaMenu({ papel, ambientes, areas, nome }: { papel: Papel; ambientes: readonly Ambiente[]; areas: string[] | null; nome: string }) {
  const possiveis = papel === 'admin' ? AREAS.filter((a) => ambientes.includes(a.ambiente)) : areasPossiveis(papel, ambientes);
  const vis = possiveis.filter((a) => !areas || areas.includes(a.slug));
  return (
    <div className="us-previa">
      <div className="us-previa-cab"><span>Como fica o menu {nome ? `de ${nome.split(' ')[0]}` : 'da pessoa'}</span><b className="num">{vis.length} {vis.length === 1 ? 'tela' : 'telas'}</b></div>
      <div className="us-previa-barra">
        {ambientes.map((amb) => {
          const doAmb = vis.filter((a) => a.ambiente === amb);
          if (!doAmb.length) return null;
          return (
            <div key={amb} className="us-previa-amb">
              <small>{ROTULO_AMBIENTE[amb]}</small>
              {doAmb.map((a, i) => <span key={a.slug} style={{ animationDelay: `${i * 0.025}s` }}><i aria-hidden />{a.rotulo}</span>)}
            </div>
          );
        })}
        {papel === 'admin' && <div className="us-previa-amb"><small>Sistema</small><span><i aria-hidden />Configurações</span></div>}
        {!vis.length && papel !== 'admin' && <p className="us-nota">Nenhuma tela: a pessoa entra e não vê nada.</p>}
      </div>
    </div>
  );
}

/** papel em cartões (com a cor de cada um) */
function EscolhaPapel({ papeis, valor, aoMudar }: { papeis: Papel[]; valor: Papel; aoMudar: (p: Papel) => void }) {
  return (
    <div className="us-papeis-esc" role="radiogroup" aria-label="Papel">
      {papeis.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={valor === p} className={valor === p ? 'on' : undefined} style={{ ['--c' as string]: COR_PAPEL[p] }} onClick={() => aoMudar(p)}>
          <span className="us-papeis-esc-t"><i aria-hidden />{PAPEL_ROTULO[p]}</span>
          <span className="us-papeis-esc-d">{PAPEL_DESC[p]}</span>
        </button>
      ))}
    </div>
  );
}

type Janela =
  | { tipo: 'novo' }
  | { tipo: 'ficha'; u: UsuarioRow; aba?: AbaFicha }
  | { tipo: 'senha'; u: UsuarioRow }
  | { tipo: 'excluir'; u: UsuarioRow };
type AbaFicha = 'acesso' | 'perfil' | 'seguranca';

export function AbaUsuarios({ gestor }: { demo: boolean; gestor: boolean }) {
  const admin = gestor; // só admin chega aqui (menu/rota gated); prop reaproveitada
  const q = useUsuarios(admin);
  const eu = useMeuId().data ?? null;
  const criar = useCriarUsuario();
  const resetar = useResetarSenha();
  const definirSenha = useDefinirSenha();
  const editar = useEditarUsuario();
  const excluir = useExcluirUsuario();
  const setAtivo = useDefinirAtivo();
  const setPapel = useDefinirPapel();
  const setAmbientes = useDefinirAmbientes();
  const setAreas = useDefinirAreas();
  const navigate = useNavigate();

  const [aviso, setAvisoSt] = useState<{ texto: string; tom: 'ok' | 'erro' } | null>(null);
  // a faixa verde descreve a ÚLTIMA ação; se ela for desfeita (Desfazer do topo), a faixa sai
  const acaoDoAviso = useRef<number | null>(null);
  const slotDesfazer = useDesfazerEstado();
  useEffect(() => {
    if (acaoDoAviso.current != null && slotDesfazer?.quando !== acaoDoAviso.current) { acaoDoAviso.current = null; setAvisoSt(null); }
  }, [slotDesfazer]);
  const ok = (texto: string) => { setAvisoSt({ texto, tom: 'ok' }); acaoDoAviso.current = lerDesfazer()?.quando ?? null; };
  const falha = (e: unknown) => setAvisoSt({ texto: (e as Error)?.message || String(e), tom: 'erro' });
  const [senhaMostrar, setSenhaMostrar] = useState<{ quem: string; senha: string; troca: boolean } | null>(null);
  const [janela, setJanela] = useState<Janela | null>(null);
  const [filtro, setFiltro] = useState<'todos' | 'ativos' | 'inativos' | 'primeiro'>('todos');
  const [fPapel, setFPapel] = useState<Papel | 'todos'>('todos');
  const [busca, setBusca] = useState('');

  const usuarios = useMemo(() => q.data ?? [], [q.data]);
  const ativos = usuarios.filter((u) => u.ativo).length;
  const primeiroAcesso = usuarios.filter((u) => u.ativo && u.deve_trocar_senha).length;
  const admins = usuarios.filter((u) => u.ativo && (u.papel === 'admin' || u.papel === 'gestor')).length;
  const bq = busca.trim().toLowerCase();
  const lista = useMemo(() => usuarios
    .filter((u) => (filtro === 'todos' || (filtro === 'ativos' ? u.ativo : filtro === 'inativos' ? !u.ativo : u.ativo && u.deve_trocar_senha)))
    .filter((u) => fPapel === 'todos' || u.papel === fPapel)
    .filter((u) => !bq || u.nome.toLowerCase().includes(bq) || u.usuario.toLowerCase().includes(bq))
    .sort((a, b) => Number(b.ativo) - Number(a.ativo) || PAPEIS.indexOf(a.papel) - PAPEIS.indexOf(b.papel) || a.nome.localeCompare(b.nome, 'pt-BR')),
  [usuarios, filtro, fPapel, bq]);
  const papeisComGente = PAPEIS.filter((p) => usuarios.some((u) => u.papel === p));

  if (!admin) return <CardVidro spot><div className="fin-vazio">Área restrita aos administradores.</div></CardVidro>;

  const alternarAtivo = (u: UsuarioRow) => {
    const b = bloqueioDesativar(u, usuarios, eu); if (b) { falha(new Error(b)); return; }
    setAtivo.mutate({ id: u.id, ativo: !u.ativo }, {
      onSuccess: () => { setJanela(null); ok(u.ativo ? `${u.nome} não entra mais no sistema (é possível reativar a qualquer momento).` : `${u.nome} voltou a ter acesso.`); },
      onError: falha,
    });
  };
  const salvarFicha = async (u: UsuarioRow, a: { nome?: string; usuario?: string; papel?: Papel; modulos?: Ambiente[]; areas?: string[] | null }) => {
    try {
      if (a.nome !== undefined || a.usuario !== undefined) await editar.mutateAsync({ id: u.id, ...(a.nome !== undefined ? { nome: a.nome } : {}), ...(a.usuario !== undefined ? { usuario: a.usuario } : {}) });
      if (a.papel) await setPapel.mutateAsync({ id: u.id, papel: a.papel });
      if (a.modulos) await setAmbientes.mutateAsync({ id: u.id, modulos: a.modulos });
      if (a.areas !== undefined) await setAreas.mutateAsync({ id: u.id, areas: a.areas });
      setJanela(null);
      const nome = a.nome ?? u.nome;
      ok([
        a.usuario ? `o login de ${nome} agora é "${loginValido(a.usuario)}"` : '',
        a.papel ? `${nome} agora é ${PAPEL_ROTULO[a.papel]}` : '',
        a.modulos ? `entra em: ${a.modulos.map((x) => ROTULO_AMBIENTE[x]).join(' e ')}` : '',
        a.areas !== undefined ? (a.areas ? `vê ${a.areas.length} tela${a.areas.length === 1 ? '' : 's'}` : 'vê todas as telas do papel') : '',
      ].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase()) || 'Dados salvos.');
    } catch (e) { falha(e); }
  };

  return (
    <div className="pn us-pg">
      <AcoesNoTopo>
        <BotaoPrimario onClick={() => setJanela({ tipo: 'novo' })}>＋ Novo acesso</BotaoPrimario>
      </AcoesNoTopo>

      {aviso && <div className={`gs-aviso ${aviso.tom}`} role={aviso.tom === 'erro' ? 'alert' : 'status'}><span>{aviso.texto}</span><button type="button" className="gs-aviso-x" onClick={() => setAvisoSt(null)} aria-label="Fechar">×</button></div>}

      {/* senha gerada/definida: aparece UMA vez */}
      {senhaMostrar && (
        <div className="us-senha-pronta sobe" role="status">
          <span className="us-senha-ic" aria-hidden><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="10" rx="2.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg></span>
          <div className="us-senha-tx">
            <b>Senha de {senhaMostrar.quem}</b>
            <span>Copie e entregue agora: ela <b>não aparece de novo</b>.{senhaMostrar.troca ? ' No primeiro acesso, a pessoa troca por uma senha própria.' : ''}</span>
          </div>
          <code className="num">{senhaMostrar.senha}</code>
          <BotaoSec mini onClick={() => { void navigator.clipboard?.writeText(senhaMostrar.senha); ok('Senha copiada.'); }}>Copiar</BotaoSec>
          <BotaoSec mini onClick={() => setSenhaMostrar(null)}>Fechar</BotaoSec>
        </div>
      )}

      <div className="us-kpis sobe">
        {([
          ['todos', 'Pessoas', usuarios.length, 'cadastradas'],
          ['ativos', 'Com acesso', ativos, 'entram no sistema'],
          ['primeiro', '1º acesso', primeiroAcesso, 'ainda não trocaram a senha'],
          [null, 'Administradores', admins, 'veem e fazem tudo'],
          ['inativos', 'Desativadas', usuarios.length - ativos, 'sem acesso agora'],
        ] as const).map(([f, rot, n, sub]) => f ? (
          <button key={rot} type="button" className={filtro === f ? 'us-kpi on' : 'us-kpi'} onClick={() => setFiltro(f)} aria-pressed={filtro === f}>
            <span>{rot}</span><b className="num">{n}</b><small>{sub}</small>
          </button>
        ) : (
          <div key={rot} className="us-kpi"><span>{rot}</span><b className="num">{n}</b><small>{sub}</small></div>
        ))}
      </div>

      <CardVidro spot className="pn-card us-lista sobe" style={{ animationDelay: '.05s' }}>
        <div className="us-barra">
          <div className="us-chips" role="group" aria-label="Filtrar por papel">
            <button type="button" className={fPapel === 'todos' ? 'on' : undefined} onClick={() => setFPapel('todos')}>Todos os papéis</button>
            {papeisComGente.map((p) => (
              <button key={p} type="button" className={fPapel === p ? 'on' : undefined} style={{ ['--c' as string]: COR_PAPEL[p] }} onClick={() => setFPapel(fPapel === p ? 'todos' : p)}>
                <i aria-hidden />{PAPEL_ROTULO[p]}<span className="num">{usuarios.filter((u) => u.papel === p).length}</span>
              </button>
            ))}
          </div>
          <label className="us-busca">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" placeholder="Buscar nome ou login…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar usuário" />
          </label>
        </div>
        {q.isLoading ? <p className="pn-vazio">Carregando…</p> : q.isError ? <p className="pn-vazio">Não foi possível carregar os usuários.</p> : lista.length === 0 ? (
          usuarios.length === 0
            ? <EstadoVazio titulo="Nenhum usuário" descricao="Crie o primeiro acesso para a equipe entrar no sistema." acao={{ rotulo: '＋ Novo acesso', onClick: () => setJanela({ tipo: 'novo' }) }} />
            : <p className="pn-vazio">Ninguém com esse filtro.</p>
        ) : (
          <div className="pn-mapa-rolo">
            <table className="us-tab">
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col">Papel</th>
                  {TEM_ATD && <th scope="col">Ambientes</th>}
                  {TEM_TELAS && <th scope="col">Telas</th>}
                  <th scope="col">Situação</th>
                  <th scope="col"><span className="pn-vh">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {lista.map((u, k) => {
                  const souEu = u.id === eu;
                  const bDes = bloqueioDesativar(u, usuarios, eu);
                  const bExc = bloqueioExclusao(u, usuarios, eu);
                  const amb = ambientesDoPerfil(u.papel, u.modulos);
                  const r = resumoAreas(u.papel, amb, u.areas);
                  const possiveis = u.papel === 'admin' ? 0 : areasPossiveis(u.papel, amb).length;
                  const n = u.papel === 'admin' ? 1 : u.areas ? areasPossiveis(u.papel, amb).filter((a) => u.areas!.includes(a.slug)).length : possiveis;
                  return (
                    <tr key={u.id} className={u.ativo ? undefined : 'inativo'} style={{ animationDelay: `${Math.min(k, 10) * 0.025}s` }}
                      onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a')) setJanela({ tipo: 'ficha', u }); }}>
                      <td>
                        <span className="us-pessoa">
                          <Avatar nome={u.nome || u.usuario} papel={u.papel} />
                          <span><b>{u.nome || '—'}{souEu && <em className="us-voce">você</em>}</b><small className="num">{u.usuario} · desde {desde(u.created_at)}</small></span>
                        </span>
                      </td>
                      <td><SeloPapel papel={u.papel} /></td>
                      {TEM_ATD && <td><span className="us-ambs">{amb.map((a) => <span key={a}>{ROTULO_AMBIENTE[a]}</span>)}</span></td>}
                      {TEM_TELAS && <td>
                        <span className={r.restrito ? 'us-telas-tx restrito' : 'us-telas-tx'}>{r.texto}
                          {u.papel !== 'admin' && possiveis > 0 && <i className="us-barrinha" aria-hidden><i style={{ width: `${(n / possiveis) * 100}%` }} /></i>}
                        </span>
                      </td>}
                      <td>
                        <span className={`us-sit ${!u.ativo ? 'off' : u.deve_trocar_senha ? 'pend' : 'ok'}`}><i aria-hidden />{!u.ativo ? 'Desativado' : u.deve_trocar_senha ? '1º acesso pendente' : 'Ativo'}</span>
                      </td>
                      <td className="us-acoes-td">
                        <span className="us-acoes">
                          <BotaoSec mini onClick={() => setJanela({ tipo: 'ficha', u })}>Abrir ficha</BotaoSec>
                          <MenuMais rotulo={`Mais ações para ${u.nome}`} itens={[
                            { rotulo: 'Editar acesso', onClick: () => setJanela({ tipo: 'ficha', u, aba: 'acesso' }) },
                            { rotulo: 'Alterar senha', onClick: () => setJanela({ tipo: 'senha', u }) },
                            { rotulo: 'Ver o que fez', onClick: () => navigate(`/config/registros?pessoa=${encodeURIComponent(u.nome)}`), dica: 'Abre os Registros só com as ações desta pessoa' },
                            { rotulo: u.ativo ? 'Desativar acesso' : 'Reativar acesso', onClick: () => alternarAtivo(u), desabilitado: !!bDes || setAtivo.isPending, dica: bDes || (u.ativo ? 'Tira o acesso; é possível reativar depois' : 'Devolve o acesso') },
                            'sep',
                            { rotulo: 'Excluir do sistema', perigo: true, onClick: () => setJanela({ tipo: 'excluir', u }), desabilitado: !!bExc, dica: bExc || 'Definitivo: pede confirmação' },
                          ]} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardVidro>

      {/* papéis: o que cada um vê (referência rápida) — clicar filtra a lista */}
      <div className="us-papeis-ref sobe" style={{ animationDelay: '.1s' }}>
        <div className="us-papeis-ref-cab"><h3>O que cada papel pode fazer</h3><p>O papel é o teto do acesso; na ficha de cada pessoa você ainda tira as telas que ela não precisa.</p></div>
        <div className="us-papeis-ref-grade">
          {PAPEIS.map((p) => (
            <button key={p} type="button" className="us-papel-card" style={{ ['--c' as string]: COR_PAPEL[p] }} onClick={() => setFPapel(fPapel === p ? 'todos' : p)} aria-pressed={fPapel === p}>
              <span className="us-papel-card-t"><SeloPapel papel={p} /><b className="num">{usuarios.filter((u) => u.papel === p && u.ativo).length}</b></span>
              <span className="us-papel-card-d">{PAPEL_DESC[p]}</span>
            </button>
          ))}
        </div>
      </div>

      {janela?.tipo === 'novo' && (
        <NovoAcesso usuarios={usuarios} ocupado={criar.isPending} aoFechar={() => setJanela(null)}
          aoCriar={(a) => criar.mutate(a, {
            onSuccess: (r) => { setJanela(null); setSenhaMostrar({ quem: r.usuario ?? a.usuario, senha: r.senha ?? a.senha ?? '', troca: a.senha ? a.exigirTroca !== false : true }); ok(`Acesso de "${r.usuario ?? a.usuario}" criado.`); },
            onError: falha,
          })} />
      )}
      {janela?.tipo === 'ficha' && (
        <FichaUsuario u={janela.u} abaInicial={janela.aba} souEu={janela.u.id === eu}
          ultimoAdmin={janela.u.papel === 'admin' && !usuarios.some((x) => x.id !== janela.u.id && x.papel === 'admin' && x.ativo)}
          bloqueioDesativar={bloqueioDesativar(janela.u, usuarios, eu)} bloqueioExcluir={bloqueioExclusao(janela.u, usuarios, eu)}
          ocupado={editar.isPending || setPapel.isPending || setAmbientes.isPending || setAreas.isPending || setAtivo.isPending}
          aoFechar={() => setJanela(null)}
          aoSalvar={(a) => void salvarFicha(janela.u, a)}
          aoSenha={() => setJanela({ tipo: 'senha', u: janela.u })}
          aoAtivo={() => alternarAtivo(janela.u)}
          aoExcluir={() => setJanela({ tipo: 'excluir', u: janela.u })}
          aoRegistros={() => navigate(`/config/registros?pessoa=${encodeURIComponent(janela.u.nome)}`)} />
      )}
      {janela?.tipo === 'senha' && (
        <JanelaSenha u={janela.u} ocupado={resetar.isPending || definirSenha.isPending} aoFechar={() => setJanela(null)}
          aoGerar={() => resetar.mutate(janela.u.id, {
            onSuccess: (r) => { setJanela(null); setSenhaMostrar({ quem: janela.u.usuario, senha: r.senha ?? '', troca: true }); ok(`Senha de "${janela.u.usuario}" redefinida.`); },
            onError: falha,
          })}
          aoDefinir={(senha, exigirTroca) => definirSenha.mutate({ id: janela.u.id, senha, exigirTroca }, {
            onSuccess: () => { setJanela(null); ok(`Senha de "${janela.u.usuario}" alterada${exigirTroca ? ' — troca obrigatória no próximo acesso' : ''}.`); },
            onError: falha,
          })} />
      )}
      {janela?.tipo === 'excluir' && (
        <JanelaExcluir u={janela.u} bloqueio={bloqueioExclusao(janela.u, usuarios, eu)} ocupado={excluir.isPending} aoFechar={() => setJanela(null)}
          aoExcluir={(confirmar) => excluir.mutate({ id: janela.u.id, confirmar }, {
            onSuccess: () => { setJanela(null); ok(`${janela.u.nome} foi excluído do sistema.`); },
            onError: falha,
          })} />
      )}
    </div>
  );
}

/* ---------------- a FICHA da pessoa (gaveta à direita) ---------------- */
function FichaUsuario({ u, abaInicial, souEu, ultimoAdmin, bloqueioDesativar: bDes, bloqueioExcluir: bExc, ocupado, aoSalvar, aoFechar, aoSenha, aoAtivo, aoExcluir, aoRegistros }: {
  u: UsuarioRow; abaInicial?: AbaFicha; souEu: boolean; ultimoAdmin: boolean; bloqueioDesativar: string; bloqueioExcluir: string; ocupado: boolean;
  aoSalvar: (a: { nome?: string; usuario?: string; papel?: Papel; modulos?: Ambiente[]; areas?: string[] | null }) => void;
  aoFechar: () => void; aoSenha: () => void; aoAtivo: () => void; aoExcluir: () => void; aoRegistros: () => void;
}) {
  const [aba, setAba] = useState<AbaFicha>(abaInicial ?? 'acesso');
  const [telas, setTelas] = useState<string[]>(() => u.areas ?? TODAS_AS_TELAS);
  const [nome, setNome] = useState(u.nome);
  const [login, setLogin] = useState(u.usuario);
  const [papel, setPapel] = useState<Papel>(u.papel);
  const [ambientes, setAmbientes] = useState<Ambiente[]>(() => ambientesDoPerfil(u.papel, u.modulos));
  const mudouNome = nome.trim() !== u.nome;
  const mudouLogin = loginValido(login) !== u.usuario;
  const mudouPapel = papel !== u.papel;
  const ambFinal = ambientesDoPerfil(papel, ambientes);
  const ambAtual = ambientesDoPerfil(u.papel, u.modulos);
  const mudouAmb = !ambientesFixos(papel) && (ambFinal.length !== ambAtual.length || ambFinal.some((a) => !ambAtual.includes(a)));
  const bloqueioPapel = mudouPapel && ultimoAdmin && papel !== 'admin' ? 'É o último administrador ativo: o papel não pode mudar.' : '';
  const areasFinal = telasParaGravar(papel, ambFinal, telas);
  const areasAtual = telasParaGravar(u.papel, ambAtual, u.areas ?? TODAS_AS_TELAS);
  const mudouTelas = JSON.stringify(areasFinal) !== JSON.stringify(areasAtual);
  const semTela = !!areasFinal && areasFinal.length === 0;
  const mudou = mudouNome || mudouLogin || mudouPapel || mudouAmb || mudouTelas;
  const pode = !!nome.trim() && !!loginValido(login) && mudou && !bloqueioPapel && !semTela;
  const desfazer = () => { setNome(u.nome); setLogin(u.usuario); setPapel(u.papel); setAmbientes(ambientesDoPerfil(u.papel, u.modulos)); setTelas(u.areas ?? TODAS_AS_TELAS); };
  const salvar = () => aoSalvar({
    ...(mudouNome ? { nome: nome.trim() } : {}), ...(mudouLogin ? { usuario: loginValido(login) } : {}),
    ...(mudouPapel ? { papel } : {}), ...(mudouAmb ? { modulos: ambFinal } : {}), ...(mudouTelas ? { areas: areasFinal } : {}),
  });
  const trocarPapel = (p: Papel) => { setPapel(p); if (p !== papel) setTelas(TODAS_AS_TELAS); };
  const trocarAmbientes = (l: Ambiente[]) => {
    const novos = l.filter((a) => !ambFinal.includes(a));
    setAmbientes(l);
    if (novos.length) setTelas((t) => [...new Set([...t, ...AREAS.filter((a) => novos.includes(a.ambiente)).map((a) => a.slug)])]);
  };
  const ABAS: [AbaFicha, string][] = [['acesso', 'Acesso'], ['perfil', 'Perfil'], ['seguranca', 'Segurança']];
  return (
    <DrawerV2 aberto aoFechar={aoFechar} largura={640} className="us-gaveta">
      <header className="us-g-cab">
        <Avatar nome={nome || u.usuario} papel={papel} grande />
        <div className="us-g-quem">
          <b>{u.nome || u.usuario}{souEu && <em className="us-voce">você</em>}</b>
          <small className="num">login {u.usuario} · desde {desde(u.created_at)}</small>
          <span className="us-g-selos"><SeloPapel papel={u.papel} /><span className={`us-sit ${!u.ativo ? 'off' : u.deve_trocar_senha ? 'pend' : 'ok'}`}><i aria-hidden />{!u.ativo ? 'Desativado' : u.deve_trocar_senha ? '1º acesso pendente' : 'Ativo'}</span></span>
        </div>
        <button type="button" className="us-g-x" onClick={aoFechar} aria-label="Fechar">×</button>
      </header>
      <nav className="us-g-abas" role="tablist">
        {ABAS.map(([id, rot]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'on' : undefined} onClick={() => setAba(id)}>{rot}</button>
        ))}
      </nav>
      <div className="us-g-corpo">
        {aba === 'acesso' && (<>
          <section className="us-g-sec">
            <h4>Papel</h4>
            <p className="us-nota">O papel é o teto: define até onde a pessoa pode ir.</p>
            {souEu ? <p className="us-nota">Você não pode mudar o seu próprio papel ({PAPEL_ROTULO[u.papel]}).</p> : <EscolhaPapel papeis={opcoesPapel(u.papel)} valor={papel} aoMudar={trocarPapel} />}
            {mudouPapel && !bloqueioPapel && <p className="us-alerta">Ao salvar, o acesso muda na hora: {u.nome} passa de {PAPEL_ROTULO[u.papel]} para {PAPEL_ROTULO[papel]}.</p>}
            {bloqueioPapel && <p className="us-erro">{bloqueioPapel}</p>}
          </section>
          {TEM_ATD && <section className="us-g-sec">
            <h4>Ambientes</h4>
            <Ambientes papel={papel} modulos={ambientes} aoMudar={trocarAmbientes} rotulo={`Ambientes de ${u.nome}`}
              travado={souEu && !ambientesFixos(papel) ? 'Você não pode mudar os seus próprios ambientes' : undefined} />
            <p className="us-nota">{ambientesFixos(papel) ? (papel === 'admin' ? 'O administrador entra nos dois: Cobranças e Atendimento.' : 'O atendente entra só no Atendimento.') : 'Onde a pessoa trabalha: Cobranças, Atendimento ou os dois.'}</p>
          </section>}
          {TEM_TELAS && <section className="us-g-sec">
            <h4>Telas liberadas</h4>
            <Telas papel={papel} ambientes={ambFinal} marcadas={telas} aoMudar={setTelas} />
            {semTela && <p className="us-erro">Libere pelo menos uma tela: sem nenhuma, a pessoa entra e não vê nada.</p>}
          </section>}
          <PreviaMenu papel={papel} ambientes={ambFinal} areas={areasFinal} nome={nome} />
        </>)}
        {aba === 'perfil' && (
          <section className="us-g-sec">
            <h4>Dados da pessoa</h4>
            <div className="pn-us-campo"><label htmlFor="ed-nome">Nome</label><input id="ed-nome" className="inp" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
            <div className="pn-us-campo"><label htmlFor="ed-login">Login</label><input id="ed-login" className="inp" value={login} onChange={(e) => setLogin(loginValido(e.target.value))} />
              <span className="pn-us-dica">{mudouLogin ? `A pessoa passa a entrar com "${loginValido(login)}". A senha não muda.` : 'Usado para entrar no sistema: letras, números, ponto e hífen.'}</span></div>
            {u.papel === 'comercial' && mudouNome && <p className="us-alerta">Os clientes ficam ligados ao nome do comercial. Ao mudar o nome, confira o campo Comercial dos clientes na Gestão para que ele continue vendo a carteira.</p>}
          </section>
        )}
        {aba === 'seguranca' && (
          <section className="us-g-sec">
            <h4>Segurança e acesso</h4>
            <div className="us-seg">
              <div className="us-seg-it">
                <div><b>Senha</b><small>{u.deve_trocar_senha ? 'Temporária: a pessoa ainda não trocou.' : 'A pessoa já usa uma senha própria.'}</small></div>
                <BotaoSec mini onClick={aoSenha}>Alterar senha</BotaoSec>
              </div>
              <div className="us-seg-it">
                <div><b>O que a pessoa fez</b><small>Todas as ações dela nos Registros.</small></div>
                <BotaoSec mini onClick={aoRegistros}>Ver registros</BotaoSec>
              </div>
              <div className="us-seg-it">
                <div><b>{u.ativo ? 'Desativar acesso' : 'Reativar acesso'}</b><small>{bDes || (u.ativo ? 'Tira o acesso agora. Dá para reativar depois, sem perder nada.' : 'Devolve o acesso com o mesmo papel e as mesmas telas.')}</small></div>
                <BotaoSec mini onClick={aoAtivo} disabled={!!bDes || ocupado}>{u.ativo ? 'Desativar' : 'Reativar'}</BotaoSec>
              </div>
              <div className="us-seg-it perigo">
                <div><b>Excluir do sistema</b><small>{bExc || 'Definitivo. Clientes, pagamentos e registros continuam.'}</small></div>
                <button type="button" className="p-btn btn-perigo btn-mini" onClick={aoExcluir} disabled={!!bExc}>Excluir</button>
              </div>
            </div>
          </section>
        )}
      </div>
      {aba !== 'seguranca' && (
        <footer className={mudou ? 'us-g-pe sujo' : 'us-g-pe'}>
          <span>{mudou ? 'Mudanças ainda não salvas' : 'Nada mudou'}</span>
          {mudou && <BotaoSec onClick={desfazer} disabled={ocupado}>Desfazer</BotaoSec>}
          <BotaoPrimario disabled={!pode || ocupado} onClick={salvar}>{ocupado ? 'Salvando…' : mudouPapel ? 'Salvar e trocar o papel' : 'Salvar'}</BotaoPrimario>
        </footer>
      )}
    </DrawerV2>
  );
}

/* ---------------- NOVO ACESSO em passos ---------------- */
function NovoAcesso({ usuarios, ocupado, aoCriar, aoFechar }: {
  usuarios: UsuarioRow[]; ocupado: boolean; aoFechar: () => void;
  aoCriar: (a: { nome: string; usuario: string; papel: Papel; senha?: string; exigirTroca?: boolean; modulos?: Ambiente[]; areas?: string[] | null }) => void;
}) {
  const [passo, setPasso] = useState(0);
  const [telas, setTelas] = useState<string[]>(TODAS_AS_TELAS);
  const [nome, setNome] = useState('');
  const [usuario, setUsuario] = useState('');
  const [tocouLogin, setTocouLogin] = useState(false);
  const [papel, setPapel] = useState<Papel>('comercial');
  const [ambientes, setAmbientes] = useState<Ambiente[]>(['cobrancas']);
  const [modo, setModo] = useState<'gerar' | 'definir'>('gerar');
  const [senha, setSenha] = useState('');
  const [troca, setTroca] = useState(true);
  const [copiaDe, setCopiaDe] = useState('');
  const loginSug = (n: string) => loginValido(n.normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/)[0] ?? '');
  const login = tocouLogin ? usuario : loginSug(nome);
  const loginEmUso = !!login && usuarios.some((x) => x.usuario.toLowerCase() === login.toLowerCase());
  const ambNovo = ambientesDoPerfil(papel, ambientes);
  const areasNovo = telasParaGravar(papel, ambNovo, telas);
  const semTela = !!areasNovo && areasNovo.length === 0;
  const copiar = (id: string) => {
    setCopiaDe(id);
    const o = usuarios.find((x) => x.id === id); if (!o) return;
    setPapel(o.papel === 'gestor' ? 'admin' : o.papel); setAmbientes(ambientesDoPerfil(o.papel, o.modulos)); setTelas(o.areas ?? TODAS_AS_TELAS);
  };
  const PASSOS = ['Quem é', 'O que acessa', 'Senha', 'Revisar'];
  const okPasso = [
    !!nome.trim() && !!loginValido(login) && !loginEmUso,
    !semTela,
    modo === 'gerar' || !senhaFraca(senha),
    true,
  ];
  const criarAgora = () => aoCriar({ nome: nome.trim(), usuario: loginValido(login), papel, modulos: ambNovo, areas: areasNovo, ...(modo === 'definir' ? { senha, exigirTroca: troca } : {}) });
  const r = resumoAreas(papel, ambNovo, areasNovo);
  return (
    <DrawerV2 aberto aoFechar={aoFechar} largura={640} className="us-gaveta">
      <header className="us-g-cab">
        <Avatar nome={nome || '+'} papel={papel} grande />
        <div className="us-g-quem">
          <b>{nome.trim() || 'Novo acesso'}</b>
          <small className="num">{login ? `login ${login}` : 'Preencha o nome para sugerir o login'}</small>
          <span className="us-g-selos"><SeloPapel papel={papel} /></span>
        </div>
        <button type="button" className="us-g-x" onClick={aoFechar} aria-label="Fechar">×</button>
      </header>
      <ol className="us-passos" aria-label="Passos">
        {PASSOS.map((p, i) => (
          <li key={p} className={i === passo ? 'on' : i < passo ? 'feito' : undefined}>
            <button type="button" disabled={i > passo && !okPasso.slice(0, i).every(Boolean)} onClick={() => setPasso(i)}>
              <span className="num">{i < passo ? '✓' : i + 1}</span>{p}
            </button>
          </li>
        ))}
      </ol>
      <div className="us-g-corpo">
        {passo === 0 && (
          <section className="us-g-sec">
            <h4>Quem é a pessoa</h4>
            <div className="pn-us-duas">
              <div className="pn-us-campo"><label htmlFor="us-nome">Nome</label><input id="us-nome" className="inp" value={nome} placeholder="Nome da pessoa" onChange={(e) => setNome(e.target.value)} autoFocus /></div>
              <div className="pn-us-campo"><label htmlFor="us-login">Login</label><input id="us-login" className="inp" value={login} placeholder="ex.: joana" onChange={(e) => { setTocouLogin(true); setUsuario(loginValido(e.target.value)); }} />
                {loginEmUso ? <span className="pn-us-erro">Esse login já existe. Escolha outro.</span> : <span className="pn-us-dica">letras, números, ponto e hífen</span>}</div>
            </div>
            {usuarios.length > 0 && (
              <div className="pn-us-campo">
                <label htmlFor="us-copia">Copiar o acesso de outra pessoa <span className="us-opc">(opcional)</span></label>
                <select id="us-copia" className="inp" value={copiaDe} onChange={(e) => copiar(e.target.value)}>
                  <option value="">Começar do zero</option>
                  {usuarios.filter((x) => x.ativo).map((x) => <option key={x.id} value={x.id}>{x.nome} · {PAPEL_ROTULO[x.papel]}</option>)}
                </select>
                <span className="pn-us-dica">Traz o mesmo papel, os mesmos ambientes e as mesmas telas. Dá para ajustar no próximo passo.</span>
              </div>
            )}
          </section>
        )}
        {passo === 1 && (<>
          <section className="us-g-sec"><h4>Papel</h4><EscolhaPapel papeis={PAPEIS} valor={papel} aoMudar={(p) => { setPapel(p); setTelas(TODAS_AS_TELAS); }} /></section>
          {TEM_ATD && <section className="us-g-sec"><h4>Ambientes</h4><Ambientes papel={papel} modulos={ambientes} aoMudar={setAmbientes} rotulo="Ambientes do novo acesso" />
            <p className="us-nota">{ambientesFixos(papel) ? (papel === 'admin' ? 'O administrador entra nos dois: Cobranças e Atendimento.' : 'O atendente entra só no Atendimento.') : 'Onde a pessoa vai trabalhar: Cobranças, Atendimento ou os dois.'}</p></section>}
          {TEM_TELAS && <section className="us-g-sec"><h4>Telas liberadas</h4><Telas papel={papel} ambientes={ambNovo} marcadas={telas} aoMudar={setTelas} />
            {semTela && <p className="us-erro">Libere pelo menos uma tela: sem nenhuma, a pessoa entra e não vê nada.</p>}</section>}
          <PreviaMenu papel={papel} ambientes={ambNovo} areas={areasNovo} nome={nome} />
        </>)}
        {passo === 2 && (
          <section className="us-g-sec">
            <h4>Senha inicial</h4>
            <div className="us-senha-opc" role="radiogroup" aria-label="Senha inicial">
              <button type="button" role="radio" aria-checked={modo === 'gerar'} className={modo === 'gerar' ? 'on' : undefined} onClick={() => setModo('gerar')}>
                <b>Gerar uma temporária</b><span>O sistema cria uma senha forte, mostrada uma vez para você entregar. A pessoa troca no primeiro acesso.</span>
              </button>
              <button type="button" role="radio" aria-checked={modo === 'definir'} className={modo === 'definir' ? 'on' : undefined} onClick={() => setModo('definir')}>
                <b>Definir agora</b><span>Você escolhe a senha e decide se a pessoa precisa trocar.</span>
              </button>
            </div>
            {modo === 'definir' && (<>
              <CampoSenha id="us-senha-novo" valor={senha} aoMudar={setSenha} />
              <label className="pn-us-check"><input type="checkbox" checked={troca} onChange={(e) => setTroca(e.target.checked)} /> Pedir para trocar no primeiro acesso</label>
            </>)}
          </section>
        )}
        {passo === 3 && (
          <section className="us-g-sec">
            <h4>Confira antes de criar</h4>
            <dl className="us-revisa">
              <div><dt>Nome</dt><dd>{nome.trim()}</dd></div>
              <div><dt>Login</dt><dd className="num">{loginValido(login)}</dd></div>
              <div><dt>Papel</dt><dd><SeloPapel papel={papel} /></dd></div>
              {TEM_ATD && <div><dt>Ambientes</dt><dd>{ambNovo.map((a) => ROTULO_AMBIENTE[a]).join(' e ')}</dd></div>}
              {TEM_TELAS && <div><dt>Telas</dt><dd>{r.texto}</dd></div>}
              <div><dt>Senha</dt><dd>{modo === 'gerar' ? 'Temporária, gerada ao criar' : `Definida por você${troca ? ' · troca no 1º acesso' : ''}`}</dd></div>
            </dl>
            <PreviaMenu papel={papel} ambientes={ambNovo} areas={areasNovo} nome={nome} />
          </section>
        )}
      </div>
      <footer className="us-g-pe">
        <span>Passo {passo + 1} de {PASSOS.length}</span>
        {passo > 0 && <BotaoSec onClick={() => setPasso(passo - 1)} disabled={ocupado}>Voltar</BotaoSec>}
        {passo < PASSOS.length - 1
          ? <BotaoPrimario disabled={!okPasso[passo]} onClick={() => setPasso(passo + 1)}>Continuar</BotaoPrimario>
          : <BotaoPrimario disabled={!okPasso.every(Boolean) || ocupado} onClick={criarAgora}>{ocupado ? 'Criando…' : 'Criar acesso'}</BotaoPrimario>}
      </footer>
    </DrawerV2>
  );
}

function CampoSenha({ valor, aoMudar, id }: { valor: string; aoMudar: (v: string) => void; id: string }) {
  const [ver, setVer] = useState(false);
  const f = valor ? senhaFraca(valor) : '';
  return (
    <div className="pn-us-campo">
      <label htmlFor={id}>Senha</label>
      <span className="pn-us-senha-in">
        <input id={id} className="inp" type={ver ? 'text' : 'password'} autoComplete="new-password" value={valor} onChange={(e) => aoMudar(e.target.value)} placeholder="mínimo 8, com letras e números" />
        <button type="button" className="pn-link" onClick={() => setVer((v) => !v)}>{ver ? 'Ocultar' : 'Mostrar'}</button>
      </span>
      {f ? <span className="pn-us-erro">{f}</span> : valor ? <span className="pn-us-ok">Senha válida</span> : null}
    </div>
  );
}

function JanelaSenha({ u, ocupado, aoGerar, aoDefinir, aoFechar }: {
  u: UsuarioRow; ocupado: boolean; aoFechar: () => void;
  aoGerar: () => void; aoDefinir: (senha: string, exigirTroca: boolean) => void;
}) {
  const [modo, setModo] = useState<'gerar' | 'definir'>('gerar');
  const [senha, setSenha] = useState('');
  const [troca, setTroca] = useState(true);
  const pode = modo === 'gerar' || !senhaFraca(senha);
  return (
    <ModalV2 aberto aoFechar={aoFechar} largura={480}
      titulo={<div>Alterar senha<div className="mod-sub">{u.nome} · login {u.usuario}</div></div>}
      rodape={<><BotaoSec onClick={aoFechar}>Cancelar</BotaoSec><BotaoPrimario disabled={!pode || ocupado} onClick={() => (modo === 'gerar' ? aoGerar() : aoDefinir(senha, troca))}>{ocupado ? 'Salvando…' : modo === 'gerar' ? 'Gerar nova senha' : 'Salvar senha'}</BotaoPrimario></>}>
      <div className="pn-us-form">
        <div className="pn-fin-seg" role="tablist" aria-label="Como alterar">
          <button type="button" role="tab" aria-selected={modo === 'gerar'} className={modo === 'gerar' ? 'on' : undefined} onClick={() => setModo('gerar')}>Gerar temporária</button>
          <button type="button" role="tab" aria-selected={modo === 'definir'} className={modo === 'definir' ? 'on' : undefined} onClick={() => setModo('definir')}>Definir senha</button>
        </div>
        {modo === 'gerar'
          ? <p className="pn-us-dica">O sistema gera uma senha forte, mostrada uma única vez para você entregar. A pessoa troca no próximo acesso. A senha antiga para de funcionar na hora.</p>
          : (<>
            <CampoSenha id="us-senha-def" valor={senha} aoMudar={setSenha} />
            <label className="pn-us-check"><input type="checkbox" checked={troca} onChange={(e) => setTroca(e.target.checked)} /> Pedir para trocar no próximo acesso</label>
            <p className="pn-us-dica">A senha antiga para de funcionar na hora.</p>
          </>)}
      </div>
    </ModalV2>
  );
}

function JanelaExcluir({ u, bloqueio, ocupado, aoExcluir, aoFechar }: {
  u: UsuarioRow; bloqueio: string; ocupado: boolean; aoFechar: () => void; aoExcluir: (confirmar: string) => void;
}) {
  const [conf, setConf] = useState('');
  const confere = conf.trim().toLowerCase() === u.usuario.toLowerCase();
  return (
    <ModalV2 aberto aoFechar={aoFechar} largura={500}
      titulo={<div>Excluir {u.nome} do sistema<div className="mod-sub">Definitivo: não é possível desfazer</div></div>}
      rodape={<><BotaoSec onClick={aoFechar}>Cancelar</BotaoSec><button type="button" className="p-btn btn-perigo" disabled={!!bloqueio || !confere || ocupado} onClick={() => aoExcluir(conf)}>{ocupado ? 'Excluindo…' : 'Excluir definitivamente'}</button></>}>
      <div className="pn-us-form">
        {bloqueio ? <p className="pn-us-alerta">{bloqueio}</p> : (<>
          <ul className="pn-us-conseq">
            <li><b>Some:</b> o login de <b>{u.usuario}</b>, as notificações e os recibos de leitura de avisos dessa pessoa.</li>
            <li><b>Fica:</b> clientes{u.papel === 'comercial' ? ` (continuam no nome "${u.nome}" na Gestão)` : ''}, pagamentos, conferências, avisos e o histórico em Registros.</li>
            <li>Para tirar o acesso só por um tempo, use <b>Desativar acesso</b>, que é reversível.</li>
          </ul>
          <div className="pn-us-campo">
            <label htmlFor="us-conf">Para confirmar, digite o login <b>{u.usuario}</b></label>
            <input id="us-conf" className="inp" value={conf} onChange={(e) => setConf(e.target.value)} autoComplete="off" autoFocus />
          </div>
        </>)}
      </div>
    </ModalV2>
  );
}
