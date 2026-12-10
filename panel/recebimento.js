import { listarEventos, limparEventos, limparDuplicatas, limparNumerosFalsos } from '../lib/eventos.js';
import { montarRelatorio, ciclosDoProcesso, fmtMinutos, removerSaidasSubstituidas } from '../lib/recebimento.js';
import { lerDebug, limparDebug } from '../lib/debug.js';
import { listarEventosNuvem } from '../lib/nuvem.js';

const $ = (id) => document.getElementById(id);

function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

function hoje() {
  return new Date().toLocaleDateString('sv-SE');
}

function fmtData(iso) {
  if (!iso) return '—';
  const data = new Date(iso);
  return Number.isNaN(data.getTime())
    ? String(iso)
    : data.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function aviso(texto, classe = '') {
  $('aviso').textContent = texto;
  $('aviso').className = `aviso ${classe}`;
}

function tabela(colunas, linhas, classes = {}) {
  if (!linhas.length) return '<p class="ajuda">Nada por aqui ainda.</p>';
  const cabecalho = colunas.map((c) => `<th>${esc(c)}</th>`).join('');
  const corpo = linhas.map((linha) => `<tr>${linha.map((celula, i) =>
    `<td${classes[i] ? ` class="${classes[i]}"` : ''}>${celula ?? ''}</td>`).join('')}</tr>`).join('');
  return `<div class="tabela"><table><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table></div>`;
}

function card(label, valor) {
  return `<div class="card"><strong>${esc(valor)}</strong><span>${esc(label)}</span></div>`;
}

function filtros() {
  return {
    dia: $('filtroDia').value,
    diaFim: $('filtroDiaFim').value,
    horaInicio: $('filtroHoraInicio').value,
    horaFim: $('filtroHoraFim').value,
    tipo: $('filtroTipo').value,
    busca: $('filtroBusca').value,
    operador: $('filtroOperador').value,
    pendenteCaptura: $('filtroPendente')?.checked ?? false,
    ocultarSemEntrada: $('filtroSemEntrada')?.checked ?? true,
  };
}

let eventosAtuais = [];

function primeiroNome(texto) {
  return String(texto ?? '').trim().split(/\s+/)[0]
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function nomeDaAbertura(entrada, saida) {
  const executor = primeiroNome(saida?.autor);
  const linha = (entrada?.visualizacoes ?? []).find((v) => primeiroNome(v.texto) === executor);
  if (linha) return String(linha.texto).trim().split(/\s+/).slice(0, 2).join(' ');
  if (entrada?.aberturaPor) return String(entrada.aberturaPor).trim().split(/\s+/).slice(0, 2).join(' ');
  return null;
}

function mostrarDetalhe(numero) {
  // Usa TODOS os eventos do processo — o filtro de dia pode esconder a entrada.
  const eventos = removerSaidasSubstituidas(eventosAtuais.filter((e) => e.processo === numero))
    .sort((a, b) => a.vistaEm.localeCompare(b.vistaEm));
  if (!eventos.length) return;

  const primeira = eventos.find((e) => e.tipo === 'entrada');
  const ciclos = ciclosDoProcesso(eventos);

  const blocos = ciclos.map((ciclo, indice) => {
    const nome = nomeDaAbertura(ciclo.entrada, ciclo.saida);
    const marcos = [
      { label: 'Entrou na caixa', valor: fmtData(ciclo.entrada.vistaEm) },
      {
        label: nome ? `Abriu o processo — ${nome}` : 'Abriu o processo',
        valor: ciclo.entrada.aberturaEm ? fmtData(ciclo.entrada.aberturaEm) : '—',
      },
      {
        label: 'Enviou para frente',
        valor: ciclo.saida ? fmtData(ciclo.saida.vistaEm) : '—',
      },
      {
        label: 'Tempo total (entrada → saída)',
        valor: ciclo.saida ? fmtMinutos(ciclo.tempo) : '—',
      },
      {
        label: 'Tempo de execução (abriu → enviou)',
        valor: ciclo.tempoExecucao != null ? fmtMinutos(ciclo.tempoExecucao) : '—',
      },
    ];
    const estado = ciclo.saida ? 'finalizado' : 'em aberto';
    const dia = fmtData(ciclo.entrada.vistaEm).split(',')[0];
    return `<h4 class="ciclo-titulo">Ciclo ${indice + 1} — ${esc(dia)} · ${esc(estado)}</h4>
      <div class="marcos">${marcos.map((m) =>
        `<div class="marco"><strong>${esc(m.valor)}</strong><span>${esc(m.label)}</span></div>`).join('')}</div>`;
  }).join('');

  $('detalheConteudo').innerHTML = `
    <h3><code>${esc(numero)}</code> — ${esc(primeira?.assunto ?? '')}</h3>
    ${blocos || '<p class="ajuda">Nenhum ciclo registrado.</p>'}
    ${tabela(['Quando', 'Ação', 'Quem', 'Sigla', 'Detalhe', 'Orig'], eventos.map((e) => [
      esc(fmtData(e.vistaEm)),
      e.tipo === 'entrada' ? '<span class="etiqueta">entrada</span>' : '<span class="etiqueta saida">saída</span>',
      esc(e.autor || '—'),
      esc(e.tipo === 'entrada' ? (e.origemSigla || '—') : (e.destinoSigla || '—')),
      esc(e.despacho ? `Despacho ${e.despacho}` : ''),
      e.estimado ? 'estimado' : 'exato',
    ]))}
  `;
  $('detalhe').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function render(relatorio) {
  const r = relatorio;
  $('resumo').innerHTML = [
    card('Entradas no período', r.resumo.entradas),
    card('Saídas confirmadas', r.resumo.saidasConfirmadas),
    card('Saídas estimadas', r.resumo.saidasEstimadas),
    card('Processos distintos', r.resumo.processosDistintos),
    card('Reentradas', r.resumo.reentradas),
    card('Em aberto', r.resumo.emAberto),
    card('Precisam abrir', r.resumo.precisaCaptura),
    card('Tempo total médio', r.resumo.tempoTotalMedio != null ? fmtMinutos(r.resumo.tempoTotalMedio) : '—'),
    card('Tempo de execução médio', r.resumo.tempoExecucaoMedio != null ? fmtMinutos(r.resumo.tempoExecucaoMedio) : '—'),
  ].join('');

  $('porSigla').textContent = r.resumo.porSiglaOrigem.length
    ? `Origem das entradas: ${r.resumo.porSiglaOrigem.map(([sigla, n]) => `${sigla} (${n})`).join(' · ')}`
    : '';

  const seletorOperador = $('filtroOperador');
  const operadorAtual = seletorOperador.value;
  seletorOperador.innerHTML = '<option value="">Todos</option>' +
    r.resumo.operadores.map((nome) => `<option value="${esc(nome)}">${esc(nome)}</option>`).join('');
  if (r.resumo.operadores.includes(operadorAtual)) seletorOperador.value = operadorAtual;

  $('tabelaProcessos').innerHTML = tabela(
    ['Processo', 'Assunto', 'Entradas', 'Saídas', 'Tempo total', 'Tempo de execução', 'Captura', 'Estado'],
    r.processos.map((p) => [
      `<span class="celula-processo"><button class="btn-copiar" data-copiar="${esc(p.numero)}" title="Copiar número">📋</button><button class="link-processo" data-processo="${esc(p.numero)}">${esc(p.numero)}</button></span>`,
      `<span class="assunto">${esc(p.assunto)}</span>`,
      p.entradas.length,
      p.saidas.length,
      esc(p.tempoTotalTexto),
      esc(p.tempoExecucaoTexto),
      p.precisaCaptura ? '<span class="etiqueta saida">abrir para capturar</span>' : '<span class="etiqueta">capturado</span>',
      p.estado === 'em aberto' ? '<span class="etiqueta">em aberto</span>' : '<span class="etiqueta saida">finalizado</span>',
    ]),
    { 1: 'assunto' },
  );

  $('geradoEm').textContent = `Atualizado em ${fmtData(new Date().toISOString())}`;
}

async function recarregar() {
  try {
    eventosAtuais = await listarEventosNuvem();
    aviso('Dados carregados do Supabase.', 'ok');
  } catch (erro) {
    eventosAtuais = await listarEventos();
    aviso(`Supabase indisponível (${erro?.message ?? erro}). Usando dados locais.`, 'erro');
  }
  render(montarRelatorio(eventosAtuais, filtros()));
}

async function copiarNumero(numero, botao) {
  try {
    await navigator.clipboard.writeText(numero);
  } catch {
    const campo = document.createElement('textarea');
    campo.value = numero;
    document.body.appendChild(campo);
    campo.select();
    document.execCommand('copy');
    campo.remove();
  }
  const original = botao.textContent;
  botao.textContent = '✓';
  setTimeout(() => { botao.textContent = original; }, 1000);
}

$('tabelaProcessos').addEventListener('click', (evento) => {
  const copiar = evento.target?.dataset?.copiar;
  if (copiar) {
    evento.stopPropagation();
    copiarNumero(copiar, evento.target);
    return;
  }
  const numero = evento.target?.dataset?.processo;
  if (numero) mostrarDetalhe(numero);
});

$('filtroDia').value = hoje();

$('btnAplicar').addEventListener('click', () => recarregar().catch((e) => aviso(e.message, 'erro')));
$('btnLimparFiltros').addEventListener('click', () => {
  for (const id of ['filtroDiaFim', 'filtroHoraInicio', 'filtroHoraFim', 'filtroTipo', 'filtroBusca']) $(id).value = '';
  $('filtroOperador').value = '';
  $('filtroPendente').checked = false;
  $('filtroSemEntrada').checked = true;
  $('filtroDia').value = hoje();
  recarregar().catch((e) => aviso(e.message, 'erro'));
});
$('btnAtualizar').addEventListener('click', () => recarregar().catch((e) => aviso(e.message, 'erro')));

$('btnLimparDuplicatas').addEventListener('click', async () => {
  try {
    const r = await limparDuplicatas();
    const f = await limparNumerosFalsos();
    await recarregar();
    aviso(`${r.removidas} saída(s) duplicada(s) e ${f.removidas} processo(s) falso(s) de data removido(s).`, 'ok');
  } catch (e) { aviso(e.message, 'erro'); }
});
$('btnLimpar').addEventListener('click', async () => {
  if (!confirm('Apagar todos os eventos registrados neste navegador?')) return;
  await limparEventos();
  await recarregar();
  aviso('Eventos apagados.', 'ok');
});

$('btnVerLog').addEventListener('click', async () => {
  const linhas = await lerDebug();
  $('log').textContent = linhas.length
    ? linhas.map((l) => `${l.em} [${l.origem}] ${JSON.stringify(l.dados)}`).join('\n')
    : 'Log vazio.';
});

$('btnLimparLog').addEventListener('click', async () => {
  await limparDebug();
  $('log').textContent = 'Log limpo.';
});

recarregar().catch((e) => aviso(e.message, 'erro'));
