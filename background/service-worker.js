// Recebe as leituras dos content scripts e grava no IndexedDB da extensão.
// Não faz requisições de rede nem abre abas.

import { registrarListagem, registrarProcesso } from '../lib/eventos.js';
import { registrarDebug } from '../lib/debug.js';

registrarDebug('sw:inicio', { versao: 1 });

chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
  if (mensagem?.tipo === 'PROCESSO_LIDO') {
    registrarDebug('sw:processoRecebido', {
      numero: mensagem.numero,
      entrada: mensagem.entrada?.dataHora ?? null,
      saida: mensagem.saida?.dataHora ?? null,
      abertura: mensagem.aberturaEm ?? null,
    });
    registrarProcesso({
      numero: mensagem.numero,
      entrada: mensagem.entrada,
      saida: mensagem.saida,
      aberturaEm: mensagem.aberturaEm,
      aberturaPor: mensagem.aberturaPor,
      visualizacoes: mensagem.visualizacoes,
      url: mensagem.url ?? '',
    }).then((resultado) => {
      registrarDebug('sw:processoGravado', resultado);
      responder({ ok: true, ...resultado });
    }).catch((erro) => {
      const texto = String(erro?.message ?? erro);
      registrarDebug('sw:processoErro', texto);
      responder({ ok: false, erro: texto });
    });
    return true;
  }

  if (mensagem?.tipo !== 'LISTAGEM_LIDA') return false;
  registrarDebug('sw:recebido', {
    lista: mensagem.lista,
    linhas: mensagem.linhas?.length ?? 0,
    url: mensagem.url,
    aba: remetente?.tab?.id ?? null,
  });
  registrarListagem({
    lista: mensagem.lista,
    linhas: mensagem.linhas ?? [],
    vistaEm: mensagem.vistaEm ?? new Date().toISOString(),
    url: mensagem.url ?? '',
  }).then((resultado) => {
    registrarDebug('sw:gravado', resultado);
    responder({ ok: true, ...resultado });
  }).catch((erro) => {
    const texto = String(erro?.message ?? erro);
    registrarDebug('sw:erro', texto);
    responder({ ok: false, erro: texto });
  });
  return true;
});
