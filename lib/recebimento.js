// Agregação dos eventos para a tela de recebimento.

const VARIANTES = new Map([
  ['SEFAZ-SPO', 'SEFAZ-SPEO'],
  ['SEFAZ-SPCO', 'SEFAZ-SPEO'],
  ['SEFAZ-SPED', 'SEFAZ-SPEO'],
]);

export function normalizarSigla(sigla) {
  const texto = String(sigla ?? '').toUpperCase().replace(/\s+/g, '').trim();
  return VARIANTES.get(texto) ?? texto;
}

export function extrairSiglas(texto) {
  const bruto = String(texto ?? '').toUpperCase().match(/[A-Z]{2,}(?:-[A-Z]{2,})+/g) ?? [];
  return [...new Set(bruto.map(normalizarSigla))];
}

export function extrairNumero(texto) {
  // Mesma regra do listener: datas completas (dd/mm/aaaa) não são processo.
  const semDatas = String(texto ?? '').replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ');
  const encontrado = semDatas.match(/\d{1,3}(?:\.\d{3})*\/\d{4}/);
  return encontrado ? encontrado[0] : '';
}

export function diaDe(iso) {
  return String(iso ?? '').slice(0, 10);
}

export function horaDe(iso) {
  return String(iso ?? '').slice(11, 16);
}

function minutosEntre(inicio, fim) {
  const a = Date.parse(inicio);
  const b = Date.parse(fim);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60000);
}

function fmtMinutos(valor) {
  if (valor == null || !Number.isFinite(valor)) return '—';
  const total = Math.round(valor);
  if (total < 60) return `${total} min`;
  const horas = Math.floor(total / 60);
  const resto = total % 60;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

// Cada entrada abre um ciclo; a saída seguinte (ligada ou cronologicamente
// posterior) fecha esse ciclo. O mesmo número pode ter vários ciclos no dia.
export function ciclosDoProcesso(eventos) {
  const entradas = (eventos ?? []).filter((e) => e.tipo === 'entrada')
    .sort((a, b) => a.vistaEm.localeCompare(b.vistaEm));
  const saidas = (eventos ?? []).filter((e) => e.tipo === 'saida')
    .sort((a, b) => a.vistaEm.localeCompare(b.vistaEm));
  const usadas = new Set();

  return entradas.map((entrada) => {
    let saida = saidas.find((s) => s.entradaId === entrada.id && !usadas.has(s.id));
    if (!saida) {
      saida = saidas.find((s) => !usadas.has(s.id) &&
        Date.parse(s.vistaEm) >= Date.parse(entrada.vistaEm));
    }
    if (saida) usadas.add(saida.id);
    return {
      entrada,
      saida,
      tempo: saida ? minutosEntre(entrada.vistaEm, saida.vistaEm) : null,
      tempoFila: entrada.aberturaEm ? minutosEntre(entrada.vistaEm, entrada.aberturaEm) : null,
      tempoExecucao: saida && entrada.aberturaEm
        ? minutosEntre(entrada.aberturaEm, saida.vistaEm)
        : null,
    };
  });
}

function media(valores) {
  const bons = valores.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!bons.length) return null;
  return Math.round((bons.reduce((a, b) => a + b, 0) / bons.length) * 10) / 10;
}

// A mesma saída física pode estar gravada duas vezes: a estimada (a listagem
// de finalizados foi lida antes do despacho) e a real (lida na timeline do
// processo, talvez em outra máquina). Aqui a estimada que já foi substituída
// por uma real deixa de contar — sem apagar nada da base.
export function removerSaidasSubstituidas(eventos) {
  const porProcesso = new Map();
  for (const evento of eventos ?? []) {
    if (!porProcesso.has(evento.processo)) porProcesso.set(evento.processo, []);
    porProcesso.get(evento.processo).push(evento);
  }
  const substituida = (estimada) => {
    const lista = porProcesso.get(estimada.processo) ?? [];
    const ultimaReal = lista
      .filter((s) => s.tipo === 'saida' && !s.estimado &&
        Date.parse(s.vistaEm) <= Date.parse(estimada.vistaEm))
      .sort((a, b) => a.vistaEm.localeCompare(b.vistaEm))
      .at(-1);
    if (!ultimaReal) return false;
    // Se o processo reentrou entre a saída real e a estimada, a estimada
    // representa a saída nova e continua valendo.
    return !lista.some((e) => e.tipo === 'entrada' &&
      Date.parse(e.vistaEm) > Date.parse(ultimaReal.vistaEm) &&
      Date.parse(e.vistaEm) < Date.parse(estimada.vistaEm));
  };
  return (eventos ?? []).filter((e) =>
    !(e.tipo === 'saida' && e.estimado && substituida(e)));
}

export function montarRelatorio(eventos, filtros = {}) {
  const dia = filtros.dia ?? '';
  const diaFim = filtros.diaFim ?? '';
  const horaInicio = filtros.horaInicio ?? '';
  const horaFim = filtros.horaFim ?? '';
  const tipo = filtros.tipo ?? '';
  const busca = String(filtros.busca ?? '').toLowerCase().trim();

  const filtrados = removerSaidasSubstituidas(
    (eventos ?? []).filter((evento) => {
      if (dia && diaDe(evento.vistaEm) < dia) return false;
      if (diaFim && diaDe(evento.vistaEm) > diaFim) return false;
      const hora = horaDe(evento.vistaEm);
      if (horaInicio && hora < horaInicio) return false;
      if (horaFim && hora > horaFim) return false;
      if (tipo && evento.tipo !== tipo) return false;
      if (busca) {
        const alvo = `${evento.processo} ${evento.assunto} ${evento.origemSigla ?? ''} ${evento.destinoSigla ?? ''}`.toLowerCase();
        if (!alvo.includes(busca)) return false;
      }
      return true;
    }).sort((a, b) => a.vistaEm.localeCompare(b.vistaEm)));

  const entradas = filtrados.filter((e) => e.tipo === 'entrada');
  const saidas = filtrados.filter((e) => e.tipo === 'saida');

  const processosMap = new Map();
  for (const evento of filtrados) {
    let processo = processosMap.get(evento.processo);
    if (!processo) {
      processo = {
        numero: evento.processo,
        assunto: evento.assunto ?? '',
        entradas: [],
        saidas: [],
      };
      processosMap.set(evento.processo, processo);
    }
    if (evento.tipo === 'entrada') processo.entradas.push(evento);
    else processo.saidas.push(evento);
  }

  const processos = [...processosMap.values()].map((p) => {
    const ciclos = ciclosDoProcesso(filtrados.filter((e) => e.processo === p.numero));
    const ultimo = filtrados.filter((e) => e.processo === p.numero).at(-1);
    const tempoTotal = ciclos.reduce((total, ciclo) => total + (ciclo.tempo ?? 0), 0);
    const tempoExecucao = ciclos.reduce((total, ciclo) => total + (ciclo.tempoExecucao ?? 0), 0);
    return {
      ...p,
      ciclos,
      estado: ultimo?.tipo === 'saida' ? 'finalizado' : 'em aberto',
      tempoTotal,
      tempoTotalTexto: fmtMinutos(tempoTotal),
      tempoExecucao,
      tempoExecucaoTexto: tempoExecucao ? fmtMinutos(tempoExecucao) : '—',
      // Precisa abrir quando há saída mas ainda não se leu a abertura do
      // ciclo (ou a saída veio só da listagem, sem despacho lido).
      precisaCaptura: ciclos.some((c) => c.saida &&
        (c.entrada?.aberturaEm == null || c.saida.estimado)),
    };
  }).sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));

  let processosFinais = processos;
  let eventosFinais = filtrados;
  if (filtros.pendenteCaptura) {
    processosFinais = processos.filter((p) => p.precisaCaptura);
    const numeros = new Set(processosFinais.map((p) => p.numero));
    eventosFinais = filtrados.filter((e) => numeros.has(e.processo));
  }
  // Processos que saíram sem a extensão ter visto a entrada não têm tempo
  // nenhum para calcular — por padrão ficam fora da tabela e dos cartões.
  if (filtros.ocultarSemEntrada) {
    processosFinais = processosFinais.filter((p) => p.entradas.length > 0);
    const numeros = new Set(processosFinais.map((p) => p.numero));
    eventosFinais = eventosFinais.filter((e) => numeros.has(e.processo));
  }

  const operadores = [...new Set(filtrados
    .filter((e) => e.tipo === 'saida' && String(e.autor ?? '').trim())
    .map((e) => String(e.autor).replace(/\s+/g, ' ').trim()))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  if (filtros.operador) {
    const alvo = filtros.operador.toLowerCase();
    processosFinais = processosFinais.filter((p) =>
      p.saidas.some((s) => String(s.autor ?? '').toLowerCase().includes(alvo)));
    const numeros = new Set(processosFinais.map((p) => p.numero));
    eventosFinais = eventosFinais.filter((e) => numeros.has(e.processo));
  }

  const entradasFinais = eventosFinais.filter((e) => e.tipo === 'entrada');
  const saidasFinais = eventosFinais.filter((e) => e.tipo === 'saida');

  const porSiglaOrigem = new Map();
  for (const entrada of entradasFinais) {
    const sigla = entrada.origemSigla || '—';
    porSiglaOrigem.set(sigla, (porSiglaOrigem.get(sigla) ?? 0) + 1);
  }

  return {
    eventos: eventosFinais,
    processos: processosFinais,
    resumo: {
      entradas: entradasFinais.length,
      saidas: saidasFinais.length,
      saidasConfirmadas: saidasFinais.filter((e) => !e.estimado).length,
      saidasEstimadas: saidasFinais.filter((e) => e.estimado).length,
      processosDistintos: processosFinais.length,
      reentradas: Math.max(0, entradasFinais.length - processosFinais.length),
      emAberto: processosFinais.filter((p) => p.estado === 'em aberto').length,
      precisaCaptura: processosFinais.filter((p) => p.precisaCaptura).length,
      operadores,
      tempoTotalMedio: media(processosFinais.flatMap((p) => p.ciclos.map((c) => c.tempo))),
      tempoExecucaoMedio: media(processosFinais.flatMap((p) => p.ciclos.map((c) => c.tempoExecucao))),
      porSiglaOrigem: [...porSiglaOrigem.entries()].sort((a, b) => b[1] - a[1]),
    },
  };
}

export { fmtMinutos };
