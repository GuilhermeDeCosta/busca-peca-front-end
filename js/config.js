/* =========================================================
   CONFIGURAÇÃO DO FRONT • js/config.js
   ÚNICO lugar com o endereço da API. Nenhum outro arquivo deve ter
   "localhost:8080" ou o endereço do Railway escrito.

   - No computador (Live Server em http://localhost:5500): chama a API local
     em http://localhost:8080/api.
   - No site publicado (Vercel): chama "/api" no PRÓPRIO endereço do site.
     O vercel.json repassa /api/... para a API no Railway. Assim o cookie de
     login (BP_SESSAO) fica no domínio do site e o navegador o envia sempre.

   Como é carregado:
   - Toda página HTML tem <script src=".../js/config.js"></script> no <head>,
     antes dos outros scripts (os scripts comuns leem window.API_URL).
   - O js/api.js também importa este arquivo, então as páginas que só usam
     módulos funcionam mesmo se a tag faltar.
   ========================================================= */
(function () {
  const local = window.location.hostname === 'localhost';

  window.API_URL = local ? 'http://localhost:8080/api' : '/api';
})();
