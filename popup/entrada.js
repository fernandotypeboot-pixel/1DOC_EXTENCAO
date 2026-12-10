import { listarEventos, salvarEventos } from '../lib/eventos.js';
import { montarRelatorio } from '../lib/recebimento.js';
import { lerDebug, limparDebug } from '../lib/debug.js';

const $ = (id) => document.getElementById(id);
const hoje = () => new Date().toLocaleDateString('sv-SE');

$('btnAbrir').addEventListener('click', () => chrome.runtime.openOptionsPage());

async function atualizarContador() {
  try {
    const eventos = await listarEventos();
    const r = montarRelatorio(eventos, { dia: hoje() });
    $('contador').textContent = `Hoje: ${r.resumo.entradas} entradas · ${r.resumo.saidas} saídas · ${r.resumo.emAberto} em aberto. No banco: ${eventos.length} evento(s).`;
  } catch (erro) {
    $('contador').textContent = `Erro: ${erro?.message ?? erro}`;
  }
}

$('btnDiagnosticar').addEventListener('click', async () => {
  const saida = $('diagnostico');
  try {
    const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!aba?.url || !/^https?:\/\//i.test(aba.url)) {
      saida.textContent = 'Abra uma aba do 1doc antes de diagnosticar.';
      return;
    }
    const [resultado] = await chrome.scripting.executeScript({
      target: { tabId: aba.id },
      func: () => ({
        url: location.href,
        tabelas: [...document.querySelectorAll('table')].map((t) => ({
          linhas: t.querySelectorAll('tr').length,
          celulas: t.querySelectorAll('td').length,
          cabecalhos: [...t.querySelectorAll('th')].map((h) =>
            String(h.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 10),
        })),
        totalCelulas: document.querySelectorAll('table tr td').length,
      }),
    });
    saida.textContent = JSON.stringify(resultado?.result ?? resultado, null, 2);
  } catch (erro) {
    saida.textContent = `Erro: ${erro?.message ?? erro}`;
  }
});

$('btnInjetar').addEventListener('click', async () => {
  try {
    const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!aba?.url || !/^https?:\/\//i.test(aba.url)) {
      $('diagnostico').textContent = 'Abra o 1doc antes de injetar.';
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: aba.id },
      files: ['content/listener.js'],
    });
    $('diagnostico').textContent = 'Leitor injetado na aba ativa. Clique em "Ver log" em instantes.';
  } catch (erro) {
    $('diagnostico').textContent = `Erro ao injetar: ${erro?.message ?? erro}`;
  }
});

$('btnInjetarProcesso').addEventListener('click', async () => {
  try {
    const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!aba?.url || !/^https?:\/\//i.test(aba.url)) {
      $('diagnostico').textContent = 'Abra o processo no 1doc antes de injetar.';
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: aba.id },
      files: ['content/processo.js'],
    });
    $('diagnostico').textContent = 'Leitor do processo injetado. Clique em "Ver log" em instantes.';
  } catch (erro) {
    $('diagnostico').textContent = `Erro ao injetar: ${erro?.message ?? erro}`;
  }
});

$('btnVerDebug').addEventListener('click', async () => {
  const linhas = await lerDebug();
  $('diagnostico').textContent = linhas.length
    ? linhas.map((l) => `${l.em} [${l.origem}] ${JSON.stringify(l.dados)}`).join('\n')
    : 'Log vazio. A extensão pode não ter sido recarregada.';
});

$('btnTestarGravacao').addEventListener('click', async () => {
  try {
    await salvarEventos([{
      id: crypto.randomUUID(),
      tipo: 'entrada',
      processo: 'TESTE-DEBUG/2026',
      assunto: 'Evento de teste',
      origemSigla: 'TESTE',
      lista: 'entrada',
      vistaEm: new Date().toISOString(),
      ultimaVisao: new Date().toISOString(),
      url: 'teste',
      estimado: true,
    }]);
    await atualizarContador();
    $('diagnostico').textContent = 'Evento de teste gravado. Se o contador subiu, o banco está funcionando.';
  } catch (erro) {
    $('diagnostico').textContent = `Erro ao gravar: ${erro?.message ?? erro}`;
  }
});

$('btnLimparDebug').addEventListener('click', async () => {
  await limparDebug();
  $('diagnostico').textContent = 'Log limpo.';
});

atualizarContador();
