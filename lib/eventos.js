// Banco local de eventos, espelhado no Supabase.
// Um processo pode entrar várias vezes no mesmo dia: registramos eventos,
// não números únicos.

const NOME_BANCO = 'doc-eventos-v1';
const VERSAO = 1;

// ID estável: a mesma leitura em qualquer computador gera o mesmo UUID.
// Eventos detectados na listagem usam o dia; eventos lidos na timeline usam
// o número do despacho e a hora exata.
export async function idEvento(processo, tipo, chave) {
  const bytes = new TextEncoder().encode(`${processo}|${tipo}|${chave}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const dia = (iso) => String(iso ?? '').slice(0, 10);

export function abrirBanco() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOME_BANCO, VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('eventos')) {
        const store = db.createObjectStore('eventos', { keyPath: 'id' });
        store.createIndex('vistaEm', 'vistaEm');
        store.createIndex('processo', 'processo');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Banco bloqueado: feche outras abas do painel.'));
  });
}

function pedir(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function comBanco(stores, modo, callback) {
  const db = await abrirBanco();
  try {
    return await new Promise((resolve, reject) => {
      let resultado;
      const tx = db.transaction(stores, modo);
      tx.oncomplete = () => resolve(resultado);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transação abortada.'));
      try {
        resultado = callback(tx);
      } catch (erro) {
        reject(erro);
        try { tx.abort(); } catch { /* já abortada */ }
      }
    });
  } finally {
    db.close();
  }
}

export async function listarEventos() {
  return comBanco(['eventos'], 'readonly', (tx) =>
    pedir(tx.objectStore('eventos').index('vistaEm').getAll()).then((itens) =>
      itens.sort((a, b) => a.vistaEm.localeCompare(b.vistaEm))));
}

export async function salvarEventos(itens) {
  if (!itens?.length) return;
  return comBanco(['eventos'], 'readwrite', (tx) => {
    const store = tx.objectStore('eventos');
    for (const item of itens) store.put(item);
  });
}

export async function limparEventos() {
  return comBanco(['eventos'], 'readwrite', (tx) => tx.objectStore('eventos').clear());
}

// Processos com 1 ou 2 dígitos antes da barra não existem no 1doc: nasceram
// do mês/ano de uma data ("29/11/2026" virou "11/2026") em linhas sem número.
export function ehNumeroFalso(numero) {
  return /^\d{1,2}\/\d{4}$/.test(String(numero ?? '').trim());
}

// Apaga localmente os processos falsos nascidos de datas. O service worker
// chama isto antes de espelhar, então cada máquina se autorrepara.
export async function limparNumerosFalsos() {
  const eventos = await listarEventos();
  const remover = eventos.filter((e) => ehNumeroFalso(e.processo)).map((e) => e.id);
  if (!remover.length) return { removidas: 0 };
  await comBanco(['eventos'], 'readwrite', (tx) => {
    const store = tx.objectStore('eventos');
    for (const id of remover) store.delete(id);
  });
  return { removidas: remover.length };
}

// Remove saídas duplicadas do mesmo ciclo, mantendo a exata (ou a mais antiga).
// Entradas são preservadas: reentradas do mesmo número são eventos distintos.
// Saídas órfãs (sem entrada ligada) são descartadas quando já existe uma saída
// ligada a uma entrada — era assim que as releituras de finalizados geravam
// quatro saídas falsas para o mesmo processo.
export async function limparDuplicatas() {
  const eventos = await listarEventos();
  const manter = new Set();
  const porProcesso = new Map();
  for (const evento of eventos) {
    if (!porProcesso.has(evento.processo)) porProcesso.set(evento.processo, []);
    porProcesso.get(evento.processo).push(evento);
  }

  const melhor = (lista) => [...lista].sort((a, b) => {
    if (a.estimado !== b.estimado) return a.estimado ? 1 : -1;
    return a.vistaEm.localeCompare(b.vistaEm);
  })[0];

  for (const lista of porProcesso.values()) {
    const entradas = lista.filter((e) => e.tipo === 'entrada');
    const saidas = lista.filter((e) => e.tipo === 'saida');
    for (const entrada of entradas) manter.add(entrada.id);

    const ligadas = saidas.filter((s) => s.entradaId);
    if (ligadas.length) {
      const porEntrada = new Map();
      for (const saida of ligadas) {
        if (!porEntrada.has(saida.entradaId)) porEntrada.set(saida.entradaId, []);
        porEntrada.get(saida.entradaId).push(saida);
      }
      for (const grupo of porEntrada.values()) manter.add(melhor(grupo).id);
    } else if (saidas.length) {
      manter.add(melhor(saidas).id);
    }
  }

  const remover = eventos.filter((e) => !manter.has(e.id)).map((e) => e.id);
  if (remover.length) {
    await comBanco(['eventos'], 'readwrite', (tx) => {
      const store = tx.objectStore('eventos');
      for (const id of remover) store.delete(id);
    });
  }
  return { removidas: remover.length };
}

function cicloAberto(eventos, numero) {
  return eventos.find((entrada) =>
    entrada.tipo === 'entrada' &&
    entrada.processo === numero &&
    !eventos.some((saida) => saida.tipo === 'saida' && saida.entradaId === entrada.id));
}

// Chamado pelo service worker sempre que uma listagem é carregada.
export async function registrarListagem({ lista, linhas, vistaEm, url }) {
  const eventos = await listarEventos();
  const novos = [];
  const atualizados = [];

  for (const linha of linhas ?? []) {
    const numero = String(linha.numero ?? '').trim();
    if (!numero) continue;

    if (lista === 'entrada') {
      const aberto = cicloAberto(eventos, numero);
      if (aberto) {
        // Mesmo número, mesma entrada: só atualiza a última visão.
        aberto.ultimaVisao = vistaEm;
        atualizados.push(aberto);
      } else {
        const entrada = {
          id: await idEvento(numero, 'entrada', dia(vistaEm)),
          tipo: 'entrada',
          processo: numero,
          assunto: linha.assunto ?? '',
          origemSigla: linha.origemSigla ?? '',
          lista: 'entrada',
          vistaEm,
          ultimaVisao: vistaEm,
          url,
          estimado: true,
        };
        eventos.push(entrada);
        novos.push(entrada);
      }
      continue;
    }

    // lista === 'arquivo' (finalizados). A saída atual é a última saída do
    // processo: se o processo não reentrou depois dela, a releitura da
    // listagem só atualiza a última visão — não cria outra (a mesma saída
    // física chegava a ficar gravada duas vezes: estimada + real).
    const aberto = cicloAberto(eventos, numero);
    const ultimaSaida = eventos
      .filter((s) => s.tipo === 'saida' && s.processo === numero)
      .sort((a, b) => a.vistaEm.localeCompare(b.vistaEm))
      .at(-1);
    const reentrou = Boolean(ultimaSaida) && eventos.some((e) =>
      e.tipo === 'entrada' && e.processo === numero &&
      Date.parse(e.vistaEm) > Date.parse(ultimaSaida.vistaEm));
    if (ultimaSaida && !aberto && !reentrou) {
      ultimaSaida.ultimaVisao = vistaEm;
      atualizados.push(ultimaSaida);
      continue;
    }
    const saida = {
      id: await idEvento(numero, 'saida', dia(vistaEm)),
      tipo: 'saida',
      processo: numero,
      assunto: linha.assunto ?? '',
      destinoSigla: linha.destinoSigla ?? '',
      entradaId: aberto?.id ?? null,
      lista: 'arquivo',
      vistaEm,
      ultimaVisao: vistaEm,
      url,
      estimado: true,
    };
    eventos.push(saida);
    novos.push(saida);
  }

  await salvarEventos([...novos, ...atualizados]);
  return { novos: novos.length, atualizados: atualizados.length };
}

// Chamado quando o usuário abre um processo (doc/ver): troca os horários
// estimados pelos horários exatos dos despachos e completa autor/destino.
export async function registrarProcesso({ numero, entrada, saida, aberturaEm, aberturaPor, visualizacoes, url }) {
  const eventos = await listarEventos();
  const atualizados = [];
  const novos = [];

  if (!numero) return { novos: 0, atualizados: 0 };

  const entradas = eventos.filter((e) => e.tipo === 'entrada' && e.processo === numero);
  let alvo = entradas.filter((e) =>
    !eventos.some((s) => s.tipo === 'saida' && s.entradaId === e.id)).at(-1) ?? entradas.at(-1) ?? null;

  // Se a listagem nunca registrou a entrada, cria-a a partir do despacho
  // lido na timeline. Assim o marco "Entrou na caixa" nunca fica em branco.
  if (!alvo && entrada?.dataHora) {
    const saidaExistente = eventos.find((s) => s.tipo === 'saida' && s.processo === numero);
    alvo = {
      id: await idEvento(numero, 'entrada', `despacho-${entrada.despacho ?? ''}-${entrada.dataHora}`),
      tipo: 'entrada',
      processo: numero,
      assunto: saidaExistente?.assunto ?? '',
      origemSigla: entrada.siglaOrigem ?? '',
      lista: 'entrada',
      vistaEm: entrada.dataHora,
      ultimaVisao: entrada.dataHora,
      url,
      estimado: false,
      despacho: entrada.despacho ?? null,
      autor: entrada.autor ?? '',
      aberturaEm: aberturaEm ?? null,
      aberturaPor: aberturaPor ?? null,
      visualizacoes: visualizacoes ?? [],
    };
    eventos.push(alvo);
    novos.push(alvo);
  } else if (alvo && entrada?.dataHora) {
    alvo.vistaEm = entrada.dataHora;
    alvo.ultimaVisao = entrada.dataHora;
    alvo.estimado = false;
    alvo.despacho = entrada.despacho ?? null;
    alvo.autor = entrada.autor ?? '';
    alvo.origemSigla = entrada.siglaOrigem || alvo.origemSigla;
    // Uma leitura com a tabela "Quem já visualizou?" fechada não pode apagar
    // a abertura lida antes, quando a tabela estava aberta.
    alvo.aberturaEm = aberturaEm ?? alvo.aberturaEm ?? null;
    alvo.aberturaPor = aberturaPor ?? alvo.aberturaPor ?? null;
    alvo.visualizacoes = visualizacoes?.length ? visualizacoes : (alvo.visualizacoes ?? []);
    atualizados.push(alvo);
  }

  if (saida?.dataHora) {
    let destino = eventos.find((s) => s.tipo === 'saida' && s.entradaId === alvo?.id);
    if (!destino) {
      destino = eventos.find((s) => s.tipo === 'saida' && s.processo === numero && !s.entradaId);
    }
    if (!destino) {
      destino = {
        id: await idEvento(numero, 'saida', `despacho-${saida.despacho ?? ''}-${saida.dataHora}`),
        tipo: 'saida',
        processo: numero,
        assunto: alvo?.assunto ?? '',
        entradaId: alvo?.id ?? null,
        lista: 'arquivo',
        url,
      };
      novos.push(destino);
    }
    destino.vistaEm = saida.dataHora;
    destino.ultimaVisao = saida.dataHora;
    destino.estimado = false;
    destino.despacho = saida.despacho ?? null;
    destino.autor = saida.autor ?? '';
    destino.destinoSigla = saida.siglaDestino ?? '';
    atualizados.push(destino);
  }

  await salvarEventos([...novos, ...atualizados]);
  return { novos: novos.length, atualizados: atualizados.length };
}
