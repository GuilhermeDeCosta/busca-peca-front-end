// Serviço de peças: uma função por rota de /api/pecas (Documentação do Back-end, seção 5.5).
//
// QUANDO A API E O api.js ESTIVEREM PRONTOS:
//   1. Descomente o import do api.js (as funções novas já chamam api.* direto).
//   2. Troque USAR_SIMULACAO para false e apague o import de ./simulacao.js.
//   3. Apague as funções simular*() do fim do arquivo.

import { api } from '../api.js';
import { esperar, anunciosSimulados, pedidosSimulados, referenciasSimuladas, gerarHistoricoPreco } from './simulacao.js';

const USAR_SIMULACAO = false; // MVP: rotas de /api/pecas que já existem

// Fotos da peça (BP1-142, Douglas): enquanto POST /pecas/{id}/fotos não estiver no Railway,
// o anúncio é salvo sem fotos e sai com a imagem padrão. Quando a rota sair, troque para true.
export const FOTOS_DA_PECA_PRONTAS = true;

// Até 5 fotos de 5 MB no mesmo envio: numa conexão lenta passa dos 15 s padrão do api.js
const TEMPO_LIMITE_FOTOS_MS = 120000;

// Cortados do MVP: "outras lojas"/alternativas (comparar, BP1-154) e aviso de disponibilidade.
const SIMULAR_FORA_DO_MVP = true;

/**
 * GET /api/pecas?loja=minha — anúncios da própria loja, com filtros e paginação (BP1-42, 44, 46).
 * @param {{ q?: string, status?: 'ATIVO'|'PAUSADO'|'RASCUNHO'|'', estoque?: 'BAIXO'|'ZERADO'|'NORMAL'|'', pagina?: number, tamanho?: number }} filtros
 * @returns {Promise<{ itens: object[], totalRegistros: number, totalPaginas: number, pagina: number }>}
 */
export async function listarMeusAnuncios(filtros = {}) {
  if (USAR_SIMULACAO) return simularListar(filtros);
  const params = new URLSearchParams({ loja: 'minha' });
  Object.entries(filtros).forEach(([chave, valor]) => { if (valor !== '' && valor != null) params.set(chave, valor); });
  return api.get(`/pecas?${params}`);
}

/**
 * PATCH /api/pecas/{id}/pausar — tira o anúncio das buscas sem excluir (BP1-46).
 * @returns {Promise<{ idPeca: number, status: 'PAUSADO', atualizadoEm: string }>}
 * Rejeita com 409 STATUS_INVALIDO se o anúncio não estiver ativo (ex.: já pausado em outra aba).
 */
export async function pausarAnuncio(idPeca) {
  if (USAR_SIMULACAO) return simularMudarStatus(idPeca, 'PAUSADO');
  return api.patch(`/pecas/${idPeca}/pausar`);
}

/**
 * PATCH /api/pecas/{id}/reativar — volta o anúncio pausado para as buscas (BP1-46).
 * @returns {Promise<{ idPeca: number, status: 'ATIVO', atualizadoEm: string }>}
 * Rejeita com 409 ESTOQUE_ZERADO se a quantidade for 0, ou 409 STATUS_INVALIDO se não estiver pausado.
 */
export async function reativarAnuncio(idPeca) {
  if (USAR_SIMULACAO) return simularMudarStatus(idPeca, 'ATIVO');
  return api.patch(`/pecas/${idPeca}/reativar`);
}

/**
 * DELETE /api/pecas/{id} — exclui um anúncio ativo, pausado ou rascunho. Responde 204, sem corpo.
 * Exclusão lógica (Documentação do Back-end): a peça sai da loja e das buscas, mas pedidos,
 * avaliações e o histórico de vendas continuam apontando para ela. Fica registrada em log_auditoria.
 * Rejeita com 409 PEDIDOS_EM_ANDAMENTO se houver pedido aguardando aceite, aceito, pronto ou em entrega,
 * e com 404 se o anúncio já foi excluído (por exemplo, em outra aba).
 */
export async function excluirAnuncio(idPeca) {
  if (USAR_SIMULACAO) return simularExcluir(idPeca);
  return api.delete(`/pecas/${idPeca}`);
}

/**
 * Tempo máximo que a tela espera a consulta por código. A API espera a base externa por 3 s
 * (ADR-012) e responde 504; os 8 s daqui cobrem essa espera mais a rede, e garantem que a tela
 * nunca fica presa em "Buscando…" se a própria API travar. Mover para config.js quando ele existir.
 */
export const TEMPO_LIMITE_CONSULTA_MS = 8000;

/**
 * GET /api/pecas/autopreenchimento?tipo=&codigo= — consulta a base externa de códigos (BP1-9, BP1-63, ADR-002).
 * @param {'OEM'|'EAN'|'SKU'} tipo
 * @param {string} codigo já normalizado e validado
 * @param {{ signal?: AbortSignal }} opcoes signal para cancelar ("Continuar com preenchimento manual")
 * @returns {Promise<object|null>} dados de referência, ou null quando o código não é encontrado (404).
 *   Formato: { titulo, descricao, idCategoria, marcaPeca, codigoOem, codigoEan, caracteristicas,
 *   condicao, origem, pesoKg, dimensoes, aplicacoes: [{ marca, modelo, anoInicial, anoFinal, versao }],
 *   camposFaltantes?: string[] }. Campos sem informação vêm nulos (dados incompletos, fluxo alternativo 3).
 * Rejeita com:
 *   { erro: 'TEMPO_ESGOTADO' } — a API respondeu 504 ou passou de TEMPO_LIMITE_CONSULTA_MS;
 *   { erro: 'BASE_INDISPONIVEL' } — a API respondeu 502/503 ou outro erro;
 *   { erro: 'CANCELADA' } — o vendedor cancelou para preencher à mão.
 */
export async function consultarReferencia(tipo, codigo, { signal } = {}) {
  const controle = new AbortController();
  const cancelar = () => controle.abort();
  signal?.addEventListener('abort', cancelar);
  let estourou = false;
  const relogio = setTimeout(() => { estourou = true; controle.abort(); }, TEMPO_LIMITE_CONSULTA_MS);

  try {
    if (USAR_SIMULACAO) return await simularReferencia(tipo, codigo, controle.signal);
    // O api.js repassa o signal ao fetch: "Continuar com preenchimento manual" cancela a chamada.
    // Enquanto a rota não estiver no Railway (Pedro), a API responde 404 e a tela segue no manual.
    return await api.get(`/pecas/autopreenchimento?${new URLSearchParams({ tipo, codigo })}`, { signal: controle.signal });
  } catch (erro) {
    if (signal?.aborted) throw { status: 0, erro: 'CANCELADA' };
    if (estourou || erro?.status === 504) throw { status: 504, erro: 'TEMPO_ESGOTADO', mensagem: 'A consulta demorou demais.' };
    if (erro?.status === 404) return null;
    throw { status: erro?.status || 0, erro: 'BASE_INDISPONIVEL', mensagem: erro?.mensagem || 'Consulta indisponível.' };
  } finally {
    clearTimeout(relogio);
    signal?.removeEventListener('abort', cancelar);
  }
}

/**
 * GET /api/pecas/{id} — carrega um anúncio da própria loja para editar no formulário.
 * @returns {Promise<{ dados: object, aplicacoes: object[], fotos: { idFoto: number, url: string }[] }>}
 */
export async function obterPecaParaEdicao(idPeca) {
  if (USAR_SIMULACAO) return simularObterPeca(idPeca);
  const peca = await api.get(`/pecas/${idPeca}`);
  return { dados: peca, aplicacoes: peca.aplicacoes || [], fotos: peca.fotos || [] };
}

/**
 * Salva o anúncio inteiro, como rascunho ou publicado (BP1-3, 45, 47). Faz em sequência:
 *   1. POST /api/pecas (novo) ou PUT /api/pecas/{id} (edição) com os dados e o status;
 *   2. PUT /api/pecas/{id}/compatibilidades com as aplicações;
 *   3. DELETE /api/pecas/{id}/fotos/{idFoto} das fotos removidas;
 *   4. POST /api/pecas/{id}/fotos (multipart) com as fotos novas;
 *   5. PATCH /api/pecas/{id}/fotos/ordem com a ordem final (a primeira é a capa).
 *
 * @param {{ idPeca?: number, dados: object, aplicacoes: object[],
 *           fotos: { idFoto?: number, arquivo?: File }[], fotosRemovidas: number[],
 *           status: 'RASCUNHO'|'ATIVO'|'PAUSADO' }} anuncio
 * @returns {Promise<{ idPeca: number, salvoEm: string, idsFotos?: number[] }>} idsFotos vem na
 *   mesma ordem de anuncio.fotos, para a tela trocar os arquivos enviados pelos ids da API.
 *   Num erro depois de a peça existir, o erro leva idPeca e idsFotos (null nas que não subiram).
 */
export async function salvarAnuncio(anuncio) {
  if (USAR_SIMULACAO) return simularSalvar(anuncio);

  const { idPeca, dados, aplicacoes, fotos, fotosRemovidas, status } = anuncio;
  const corpo = { ...dados, status };
  const peca = idPeca ? await api.put(`/pecas/${idPeca}`, corpo) : await api.post('/pecas', corpo);
  const id = peca.idPeca;

  try {
    await api.put(`/pecas/${id}/compatibilidades`, { aplicacoes });
  } catch (erro) {
    // A peça já foi criada no POST: devolve o id junto com o erro para a tela
    // passar a editar este anúncio. Sem isso, salvar de novo criava outro anúncio igual.
    if (erro && typeof erro === 'object') erro.idPeca = id;
    throw erro;
  }

  // Sem a rota de fotos na API (BP1-142), para aqui: o anúncio fica com a imagem padrão
  if (!FOTOS_DA_PECA_PRONTAS) return { idPeca: id, salvoEm: peca.atualizadoEm || new Date().toISOString() };

  // Daqui para baixo o anúncio já existe. Num erro, o id da peça e os ids das fotos que já
  // subiram vão junto: a próxima tentativa edita o mesmo anúncio e não reenvia essas fotos.
  const idsFotos = fotos.map((f) => f.idFoto ?? null);
  try {
    for (const idFoto of fotosRemovidas) {
      // 404: a foto já tinha saído numa tentativa anterior que falhou depois
      await api.delete(`/pecas/${id}/fotos/${idFoto}`).catch((erro) => { if (erro?.status !== 404) throw erro; });
    }

    const novas = fotos.map((f, posicao) => ({ ...f, posicao })).filter((f) => f.arquivo);
    if (novas.length) {
      const formulario = new FormData();
      novas.forEach((f) => formulario.append('fotos', f.arquivo));
      // A API grava todas ou nenhuma, e devolve na ordem do envio. api.js não põe Content-Type em FormData
      const enviadas = await api.post(`/pecas/${id}/fotos`, formulario, { tempoLimiteMs: TEMPO_LIMITE_FOTOS_MS });
      enviadas.forEach((f, n) => { idsFotos[novas[n].posicao] = f.idFoto; });
    }

    if (idsFotos.length) await api.patch(`/pecas/${id}/fotos/ordem`, { ordem: idsFotos });
  } catch (erro) {
    if (erro && typeof erro === 'object') {
      erro.idPeca = id;
      erro.idsFotos = idsFotos;
    }
    throw erro;
  }

  return { idPeca: id, salvoEm: peca.atualizadoEm || new Date().toISOString(), idsFotos };
}

/**
 * GET /api/pecas/{id}/historico-preco — alterações de preço, da mais recente para a mais antiga (BP1-53).
 * A linha mais antiga (precoAnterior nulo) é a publicação do anúncio.
 * @returns {Promise<{ data: string, precoAnterior: number|null, precoNovo: number }[]>}
 */
export async function obterHistoricoPreco(idPeca) {
  if (USAR_SIMULACAO) {
    await esperar(350);
    return gerarHistoricoPreco(idPeca);
  }
  return api.get(`/pecas/${idPeca}/historico-preco`);
}

// ---------------------------------------------------------------------------
// Simulações (apagar quando a API estiver pronta)
// ---------------------------------------------------------------------------

function nivelEstoque(peca) {
  if (peca.quantidadeEstoque === 0) return 'ZERADO';
  if (peca.quantidadeEstoque <= peca.limiteAlertaEstoque) return 'BAIXO';
  return 'NORMAL';
}

async function simularListar({ q = '', status = '', estoque = '', pagina = 1, tamanho = 5 }) {
  await esperar(450);
  const termo = q.trim().toLowerCase();
  const filtrados = anunciosSimulados.filter((p) =>
    (!termo || `${p.titulo} ${p.codigoSku}`.toLowerCase().includes(termo))
    && (!status || p.status === status)
    && (!estoque || nivelEstoque(p) === estoque));

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / tamanho));
  const inicio = (pagina - 1) * tamanho;
  return {
    itens: filtrados.slice(inicio, inicio + tamanho).map((p) => ({ ...p })),
    totalRegistros: filtrados.length,
    totalPaginas,
    pagina,
  };
}

async function simularMudarStatus(idPeca, novoStatus) {
  await esperar(400);
  const peca = anunciosSimulados.find((p) => p.idPeca === Number(idPeca));
  if (!peca) throw { status: 404, erro: 'NAO_ENCONTRADO', mensagem: 'Anúncio não encontrado.' };
  // As mesmas regras que a API vai aplicar
  if (novoStatus === 'PAUSADO' && peca.status !== 'ATIVO') {
    throw { status: 409, erro: 'STATUS_INVALIDO', mensagem: 'Só anúncios ativos podem ser pausados. A lista foi atualizada.' };
  }
  if (novoStatus === 'ATIVO' && peca.status !== 'PAUSADO') {
    throw { status: 409, erro: 'STATUS_INVALIDO', mensagem: 'Só anúncios pausados podem ser reativados. A lista foi atualizada.' };
  }
  if (novoStatus === 'ATIVO' && peca.quantidadeEstoque === 0) {
    throw { status: 409, erro: 'ESTOQUE_ZERADO', mensagem: 'Este anúncio está sem estoque. Atualize a quantidade antes de reativar.' };
  }
  peca.status = novoStatus;
  peca.atualizadoEm = new Date().toISOString();
  return { idPeca: peca.idPeca, status: peca.status, atualizadoEm: peca.atualizadoEm };
}

const STATUS_EM_ANDAMENTO = ['AGUARDANDO_ACEITE', 'ACEITO', 'PRONTO_RETIRADA', 'EM_ENTREGA'];

async function simularExcluir(idPeca) {
  await esperar(500);
  const indice = anunciosSimulados.findIndex((p) => p.idPeca === Number(idPeca));
  if (indice === -1) throw { status: 404, erro: 'NAO_ENCONTRADO', mensagem: 'Este anúncio já foi excluído. A lista foi atualizada.' };
  // A mesma regra que a API vai aplicar
  const emAndamento = pedidosSimulados.filter((p) => STATUS_EM_ANDAMENTO.includes(p.status) && p.idPecas?.includes(Number(idPeca)));
  if (emAndamento.length) {
    const codigos = emAndamento.map((p) => p.codigo).join(', ');
    throw {
      status: 409,
      erro: 'PEDIDOS_EM_ANDAMENTO',
      mensagem: `Esta peça tem ${emAndamento.length === 1 ? 'um pedido' : 'pedidos'} em andamento (${codigos}). Conclua ou recuse antes de excluir, ou pause o anúncio.`,
    };
  }
  console.info('[simulação] DELETE /api/pecas/' + idPeca);
  anunciosSimulados.splice(indice, 1); // na API é exclusão lógica: anuncio_ativo = falso
}

// Espera que pode ser interrompida (cancelar ou tempo limite), como um fetch real
function esperarCancelavel(ms, signal) {
  return new Promise((resolver, rejeitar) => {
    const relogio = setTimeout(resolver, ms);
    signal?.addEventListener('abort', () => { clearTimeout(relogio); rejeitar(new DOMException('Abortado', 'AbortError')); }, { once: true });
  });
}

// Códigos para testar sem API:
//   OEM 0124325163    → dados completos (alternador Bosch)
//   EAN 7891234567895 → dados incompletos (sem categoria, descrição e aplicação)
//   OEM 999           → base externa fora do ar (503)
//   OEM 888           → API não responde; a tela desiste em TEMPO_LIMITE_CONSULTA_MS
//   qualquer outro    → código não encontrado (404)
async function simularReferencia(tipo, codigo, signal) {
  console.info('[simulação] GET /api/pecas/autopreenchimento', { tipo, codigo });
  if (codigo === '888') {
    await esperarCancelavel(60000, signal);
  }
  await esperarCancelavel(codigo === '999' ? 1200 : 900, signal);
  if (codigo === '999') throw { status: 503, erro: 'BASE_INDISPONIVEL', mensagem: 'Base externa fora do ar.' };
  const referencia = referenciasSimuladas[codigo];
  return referencia ? structuredClone(referencia) : null;
}

async function simularObterPeca(idPeca) {
  await esperar(500);
  const p = anunciosSimulados.find((a) => a.idPeca === Number(idPeca));
  if (!p) throw { status: 404, mensagem: 'Anúncio não encontrado.' };
  return {
    dados: {
      titulo: p.titulo, descricao: p.descricao || '', idCategoria: p.idCategoria || null, marcaPeca: p.marcaPeca || '',
      codigoOem: p.codigoOem || '', codigoEan: p.codigoEan || '', codigoSku: p.codigoSku || '',
      caracteristicas: p.caracteristicas || '', condicao: p.condicao, origem: p.origem, preco: p.preco,
      quantidadeEstoque: p.quantidadeEstoque, prontaEntrega: p.prontaEntrega, prazoExpedicaoDias: p.prazoExpedicaoDias,
      status: p.status, atualizadoEm: p.atualizadoEm || null,
    },
    aplicacoes: structuredClone(p.aplicacoes || []),
    fotos: [],
  };
}

async function simularSalvar({ idPeca, dados, aplicacoes, fotos, status }) {
  await esperar(1000);
  console.info('[simulação] salvar anúncio', { idPeca, status, dados, aplicacoes, fotos: fotos.length });
  const salvoEm = new Date().toISOString();
  const registro = { ...dados, aplicacoes, status, limiteAlertaEstoque: 1, atualizadoEm: salvoEm };
  if (idPeca) {
    const existente = anunciosSimulados.find((a) => a.idPeca === Number(idPeca));
    Object.assign(existente, registro);
    return { idPeca: existente.idPeca, salvoEm };
  }
  const novoId = Math.max(0, ...anunciosSimulados.map((a) => a.idPeca)) + 1;
  anunciosSimulados.unshift({ idPeca: novoId, ...registro });
  return { idPeca: novoId, salvoEm };
}

/**
 * GET /api/pecas/{id}?cep=&lat=&lng= — detalhe público de um anúncio (BP1-4, BP1-10).
 * Usado em Comparar opções e no Detalhe da peça. Com cep ou lat/lng, a API devolve a distância.
 * Mesma rota do formulário de peça: fotos e aplicacoes têm os mesmos nomes de obterPecaParaEdicao().
 * @param {number} idPeca
 * @param {{ cep?: string, lat?: string, lng?: string }} [local]
 * @returns {Promise<{ idPeca, titulo, descricao, caracteristicas, codigoOem, codigoSku, codigoEan, marcaPeca,
 *   preco, precoPromocional, condicao, origem, quantidadeEstoque, prontaEntrega, prazoExpedicaoDias,
 *   categoria: { idCategoria, nome, pai: { idCategoria, nome } | null },
 *   fotos: { idFoto, url }[], aplicacoes: { marca, modelo, anoInicial, anoFinal, versao }[],
 *   favorito, avisoDisponibilidade, distanciaKm,
 *   loja: { idLoja, nomeLoja, avaliacaoMedia, totalAvaliacoes, cidade, estado,
 *     retiradaBalcao, motoboyProprio, entregaCombinar, formasPagamento: string[] } }>}
 * Rejeita com 404 quando o anúncio não existe ou não está ATIVO.
 */
export async function obterPeca(idPeca, local = {}) {
  if (USAR_SIMULACAO) return simularObterPecaPublica(idPeca, local);
  const peca = await api.get(`/pecas/${idPeca}${parametrosDeLocal(local)}`);
  return completarPecaPublica(peca);
}

// A API (PecaResponse) devolve só idLoja e idCategoria. A tela de detalhe precisa da loja
// (nome, cidade, retirada, formas de pagamento) e do nome da categoria: busca as duas e junta.
// Se uma delas falhar, a tela mostra o que tiver (os textos já tratam campo vazio).
async function completarPecaPublica(peca) {
  const [loja, categorias] = await Promise.allSettled([
    peca.idLoja ? api.get(`/lojas/${peca.idLoja}`) : Promise.resolve(null),
    peca.idCategoria ? api.get('/categorias') : Promise.resolve([]),
  ]);
  const l = loja.status === 'fulfilled' ? loja.value : null;
  return {
    ...peca,
    fotos: peca.fotos || [],
    aplicacoes: peca.aplicacoes || [],
    loja: peca.loja || (l && {
      idLoja: l.idLoja, nomeLoja: l.nomeLoja, avaliacaoMedia: l.avaliacaoMedia, cidade: l.cidade, estado: l.estado,
      retiradaBalcao: l.retiradaBalcao, motoboyProprio: l.motoboyProprio, entregaCombinar: l.entregaCombinar,
      formasPagamento: l.metodosPagamento || [],
    }) || { idLoja: peca.idLoja },
    categoria: peca.categoria || acharCategoria(categorias.status === 'fulfilled' ? categorias.value : [], peca.idCategoria),
  };
}

// Procura o id na árvore de categorias e devolve { idCategoria, nome, pai }
function acharCategoria(arvore, idCategoria, pai = null) {
  for (const c of arvore || []) {
    if (c.idCategoria === idCategoria) return { idCategoria: c.idCategoria, nome: c.nome, pai };
    const achada = acharCategoria(c.subcategorias, idCategoria, { idCategoria: c.idCategoria, nome: c.nome });
    if (achada) return achada;
  }
  return null;
}

/**
 * GET /api/pecas/{id}/ofertas — a mesma peça (mesmo OEM, EAN ou SKU) em outras lojas, com preço e distância (BP1-10).
 * @returns {Promise<object[]>} itens no formato de GET /api/busca (servem para o card de peça)
 */
export async function listarOfertas(idPeca, local = {}) {
  if (USAR_SIMULACAO) return simularOfertas(idPeca, local);
  if (SIMULAR_FORA_DO_MVP) return []; // fora do MVP (comparar lojas): a seção fica vazia
  return api.get(`/pecas/${idPeca}/ofertas${parametrosDeLocal(local)}`);
}

/**
 * GET /api/pecas/{id}/alternativas — peças equivalentes para substituição (BP1-66).
 * @returns {Promise<object[]>} itens no formato de GET /api/busca
 */
export async function listarAlternativas(idPeca, local = {}) {
  if (USAR_SIMULACAO) return simularAlternativas(idPeca, local);
  if (SIMULAR_FORA_DO_MVP) return []; // fora do MVP: a seção fica vazia
  return api.get(`/pecas/${idPeca}/alternativas${parametrosDeLocal(local)}`);
}

/**
 * POST /api/pecas/{id}/aviso-disponibilidade — avisa o comprador quando a peça voltar ao estoque (BP1-52).
 * DELETE na mesma rota cancela o aviso. Acesso: logado.
 */
export async function pedirAvisoDisponibilidade(idPeca) {
  if (USAR_SIMULACAO || SIMULAR_FORA_DO_MVP) { await esperar(300); return null; } // rota ainda não existe na API
  return api.post(`/pecas/${idPeca}/aviso-disponibilidade`, {});
}

// "?cep=13010110" ou "?lat=..&lng=.." (só o que estiver preenchido)
function parametrosDeLocal(local = {}) {
  const params = new URLSearchParams();
  ['cep', 'lat', 'lng'].forEach((chave) => { if (local[chave]) params.set(chave, local[chave]); });
  return params.toString() ? `?${params}` : '';
}

// ---------------------------------------------------------------------------
// Simulação do detalhe público (apagar junto com simulacao-busca.js)
// ---------------------------------------------------------------------------

async function simularObterPecaPublica(idPeca, local) {
  const { pecasSimuladas, detalhesSimulados } = await import('./simulacao-busca.js');
  const { categoriasSimuladas } = await import('./simulacao.js');
  await esperar(350);
  const peca = pecasSimuladas.find((p) => p.idPeca === Number(idPeca));
  if (!peca) throw { status: 404, erro: 'NAO_ENCONTRADO', mensagem: 'Este anúncio não está mais disponível.' };

  const pai = categoriasSimuladas.find((c) => c.idCategoria === peca.idCategoria
    || c.subcategorias.some((s) => s.idCategoria === peca.idCategoria));
  const sub = pai?.subcategorias.find((s) => s.idCategoria === peca.idCategoria);
  const extra = detalhesSimulados?.[peca.idPeca] || {};
  const { distanciaKm, ...loja } = peca.loja;
  const { compatibilidade, publicadoEm, fotoUrl, idCategoria, ...dados } = peca;

  return {
    ...structuredClone(dados),
    descricao: extra.descricao || `${peca.titulo}. Peça ${peca.condicao === 'NOVA' ? 'nova' : peca.condicao.toLowerCase()} de origem ${peca.origem === 'NACIONAL' ? 'nacional' : 'importada'}. Confira código e aplicação com o vendedor.`,
    caracteristicas: extra.caracteristicas || '',
    categoria: sub ? { idCategoria: sub.idCategoria, nome: sub.nome, pai: { idCategoria: pai.idCategoria, nome: pai.nome } }
      : { idCategoria: pai?.idCategoria, nome: pai?.nome, pai: null },
    fotos: fotoUrl ? [{ idFoto: 1, url: fotoUrl }] : [],
    aplicacoes: (compatibilidade || []).map((v) => ({
      marca: v.marca, modelo: v.modelo, anoInicial: v.anoInicio, anoFinal: v.anoFim, versao: v.versao || '',
    })),
    loja: structuredClone(loja),
    distanciaKm: local.cep || local.lat ? distanciaKm : null,
    favorito: false,
    avisoDisponibilidade: false,
  };
}

// Converte a peça simulada para o formato de GET /api/busca (o mesmo do card de peça)
function paraItemDeBusca(p, local) {
  const { idLoja, nomeLoja, avaliacaoMedia, cidade, estado, distanciaKm } = p.loja;
  const { compatibilidade, publicadoEm, ...dados } = p;
  return {
    ...structuredClone(dados),
    loja: { idLoja, nomeLoja, avaliacaoMedia, cidade, estado },
    distanciaKm: local.cep || local.lat ? distanciaKm : null,
    favorito: false,
  };
}

async function simularOfertas(idPeca, local) {
  const { pecasSimuladas } = await import('./simulacao-busca.js');
  await esperar(300);
  const peca = pecasSimuladas.find((p) => p.idPeca === Number(idPeca));
  if (!peca) return [];
  const mesmoCodigo = (p) => (peca.codigoOem && p.codigoOem === peca.codigoOem)
    || (peca.codigoEan && p.codigoEan === peca.codigoEan);
  return pecasSimuladas
    .filter((p) => p.idPeca !== peca.idPeca && p.loja.idLoja !== peca.loja.idLoja && mesmoCodigo(p) && p.quantidadeEstoque > 0)
    .sort((a, b) => (a.precoPromocional ?? a.preco) - (b.precoPromocional ?? b.preco))
    .map((p) => paraItemDeBusca(p, local));
}

async function simularAlternativas(idPeca, local) {
  const { pecasSimuladas } = await import('./simulacao-busca.js');
  await esperar(300);
  const peca = pecasSimuladas.find((p) => p.idPeca === Number(idPeca));
  if (!peca) return [];
  // Simulação: mesma categoria ou mesmo veículo, sem repetir o mesmo código
  const modelos = new Set((peca.compatibilidade || []).map((v) => `${v.marca} ${v.modelo}`));
  return pecasSimuladas
    .filter((p) => p.idPeca !== peca.idPeca && p.quantidadeEstoque > 0
      && !(peca.codigoOem && p.codigoOem === peca.codigoOem)
      && (p.idCategoria === peca.idCategoria || (p.compatibilidade || []).some((v) => modelos.has(`${v.marca} ${v.modelo}`))))
    .slice(0, 6)
    .map((p) => paraItemDeBusca(p, local));
}