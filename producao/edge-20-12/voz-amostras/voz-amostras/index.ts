// voz-amostras — a ligação com o mundo real (logica.ts tem o contrato e as regras): Storage com a service key (bucket
// PRIVADO bom-dia-voz, só a pasta amostras/ — áudios e as vagas do teto do dia), Gemini com GEMINI_API_KEY (nunca
// sai daqui: só no cabeçalho do pedido ao Google) e a confirmação da service_role pelo banco. Ferramenta INTERNA:
// não é usada pela tela, não grava no banco, não manda nada para cliente. verify_jwt = true fixado no config.toml
// (NÃO desligar).
// Secrets: GEMINI_API_KEY (a mesma da IA de vendas). Opcional: BOM_DIA_MODELO (o motor do bom dia; padrão
// gemini-3.8-flash-tts). Deploy (depois da revisão do Matheus): supabase functions deploy voz-amostras
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { type Armazem, BUCKET, criarConfirmacao, criarTratador } from './logica.ts';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? '';
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = createClient(URL_SUPABASE, CHAVE_SERVICO, { auth: { persistSession: false } });
const naoExiste = (m: string) => /not.?found/i.test(m);

const armazem: Armazem = {
  async listar(pasta) {
    const { data, error } = await admin.storage.from(BUCKET).list(pasta, { limit: 1000 });
    if (error) {
      if (naoExiste(error.message)) return []; // bucket ainda não criado
      throw new Error(`listar ${pasta}: ${error.message}`);
    }
    return (data ?? []).map((f) => f.name);
  },
  async guardar(caminho, bytes) {
    const subir = () => admin.storage.from(BUCKET).upload(caminho, bytes, { contentType: 'audio/wav', upsert: true });
    let up = await subir();
    if (up.error && naoExiste(up.error.message)) {
      await admin.storage.createBucket(BUCKET, { public: false });
      up = await subir();
    }
    if (up.error) throw new Error(`guardar o áudio: ${up.error.message}`);
  },
  // a vaga do dia (o teto): upsert FALSE — o Storage recusa criar um arquivo que já existe, então dois pedidos ao
  // mesmo tempo nunca ficam com a mesma vaga
  async reservar(caminho, bytes) {
    const subir = () => admin.storage.from(BUCKET).upload(caminho, bytes, { contentType: 'audio/wav', upsert: false });
    let up = await subir();
    if (up.error && naoExiste(up.error.message)) {
      await admin.storage.createBucket(BUCKET, { public: false });
      up = await subir();
    }
    if (!up.error) return true;
    // recusado: se o arquivo existe, outro pedido pegou a vaga (confere listando — não depende do texto do erro);
    // senão é falha do Storage e LANÇA (sem vaga não vai ao Google)
    const i = caminho.lastIndexOf('/');
    if ((await armazem.listar(caminho.slice(0, i))).includes(caminho.slice(i + 1))) return false;
    throw new Error(`reservar a vaga do dia: ${up.error.message}`);
  },
  async assinar(caminho, segundos) {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(caminho, segundos);
    return error || !data ? null : data.signedUrl;
  },
};

Deno.serve(criarTratador({
  chaveServico: CHAVE_SERVICO,
  confirmar: criarConfirmacao(URL_SUPABASE, fetch),
  chaveGemini: Deno.env.get('GEMINI_API_KEY') ?? '',
  fetch,
  armazem,
  modelo: Deno.env.get('BOM_DIA_MODELO') || undefined,
  log: (m) => console.error('voz-amostras', m),
}));
