// Injetado nas páginas doc/ver. Lê a timeline do processo aberto pelo usuário.
// Não clica em nada, não abre outros processos, não faz fetch e não atualiza
// a página. Somente leitura do DOM.

(function () {
  const params = new URLSearchParams(location.search);
  if (params.get('pg') !== 'doc/ver') return;

  let filaDebug = Promise.resolve();
  function dbg(origem, dados) {
    filaDebug = filaDebug.then(async () => {
      try {
        const r = await chrome.storage.local.get('debug1doc');
        const lista = Array.isArray(r.debug1doc) ? r.debug1doc : [];
        lista.push({ em: new Date().toISOString(), origem, dados });
        if (lista.length > 120) lista.splice(0, lista.length - 120);
        await chrome.storage.local.set({ debug1doc: lista });
      } catch { /* debug nunca quebra a leitura */ }
    }).catch(() => {});
  }

  const VARIANTES = new Map([
    ['SEFAZ-SPO', 'SEFAZ-SPEO'],
    ['SEFAZ-SPCO', 'SEFAZ-SPEO'],
    ['SEFAZ-SPED', 'SEFAZ-SPEO'],
    ['SEFAZ-SPEO-SUP', 'SEFAZ-SPEO'],
    ['SEFAZ-ST-SUPER', 'SEFAZ-ST'],
    ['SEFAZ-ST-SUP', 'SEFAZ-ST'],
  ]);

  function normalizarSigla(sigla) {
    const texto = String(sigla ?? '').toUpperCase().replace(/\s+/g, '').trim();
    return VARIANTES.get(texto) ?? texto;
  }

  const BASES = ['SEFAZ', 'SEMED', 'SEINFRA', 'SEMAD', 'SEGEP', 'CGM', 'GAP', 'SMS', 'GFMS'];

  function separarColadas(texto) {
    let resultado = String(texto ?? '').toUpperCase().replace(/\s*-\s*/g, '-');
    for (const base of BASES) {
      resultado = resultado.replace(new RegExp(`(?<=[A-Z])${base}\\b`, 'g'), ` ${base}`);
    }
    return resultado;
  }

  function extrairSiglas(texto) {
    const preparado = separarColadas(texto);
    const comHifen = preparado.match(/[A-Z]{2,}(?:-[A-Z]{2,})+/g) ?? [];
    const semHifen = BASES.filter((base) =>
      new RegExp(`\\b${base}\\b(?![-\\w])`).test(preparado));
    return [...new Set([...comHifen, ...semHifen].map(normalizarSigla))];
  }

  function dataHora(texto) {
    const m = String(texto ?? '').match(/(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    return `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] ?? '00'}`;
  }

  function limpo(texto, limite = 400) {
    return String(texto ?? '').replace(/\s+/g, ' ').trim().slice(0, limite);
  }

  function ehSpeo(siglas) {
    return siglas.some((s) => s === 'SEFAZ-SPEO' || /^SEFAZ-SPEO/.test(s));
  }

  function primeiroNome(texto) {
    return String(texto ?? '').trim().split(/\s+/)[0]
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function ler() {
    const corpo = limpo(document.body?.innerText ?? '', 200000);
    const numeroMatch = corpo.match(/Despacho\s+\d+\s*-\s*([\d.]+(?:\/\d+)?)/);
    const numero = numeroMatch?.[1] ?? '';

    let blocos = [...document.querySelectorAll('.desp_despacho')];
    if (!blocos.length) {
      blocos = [...document.querySelectorAll('div,section,article')].filter((el) =>
        /Despacho\s+\d+\s*-\s*[\d.]+/i.test(limpo(el.innerText, 300)));
    }

    const despachos = blocos.map((bloco) => {
      const texto = limpo(bloco.innerText, 3000);
      const cab = texto.match(/Despacho\s+(\d+)\s*-\s*([\d.]+(?:\/\d+)?)/i);
      const datas = [...texto.matchAll(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)/g)];
      const de = bloco.querySelector('.rf_de') ?? bloco.parentElement?.querySelector('.rf_de');
      const para = bloco.querySelector('.rf_para') ?? bloco.parentElement?.querySelector('.rf_para');
      const textoDe = limpo(de?.getAttribute('data-content') || de?.innerText || '', 200);
      const siglasDe = extrairSiglas(limpo(de?.innerText || '', 200));
      const siglasPara = extrairSiglas(limpo(para?.innerText || '', 300));
      return {
        bloco,
        despacho: cab?.[1] ?? null,
        numero: cab?.[2] ?? numero,
        tipo: /Respondido/i.test(texto) ? 'Respondido'
          : /Encaminhado/i.test(texto) ? 'Encaminhado' : '',
        em: datas.length ? dataHora(datas[0][0]) : null,
        todasDatas: datas.slice(0, 4).map((d) => d[0]),
        autor: textoDe,
        siglasDe,
        siglasPara,
        texto: texto.slice(0, 300),
      };
    }).filter((d) => d.despacho && d.em);

    dbg('processo:blocos', {
      numero,
      total: blocos.length,
      aproveitados: despachos.length,
      despachos: despachos.slice(0, 12).map(({ bloco: _ignorado, ...resto }) => resto),
    });

    // O mesmo número pode aparecer em vários despachos: pega o mais recente
    // de cada papel.
    const ordenados = [...despachos].sort((a, b) => (a.em ?? '').localeCompare(b.em ?? ''));
    const entrada = [...ordenados].reverse().find((d) =>
      ehSpeo(d.siglasPara) && !ehSpeo(d.siglasDe)) ?? null;
    const saida = [...ordenados].reverse().find((d) => ehSpeo(d.siglasDe)) ?? null;

    // "Quem já visualizou" — somente dentro do bloco do despacho de entrada,
    // e somente se a tabela já estiver aberta na tela. Nada de clicar.
    const escopo = entrada?.bloco ?? document;
    const candidatosBrutos = [
      ...(escopo.querySelectorAll?.('table tr') ?? []),
      ...[...(escopo.querySelectorAll?.('div,li,p') ?? [])].filter((el) =>
        /\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(limpo(el.innerText, 300)) && el.children.length < 6),
    ];
    dbg('processo:visualizacoesRaw', candidatosBrutos.slice(0, 20).map((el) =>
      limpo(el.innerText, 160)));

    const linhasTabela = candidatosBrutos.filter((tr) =>
      /\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(limpo(tr.innerText, 300)));
    const visualizacoes = linhasTabela.map((tr) => {
      const texto = limpo(tr.innerText, 300);
      const m = texto.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)/);
      return {
        texto: texto.slice(0, 200),
        em: m ? dataHora(m[0]) : null,
        siglas: extrairSiglas(texto),
      };
    }).filter((v) => v.em);

    // Validação: quem visualizou o despacho e bate com quem enviou o processo
    // é a pessoa que aparece em "Abriu o processo", no horário dela na lista.
    const nomeExecutor = primeiroNome(saida?.autor);
    const batida = nomeExecutor
      ? visualizacoes.find((v) => primeiroNome(v.texto) === nomeExecutor)
      : null;
    const aberturaEm = batida?.em ?? null;
    const aberturaPor = batida?.texto?.slice(0, 120) ?? null;

    dbg('processo:resultado', {
      numero,
      entrada: entrada && { despacho: entrada.despacho, em: entrada.em, autor: entrada.autor, sigla: entrada.siglasDe[0] ?? '' },
      saida: saida && { despacho: saida.despacho, em: saida.em, autor: saida.autor, sigla: saida.siglasPara[0] ?? '' },
      nomeExecutor,
      aberturaEm,
      aberturaPor,
      visualizacoes: visualizacoes.map((v) => v.texto.slice(0, 90)),
    });

    if (!numero || !entrada && !saida) return;

    chrome.runtime.sendMessage({
      tipo: 'PROCESSO_LIDO',
      numero,
      hash: params.get('hash') ?? '',
      entrada: entrada && {
        despacho: entrada.despacho,
        autor: entrada.autor,
        siglaOrigem: entrada.siglasDe.find((s) => s !== 'SEFAZ-SPEO') ?? entrada.siglasDe[0] ?? '',
        dataHora: entrada.em,
        texto: entrada.texto,
      },
      saida: saida && {
        despacho: saida.despacho,
        autor: saida.autor,
        siglaDestino: saida.siglasPara.find((s) => s !== 'SEFAZ-SPEO') ?? saida.siglasPara[0] ?? '',
        dataHora: saida.em,
        texto: saida.texto,
      },
      aberturaEm,
      aberturaPor,
      visualizacoes,
      url: location.href,
    }).then((resposta) => dbg('processo:resposta', resposta ?? null))
      .catch((erro) => dbg('processo:erro', String(erro?.message ?? erro)));
  }

  let timer = null;
  let ultimoHash = '';

  function agendar() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      // Só relê quando o conteúdo da tabela muda de fato (ex.: clique em
      // "Quem já visualizou?"). Não é polling: reage a mutação do DOM.
      const linhasComHora = [...document.querySelectorAll('table tr')]
        .map((tr) => limpo(tr.innerText, 300))
        .filter((texto) => /\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(texto));
      const hash = `${location.href}|${linhasComHora.join('~')}`;
      if (hash === ultimoHash) return;
      ultimoHash = hash;
      ler();
    }, 500);
  }

  if (document.readyState === 'complete') agendar();
  else window.addEventListener('load', agendar, { once: true });

  if (document.body) {
    new MutationObserver(agendar).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    });
  }

  setTimeout(agendar, 1500);
})();
