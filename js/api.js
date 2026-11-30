/* =========================================================
   CLIENTE DA API • js/api.js
   Único arquivo que fala com a API (ADR-014).
   Código do PDF "Busca Peça API: guia do time", seção "Como o front chama a API".

   Três cuidados em toda chamada:
   1. credentials: 'include'  → o navegador envia o cookie HttpOnly do login
   2. CSRF em POST/PUT/PATCH/DELETE → cabeçalho X-XSRF-TOKEN (token buscado em GET /auth/csrf)
   3. Abrir o front em http://localhost:5500 (nunca 127.0.0.1:5500)

   O endereço da API vem de js/config.js (único lugar com o endereço).

   Uso (só em scripts type="module"):
     import { api } from '../api.js';
     const categorias = await api.get('/categorias');
     // Para poder cancelar (ex.: autopreenchimento), passe um signal:
     const dados = await api.get('/pecas/autopreenchimento?...', { signal: controle.signal });
     // Envio demorado (ex.: fotos), com tempo limite maior que o padrão de 15 s:
     await api.post('/pecas/12/fotos', formulario, { tempoLimiteMs: 120000 });
   Em erro, rejeita com { status, erro, mensagem, campos: [{ campo, mensagem }] }.
   Se a chamada for cancelada pelo signal, rejeita com o AbortError do próprio fetch.
   ========================================================= */

import './config.js';

const API_URL = window.API_URL;

const TEMPO_LIMITE_MS = 15000;

let tokenCsrf = null; // só em memória

async function chamar(metodo, rota, corpo, opcoes = {}, jaTentou = false) {
  // Um único controle cancela o fetch: pelo tempo limite OU pelo signal de quem chamou
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), opcoes.tempoLimiteMs ?? TEMPO_LIMITE_MS);
  const sinalExterno = opcoes.signal;
  const repassarCancelamento = () => controle.abort();
  if (sinalExterno?.aborted) controle.abort();
  sinalExterno?.addEventListener('abort', repassarCancelamento);

  try {
    const headers = { Accept: 'application/json' };
    const ehForm = corpo instanceof FormData;
    if (corpo && !ehForm) headers['Content-Type'] = 'application/json';

    if (metodo !== 'GET') {
      if (!tokenCsrf) {
        const r = await fetch(API_URL + '/auth/csrf', { credentials: 'include', signal: controle.signal });
        tokenCsrf = (await r.json()).token;
      }
      headers['X-XSRF-TOKEN'] = tokenCsrf;
    }

    const resposta = await fetch(API_URL + rota, {
      method: metodo,
      credentials: 'include',
      headers,
      signal: controle.signal,
      body: corpo ? (ehForm ? corpo : JSON.stringify(corpo)) : undefined,
    });

    const dados = resposta.status === 204 ? null : await resposta.json().catch(() => null);

    // Token CSRF vencido: busca outro e repete uma vez
    if (resposta.status === 403 && dados?.erro === 'CSRF_INVALIDO' && !jaTentou) {
      tokenCsrf = null;
      return chamar(metodo, rota, corpo, opcoes, true);
    }

    if (!resposta.ok) throw dados || { status: resposta.status, mensagem: 'Não foi possível concluir.' };
    return dados;
  } finally {
    clearTimeout(timer);
    sinalExterno?.removeEventListener('abort', repassarCancelamento);
  }
}

// opcoes = { signal, tempoLimiteMs } (opcionais) em todos os métodos
export const api = {
  get: (rota, opcoes) => chamar('GET', rota, undefined, opcoes),
  post: (rota, corpo, opcoes) => chamar('POST', rota, corpo, opcoes),
  put: (rota, corpo, opcoes) => chamar('PUT', rota, corpo, opcoes),
  patch: (rota, corpo, opcoes) => chamar('PATCH', rota, corpo, opcoes),
  delete: (rota, opcoes) => chamar('DELETE', rota, undefined, opcoes),
};