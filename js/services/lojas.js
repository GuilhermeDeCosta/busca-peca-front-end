// Serviço de lojas: uma função por rota de /api/lojas (Documentação do Back-end, seção 5.6).
//
// ENQUANTO A API NÃO EXISTE: USAR_SIMULACAO = true devolve respostas falsas no
// mesmo formato que a API vai devolver, para a tela funcionar de ponta a ponta.
//
// QUANDO A API E O api.js ESTIVEREM PRONTOS:
//   1. Descomente o import do api.js abaixo.
//   2. Troque USAR_SIMULACAO para false.
//   3. Apague as funções simular*() do fim do arquivo e o import de ./simulacao.js.
// Nenhuma outra mudança é necessária na tela.

import { api } from '../api.js';
import { esperar as esperarSimulacao, lojaSimulada, anunciosSimulados, pedidosSimulados, ultimaConversaSimulada,
  gerarVendasDoMes, gerarRecusadosDoMes, gerarMetricasDoMes } from './simulacao.js';

const USAR_SIMULACAO = false; // MVP: POST /lojas, GET /lojas/minha e GET /lojas/{id} já existem

// Ainda sem rota na API: salvar configurações, pausar/reativar a loja, vendas, desempenho
// e avaliações (avaliar loja foi cortado do MVP, BP1-173). Continuam simulados.
const SIMULAR_FORA_DO_MVP = true;

/**
 * POST /api/lojas — cria a loja e dá ao usuário o papel VENDEDOR (BP1-67).
 * @param {object} dados corpo da requisição já em camelCase, CPF/CNPJ e CEP só com dígitos
 * @returns {Promise<object>} loja criada
 * Em caso de erro, rejeita com { status, erro, mensagem, campos: [{ campo, mensagem }] }
 * (formato único de erro da API, seção 6 do back-end).
 */
export async function criarLoja(dados) {
  if (USAR_SIMULACAO) return simularCriarLoja(dados);
  return api.post('/lojas', dados);
}

/**
 * GET /api/enderecos/cep/{cep} — preenche cidade, UF, rua e bairro a partir do CEP (BP1-7).
 * Já usa a API de verdade, mesmo com USAR_SIMULACAO = true no resto do arquivo.
 * Exige login. Se a API responder erro (CEP não encontrado, 401, fora do ar), devolve null
 * e o usuário digita o endereço normalmente.
 * @returns {Promise<{cep, logradouro, bairro, cidade, estado} | null>}
 */
export async function buscarEnderecoPorCep(cep) {
  return api.get(`/enderecos/cep/${cep}`).catch(() => null);
}

/**
 * GET /api/lojas/minha — dados da própria loja (nome, cidade, nota) (BP1-55).
 */
export async function obterMinhaLoja() {
  if (USAR_SIMULACAO) {
    await esperarSimulacao(300);
    return structuredClone(lojaSimulada);
  }
  return api.get('/lojas/minha');
}

/**
 * Salva a tela Configurações da loja (BP1-14, 18, 55). Faz em sequência:
 *   1. PUT /api/lojas/minha com os dados, endereço, retirada, entrega e frete;
 *   2. PUT /api/lojas/minha/metodos-pagamento com as formas aceitas;
 *   3. POST /api/lojas/minha/logo e /banner (multipart) quando há imagem nova;
 *   4. DELETE /api/lojas/minha/logo e /banner quando a imagem foi removida (rota a criar no back-end).
 * @param {{ dados: object, metodosPagamento: string[],
 *           logo: { arquivo?: File, remover?: boolean }, banner: { arquivo?: File, remover?: boolean } }} alteracoes
 * @returns {Promise<object>} a loja atualizada, no formato de GET /api/lojas/minha
 */
export async function salvarConfiguracoes(alteracoes) {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) return simularSalvarConfiguracoes(alteracoes);

  const { dados, metodosPagamento, logo, banner } = alteracoes;
  await api.put('/lojas/minha', dados);
  await api.put('/lojas/minha/metodos-pagamento', { metodosPagamento });

  for (const [tipo, imagem] of [['logo', logo], ['banner', banner]]) {
    if (imagem?.arquivo) {
      const formulario = new FormData();
      formulario.append('arquivo', imagem.arquivo);
      await api.post(`/lojas/minha/${tipo}`, formulario); // api.js não deve pôr Content-Type em FormData
    } else if (imagem?.remover) {
      await api.delete(`/lojas/minha/${tipo}`);
    }
  }
  return api.get('/lojas/minha');
}

/** Pausa a loja: anúncios saem da busca e novos pedidos ficam bloqueados. Rota a criar: PATCH /api/lojas/minha/pausar */
export async function pausarLoja() {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) return simularStatusLoja(false);
  return api.patch('/lojas/minha/pausar');
}

/** Reativa a loja. Rota a criar: PATCH /api/lojas/minha/reativar */
export async function reativarLoja() {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) return simularStatusLoja(true);
  return api.patch('/lojas/minha/reativar');
}

/**
 * GET /api/lojas/minha/painel — dados do painel da Minha Loja (BP1-32, 52, 65).
 * @returns {Promise<{
 *   loja: object,
 *   indicadores: { anunciosAtivos: number, baixoEstoque: number, pedidosRecebidos: number, aguardandoAceite: number },
 *   alertasEstoque: { idPeca: number, titulo: string, quantidadeEstoque: number }[],
 *   ultimaConversa: object | null
 * }>}
 */
export async function obterPainel() {
  if (USAR_SIMULACAO) return simularPainel();
  return montarPainel();
}

// Ainda não existe GET /lojas/minha/painel: monta o painel com as rotas que já existem.
// Os totais vêm do totalRegistros das listas (tamanho=1 só para contar).
// A última conversa fica vazia (chat cortado do MVP, BP1-170, 171).
// 403 aqui = a conta ainda não tem loja; a tela mostra o erro com o link para criar.
async function montarPainel() {
  const contar = (rota) => api.get(rota).then((r) => r.totalRegistros ?? 0);
  const [loja, anunciosAtivos, baixos, pedidosRecebidos, aguardandoAceite] = await Promise.all([
    api.get('/lojas/minha'),
    contar('/pecas?loja=minha&status=ATIVO&pagina=1&tamanho=1'),
    api.get('/pecas?loja=minha&status=ATIVO&estoque=BAIXO&pagina=1&tamanho=5'),
    contar('/pedidos?loja=minha&pagina=1&tamanho=1'),
    contar('/pedidos?loja=minha&status=AGUARDANDO_ACEITE&pagina=1&tamanho=1'),
  ]);
  return {
    loja,
    indicadores: { anunciosAtivos, baixoEstoque: baixos.totalRegistros ?? 0, pedidosRecebidos, aguardandoAceite },
    alertasEstoque: (baixos.itens || []).map(({ idPeca, titulo, quantidadeEstoque }) => ({ idPeca, titulo, quantidadeEstoque })),
    ultimaConversa: null,
  };
}

/**
 * GET /api/lojas/minha/vendas?de=&ate=&pagina=&tamanho= — vendas concluídas no período, com totais (BP1-32).
 * @param {{ de: string, ate: string, pagina?: number, tamanho?: number }} filtros datas em AAAA-MM-DD
 * @returns {Promise<{
 *   resumo: { vendasConcluidas: number, valorItens: number, vendasPeriodoAnterior: number,
 *             pedidosRecebidos: number, pedidosRecusados: number },
 *   itens: { idPedido: number, codigo: string, data: string, comprador: string, peca: string, quantidade: number, valor: number }[],
 *   totalRegistros: number, totalPaginas: number, pagina: number
 * }>}
 */
export async function obterVendas({ de, ate, pagina = 1, tamanho = 5 }) {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) return simularVendas({ de, pagina, tamanho });
  // return api.get(`/lojas/minha/vendas?${new URLSearchParams({ de, ate, pagina, tamanho })}`);
}

/**
 * Desempenho de cada anúncio no período (BP1-65). Rota a criar no back-end:
 * GET /api/lojas/minha/desempenho?de=&ate= (soma a tabela metrica_anuncio por peça).
 * Existe hoje só GET /api/pecas/{id}/metricas, que exigiria uma chamada por anúncio.
 * @returns {Promise<{
 *   totais: { visualizacoes: number, acessosDetalhe: number },
 *   itens: { idPeca, titulo, codigoSku, status, baixoEstoque, visualizacoes, acessosDetalhe, favoritos, pedidos }[]
 * }>}
 */
export async function obterDesempenho({ de, ate }) {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) return simularDesempenho({ de });
  // return api.get(`/lojas/minha/desempenho?${new URLSearchParams({ de, ate })}`);
}

// ---------------------------------------------------------------------------
// Simulações (apagar quando a API estiver pronta)
// ---------------------------------------------------------------------------

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

async function simularCriarLoja(dados) {
  await esperar(900);
  console.info('[simulação] POST /api/lojas', dados);

  // Para testar o estado de erro sem API: use um nome de loja começando com "erro".
  if (dados.nomeLoja.toLowerCase().startsWith('erro')) {
    throw {
      status: 400,
      erro: 'DADOS_INVALIDOS',
      mensagem: 'Revise o CNPJ e o CEP e confirme o aceite dos termos do vendedor.',
      campos: [{ campo: 'cnpjCpf', mensagem: 'Documento já vinculado a outra loja.' }],
    };
  }

  return {
    idLoja: 1,
    nomeLoja: dados.nomeLoja,
    ativa: true,
    avaliacaoMedia: 0,
    cidade: dados.endereco.cidade,
    estado: dados.endereco.estado,
  };
}

async function simularBuscarCep(cep) {
  await esperar(400);
  if (cep === '13010110') {
    return { logradouro: 'Rua das Oficinas', bairro: 'Centro', cidade: 'Campinas', estado: 'SP' };
  }
  return null;
}

async function simularPainel() {
  await esperarSimulacao(500);
  const ativos = anunciosSimulados.filter((p) => p.status === 'ATIVO');
  const baixos = ativos.filter((p) => p.quantidadeEstoque <= p.limiteAlertaEstoque);
  return {
    loja: { ...lojaSimulada },
    indicadores: {
      anunciosAtivos: ativos.length,
      baixoEstoque: baixos.length,
      pedidosRecebidos: pedidosSimulados.length,
      aguardandoAceite: pedidosSimulados.filter((p) => p.status === 'AGUARDANDO_ACEITE').length,
    },
    alertasEstoque: baixos.map(({ idPeca, titulo, quantidadeEstoque }) => ({ idPeca, titulo, quantidadeEstoque })),
    ultimaConversa: { ...ultimaConversaSimulada },
  };
}

async function simularSalvarConfiguracoes({ dados, metodosPagamento, logo, banner }) {
  await esperarSimulacao(900);
  if (!USAR_SIMULACAO) {
    // MVP: ainda não existe PUT /lojas/minha. Mostra o que foi digitado sobre a loja real,
    // mas NADA é gravado (ao recarregar a página, volta o que está na API).
    console.warn('[MVP] Configurações da loja ainda não são gravadas na API (PUT /lojas/minha a criar).');
    const atual = await api.get('/lojas/minha');
    return { ...atual, ...dados, metodosPagamento: [...metodosPagamento],
      cidade: dados.endereco?.cidade ?? atual.cidade, estado: dados.endereco?.estado ?? atual.estado };
  }
  console.info('[simulação] salvar configurações', { dados, metodosPagamento, logo, banner });
  // Para testar o erro da API, salve com o nome da loja começando por "erro".
  if (dados.nomeLoja.toLowerCase().startsWith('erro')) {
    throw { status: 400, mensagem: 'Revise os campos destacados.', campos: [{ campo: 'nomeLoja', mensagem: 'Já existe uma loja com esse nome.' }] };
  }
  Object.assign(lojaSimulada, dados, { metodosPagamento: [...metodosPagamento] });
  lojaSimulada.cidade = dados.endereco.cidade;
  lojaSimulada.estado = dados.endereco.estado;
  // Na simulação a imagem nova vira um endereço temporário do navegador (some ao recarregar)
  if (logo?.arquivo) lojaSimulada.logoUrl = URL.createObjectURL(logo.arquivo);
  else if (logo?.remover) lojaSimulada.logoUrl = null;
  if (banner?.arquivo) lojaSimulada.bannerUrl = URL.createObjectURL(banner.arquivo);
  else if (banner?.remover) lojaSimulada.bannerUrl = null;
  lojaSimulada.atualizadoEm = new Date().toISOString();
  return structuredClone(lojaSimulada);
}

async function simularStatusLoja(ativa) {
  await esperarSimulacao(600);
  if (!USAR_SIMULACAO) {
    console.warn('[MVP] Pausar/reativar a loja ainda não existe na API; nada foi gravado.');
    return { ...(await api.get('/lojas/minha')), ativa };
  }
  lojaSimulada.ativa = ativa;
  return structuredClone(lojaSimulada);
}

function anoMes(dataIso) {
  const [ano, mes] = dataIso.split('-').map(Number);
  return { ano, mes };
}

async function simularVendas({ de, pagina, tamanho }) {
  await esperarSimulacao(500);
  const { ano, mes } = anoMes(de);
  const anterior = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
  const vendas = gerarVendasDoMes(ano, mes);
  const recusados = gerarRecusadosDoMes(ano, mes);
  return {
    resumo: {
      vendasConcluidas: vendas.length,
      valorItens: Math.round(vendas.reduce((soma, v) => soma + v.valor, 0) * 100) / 100,
      vendasPeriodoAnterior: gerarVendasDoMes(anterior.ano, anterior.mes).length,
      pedidosRecebidos: vendas.length + recusados,
      pedidosRecusados: recusados,
    },
    itens: vendas.slice((pagina - 1) * tamanho, pagina * tamanho),
    totalRegistros: vendas.length,
    totalPaginas: Math.max(1, Math.ceil(vendas.length / tamanho)),
    pagina,
  };
}

async function simularDesempenho({ de }) {
  await esperarSimulacao(600);
  const { ano, mes } = anoMes(de);
  const itens = gerarMetricasDoMes(ano, mes).sort((a, b) => b.visualizacoes - a.visualizacoes);
  return {
    totais: {
      visualizacoes: itens.reduce((soma, i) => soma + i.visualizacoes, 0),
      acessosDetalhe: itens.reduce((soma, i) => soma + i.acessosDetalhe, 0),
    },
    itens,
  };
}

/**
 * GET /api/lojas/{id} — página pública da loja (BP1-15, BP1-55). Já existe na API (LojaPublicaResponse).
 * @returns {Promise<{ idLoja, nomeLoja, descricao, logoUrl, bannerUrl, avaliacaoMedia, vendedorVerificado,
 *   cidade, estado, retiradaBalcao, horarioRetirada, entregaCombinar, motoboyProprio, entregaRapida,
 *   freteGratisRaioKm, pedidoMinimoFreteGratis, aceitaFaturamentoCnpj, metodosPagamento: string[] }>}
 * Rejeita com 404 quando a loja não existe ou está pausada.
 */
export async function obterLojaPublica(idLoja) {
  if (USAR_SIMULACAO) {
    const { lojasPublicasSimuladas } = await import('./simulacao-busca.js');
    await esperarSimulacao(300);
    const loja = lojasPublicasSimuladas.find((l) => l.idLoja === Number(idLoja));
    if (!loja) throw { status: 404, erro: 'NAO_ENCONTRADO', mensagem: 'Loja não encontrada.' };
    return structuredClone(loja);
  }
  return api.get(`/lojas/${idLoja}`);
}

/**
 * GET /api/lojas/{id}/avaliacoes?pagina=&tamanho= — avaliações técnicas da loja, paginadas (BP1-15).
 * @returns {Promise<{ itens: { idAvaliacao, autor, nota, comentario, dataAvaliacao }[],
 *   pagina, tamanho, totalRegistros, totalPaginas }>}
 */
export async function listarAvaliacoesLoja(idLoja, { pagina = 1, tamanho = 3 } = {}) {
  // Avaliar loja foi cortado do MVP (BP1-173): sem rota na API, a loja aparece sem avaliações
  if (!USAR_SIMULACAO && SIMULAR_FORA_DO_MVP) return { itens: [], pagina, tamanho, totalRegistros: 0, totalPaginas: 1 };
  if (USAR_SIMULACAO) {
    const { avaliacoesSimuladas } = await import('./simulacao-busca.js');
    await esperarSimulacao(300);
    const todas = avaliacoesSimuladas(idLoja);
    const inicio = (pagina - 1) * tamanho;
    return {
      itens: todas.slice(inicio, inicio + tamanho),
      pagina,
      tamanho,
      totalRegistros: todas.length,
      totalPaginas: Math.max(1, Math.ceil(todas.length / tamanho)),
    };
  }
  // return api.get(`/lojas/${idLoja}/avaliacoes?pagina=${pagina}&tamanho=${tamanho}`);
}
