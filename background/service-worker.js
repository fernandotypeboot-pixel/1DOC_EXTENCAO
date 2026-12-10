// Recebe as leituras dos content scripts, grava no IndexedDB e espelha no
// Supabase. A leitura do DOM continua igual — muda só o destino dos eventos.

import { registrarListagem, registrarProcesso, listarEventos, limparNumerosFalsos } from '../lib/eventos.js';
import { registrarDebug } from '../lib/debug.js';
import { enviarEventos } from '../lib/nuvem.js';

registrarDebug('sw:inicio', { versao: 2, nuvem: true });

async function sincronizar() {
  try {
    // Processos falsos (nascidos de datas) saem do banco local antes do
    // espelhamento — senão a máquina os reenviaria para sempre.
    const limpeza = await limparNumerosFalsos();
    if (limpeza.removidas) registrarDebug('sw:falsosRemovidos', limpeza);
    const eventos = await listarEventos();
    const resultado = await enviarEventos(eventos);
    registrarDebug('sw:nuvem', resultado);
    return resultado;
  } catch (erro) {
    registrarDebug('sw:nuvemErro', String(erro?.message ?? erro));
    return null;
  }
}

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
    }).then(async (resultado) => {
      registrarDebug('sw:processoGravado', resultado);
      const nuvem = await sincronizar();
      responder({ ok: true, ...resultado, nuvem });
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
  }).then(async (resultado) => {
    registrarDebug('sw:gravado', resultado);
    const nuvem = await sincronizar();
    responder({ ok: true, ...resultado, nuvem });
  }).catch((erro) => {
    const texto = String(erro?.message ?? erro);
    registrarDebug('sw:erro', texto);
    responder({ ok: false, erro: texto });
  });
  return true;
});
