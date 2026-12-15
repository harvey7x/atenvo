/* ALLANA — a atendente virtual do Atenvo (dono 14/12: "ele vai ser integrado com a Alana também… porque é a
   Alana que vai ser a atendente virtual"). PRIMEIRA ENTREGA = TELA + PLANO: mostra onde a Allana entra no
   Atenvo e como a ligação vai funcionar (empresa do Atenvo na Allana, números, conversas e etapas indo e
   voltando). NADA é ligado daqui: nenhuma IA, nenhum número, nenhuma chamada a servidor. O plano completo
   também está em docs/allana-integracao.md. Só o administrador; só com o recurso 'allana'. */
import { Link } from 'react-router-dom';
import { MascoteAllana } from '../components/MascoteAllana';
import { useNavShell } from '../shell/navShell';

const Seta = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
const ic = (d: React.ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const IcPredio = () => ic(<><path d="M4 20.5V5.5l8-2.5v17.5M12 8.5l8 2.5v9.5M3 20.5h18M7.5 8h1M7.5 11.5h1M7.5 15h1M15.5 13h1M15.5 16.5h1" /></>);
const IcFone = () => ic(<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />);
const IcTroca = () => ic(<><path d="M4 8h13l-3-3M20 16H7l3 3" /></>);
const IcColunas = () => ic(<><rect x="3.5" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="16.5" y="4" width="4" height="7" rx="1.5" /></>);
const IcPessoa = () => ic(<><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.7-4 3.4-6 7-6s6.3 2 7 6" /></>);
const IcCliente = () => ic(<><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></>);

/* o Kanban do Atenvo ↔ as 6 etapas da Allana (na empresa do Atenvo elas ganham os nomes do Kanban) */
const ETAPAS: { reviza: string; allana: string; quem: string; oque: string }[] = [
  { reviza: 'Lead Novo', allana: 'Novo', quem: 'Allana', oque: 'O cliente chegou (anúncio, indicação ou retorno). A Allana dá as boas-vindas e já faz a primeira pergunta.' },
  { reviza: 'Lead Qualificado', allana: 'Atendimento', quem: 'Allana', oque: 'Ela descobre se o cliente recebe do INSS, qual o banco e quais empréstimos descontam no benefício.' },
  { reviza: 'Documentos', allana: 'Qualificado', quem: 'Allana', oque: 'O cliente tem o perfil: ela pede os documentos UM DE CADA VEZ e confere cada um que chega (foto, PDF ou áudio).' },
  { reviza: 'Reunião/Assinar', allana: 'Negociação', quem: 'Allana → equipe', oque: 'Documentação completa: ela passa para a equipe com o resumo no card e o aviso no sino. A partir daqui é gente.' },
  { reviza: 'Fechado', allana: 'Ganho', quem: 'Só a equipe', oque: 'A Allana nunca fecha contrato. Cliente fechado vai para o Pós-venda e ela não puxa mais conversa.' },
  { reviza: 'Não elegível', allana: 'Perdido', quem: 'Allana ou equipe', oque: 'Não elegível ou desistiu: vai com o motivo. Ela agradece e encerra, sem insistir.' },
];

const PASSOS: { t: string; p: string; feito?: boolean }[] = [
  { t: 'Formato novo + esta área', p: 'O Atenvo no formato novo e a Allana no menu do Atendimento, com este plano. É o que está nesta prévia.', feito: true },
  { t: 'Empresa Atenvo na Allana', p: 'Criar a empresa "Atenvo" no painel da Allana, com o plano e o saldo de IA dela. As 6 etapas recebem os nomes do Kanban do Atenvo.' },
  { t: 'A Allana aprende o Atenvo', p: 'As regras de hoje do atendimento (revisão de juros, portabilidade, documentos do INSS, tom e horário) viram o conhecimento dela. Testes só no "Testar IA" da Allana.' },
  { t: 'A ponte de ida', p: 'O servidor do Atenvo manda para a Allana cada mensagem de cliente que estiver com ela, com o histórico curto e o card do Kanban. Uma chave secreta por empresa.' },
  { t: 'A ponte de volta', p: 'A Allana devolve a resposta, a etapa, o resumo e se passa para a equipe. O Atenvo envia pelo MESMO número, no ritmo seguro, e move o card.' },
  { t: 'Teste fechado', p: 'Um número de teste e conversas simuladas pela equipe. Nenhum cliente real até o Matheo aprovar.' },
  { t: 'A virada, número por número', p: 'Em cada número a atendente de hoje sai e a Allana entra no mesmo momento. Nunca as duas no mesmo número.' },
  { t: 'Acompanhar', p: 'No Dashboard: conversas atendidas, passagens para a equipe, documentos recebidos e o custo da IA por dia, em barras.' },
];

export default function Allana() {
  const nav = useNavShell();
  const tem = (slug: string) => nav.itens.some((i) => i.slug === slug);

  return (
    <div className="cp-pg cp-allana">
      <section className="cp-hero" aria-labelledby="al-t">
        <span className="cp-orbe g" aria-hidden><MascoteAllana /></span>
        <div>
          <span className="cp-rot">Atendente virtual</span>
          <h2 id="al-t" style={{ marginTop: 12 }}>Allana, a atendente virtual do Atenvo</h2>
          <p>Ela atende no WhatsApp a qualquer hora, entende texto, áudio e documento, faz as perguntas certas e passa o cliente para a equipe com tudo resumido. O WhatsApp, as conversas e o Kanban continuam aqui no Atenvo: a Allana é o cérebro que responde.</p>
        </div>
        <span className="cp-estado ac">Em preparação · nada ligado</span>
      </section>

      <div className="cp-aviso" role="note">
        <span aria-hidden>●</span>
        <span>Esta é a primeira etapa: a tela e o plano. Nenhum número foi conectado, nenhuma IA foi ligada e nada é cobrado. A atendente de hoje continua como está até a virada.</span>
      </div>

      <span className="cp-rot">Situação da ligação</span>
      <div className="cp-grade g4">
        <section className="cp-cartao">
          <span className="cp-ico" aria-hidden><IcPredio /></span>
          <div className="cp-cab"><div><h3>Empresa na Allana</h3><p>"Atenvo", com plano e saldo próprios</p></div></div>
          <span className="cp-estado off">A criar</span>
        </section>
        <section className="cp-cartao">
          <span className="cp-ico" aria-hidden><IcFone /></span>
          <div className="cp-cab"><div><h3>Números de WhatsApp</h3><p>Continuam no servidor do Atenvo</p></div></div>
          <span className="cp-estado off">Nenhum ligado à Allana</span>
        </section>
        <section className="cp-cartao">
          <span className="cp-ico" aria-hidden><IcTroca /></span>
          <div className="cp-cab"><div><h3>Conversas</h3><p>Ida e volta pela ponte</p></div></div>
          <span className="cp-estado off">Desenhada, não construída</span>
        </section>
        <section className="cp-cartao">
          <span className="cp-ico" aria-hidden><IcColunas /></span>
          <div className="cp-cab"><div><h3>Etapas do Kanban</h3><p>6 etapas, uma para uma</p></div></div>
          <span className="cp-estado ac">Mapa pronto para aprovar</span>
        </section>
      </div>

      <span className="cp-rot">Como a ligação funciona</span>
      <div className="cp-fluxo" role="group" aria-label="O caminho de uma mensagem">
        <section className="cp-cartao">
          <span className="cp-ico" aria-hidden><IcCliente /></span>
          <div className="cp-cab"><div><h3>Cliente</h3><p>No WhatsApp dele</p></div></div>
          <ul className="cp-lista"><li>Escreve, manda áudio ou foto de documento para o número do Atenvo.</li><li>Recebe a resposta pelo mesmo número, como sempre.</li></ul>
        </section>
        <div className="cp-seta" aria-hidden><span>mensagem</span><i /><i className="volta" /><span>resposta</span></div>
        <section className="cp-cartao destaque">
          <span className="cp-ico ac" aria-hidden><IcColunas /></span>
          <div className="cp-cab"><div><h3>Atenvo CRM</h3><p>A casa: WhatsApp, conversas e Kanban</p></div></div>
          <ul className="cp-lista"><li>Recebe no servidor de WhatsApp dela e guarda no Atendimento.</li><li>Se a conversa está com a Allana, pergunta a ela; se está com a equipe, não pergunta.</li><li>Envia a resposta no ritmo seguro e move o card.</li></ul>
        </section>
        <div className="cp-seta" aria-hidden><span>conversa + card</span><i /><i className="volta" /><span>resposta, etapa e resumo</span></div>
        <section className="cp-cartao">
          <span className="cp-orbe" aria-hidden><MascoteAllana /></span>
          <div className="cp-cab"><div><h3>Allana</h3><p>O cérebro que responde</p></div></div>
          <ul className="cp-lista"><li>Lê a mensagem, o histórico e a etapa do cliente.</li><li>Devolve: a resposta, a etapa nova, o resumo e se passa para a equipe.</li><li>Gasta do saldo de IA da empresa Atenvo.</li></ul>
        </section>
      </div>

      <section className="cp-cartao">
          <span className="cp-rot">Etapas indo e voltando</span>
          <div style={{ overflowX: 'auto' }}>
            <table className="cp-tab">
              <thead><tr><th>Kanban do Atenvo</th><th>Etapa na Allana</th><th>Quem move</th><th>O que acontece</th></tr></thead>
              <tbody>
                {ETAPAS.map((e) => (
                  <tr key={e.reviza}><td><span className="cp-chip-etapa">{e.reviza}</span></td><td>{e.allana}</td><td>{e.quem}</td><td>{e.oque}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
      </section>
      <div className="cp-grade g2">
        <section className="cp-cartao">
          <span className="cp-rot">Quando a equipe assume</span>
          <ul className="cp-lista">
            <li>Alguém da equipe respondeu (pelo sistema ou pelo celular): a Allana para naquela conversa até a equipe devolver.</li>
            <li>A Allana passa para a equipe quando a documentação fica completa, quando o cliente pede uma pessoa, numa reclamação ou numa dúvida fora do roteiro — sempre com o resumo no card e o aviso no sino.</li>
            <li>Quem recebe segue o rodízio que já existe no Atendimento.</li>
            <li>Cliente fechado fica no Pós-venda: a Allana não puxa conversa com ele.</li>
            <li>Nunca duas atendentes virtuais no mesmo número.</li>
          </ul>
        </section>
        <section className="cp-cartao">
          <span className="cp-rot">Exemplo ilustrativo</span>
          <div className="cp-chat" aria-label="Exemplo ilustrativo de conversa, não é um cliente real">
            <div className="cp-bolha cli">Oi, vi o anúncio sobre revisar o empréstimo<small>cliente</small></div>
            <div className="cp-bolha ia">Oi! Aqui é a Allana, do Atenvo. Pra eu ver se dá pra revisar: você recebe aposentadoria ou pensão do INSS?<small>Allana · etapa Lead Qualificado</small></div>
            <div className="cp-bolha cli">Aposentadoria<small>cliente</small></div>
            <div className="cp-bolha ia">Ótimo. E hoje tem empréstimo consignado descontando no seu benefício?<small>Allana</small></div>
          </div>
        </section>
      </div>

      <span className="cp-rot">O plano, em etapas</span>
      <div className="cp-passos">
        {PASSOS.map((p) => (
          <div key={p.t} className={p.feito ? 'cp-passo feito' : 'cp-passo'}>
            <b>{p.t}</b>
            <p>{p.p}</p>
            {p.feito && <span className="cp-estado ok" style={{ marginTop: 12 }}>Nesta prévia</span>}
          </div>
        ))}
      </div>

      <section className="cp-cartao">
        <div className="cp-cab">
          <span className="cp-ico esc" aria-hidden><IcPessoa /></span>
          <div><h3>O que precisa da decisão do Matheo antes de ligar</h3><p>Nada disso é feito sem o "sim" dele</p></div>
        </div>
        <ul className="cp-lista">
          <li>Aprovar o mapa das etapas acima (ou trocar algum nome).</li>
          <li>Qual número entra primeiro no teste.</li>
          <li>O horário em que a Allana atende (24 horas ou só fora do expediente).</li>
          <li>O saldo inicial de IA da empresa Atenvo na Allana.</li>
        </ul>
        <div className="cp-linha" style={{ justifyContent: 'flex-start' }}>
          {tem('kanban') && <Link to="/kanban" className="cp-bt">Ver o Kanban <Seta /></Link>}
        </div>
      </section>
    </div>
  );
}
