// Injetado automaticamente pelo manifest em páginas do 1doc.
// Lê apenas o DOM das listagens já abertas. Não faz fetch, não clica,
// não abre processo e não atualiza a página. O observer reage a mudanças
// reais da tela (troca de aba, tabela preenchida via script) — não é polling.

(function () {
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

  dbg('content:carga', { url: location.href });

  const VARIANTES = new Map([
    ['SEFAZ-SPO', 'SEFAZ-SPEO'],
    ['SEFAZ-SPCO', 'SEFAZ-SPEO'],
    ['SEFAZ-SPED', 'SEFAZ-SPEO'],
  ]);

  function normalizarSigla(sigla) {
    const texto = String(sigla ?? '').toUpperCase().replace(/\s+/g, '').trim();
    return VARIANTES.get(texto) ?? texto;
  }

  const BASES = ['SEFAZ', 'SEMED', 'SEINFRA', 'SEMAD', 'SEGEP', 'CGM', 'GAP', 'SMS', 'GFMS'];

  function separarColadas(texto) {
    let resultado = String(texto ?? '').toUpperCase();
    for (const base of BASES) {
      resultado = resultado.replace(new RegExp(`(?<=[A-Z])${base}\\b`, 'g'), ` ${base}`);
    }
    return resultado;
  }

  function extrairSiglas(texto) {
    const preparado = separarColadas(texto);
    const comHifen = preparado.match(/[A-Z]{2,}(?:-[A-Z]{2,})+/g) ?? [];
    // Siglas sem hífen só entram se estiverem isoladas — e apenas as da lista
    // conhecida, para não confundir palavras do assunto com setor.
    const semHifen = BASES.filter((base) =>
      new RegExp(`\\b${base}\\b(?![-\\w])`).test(preparado));
    return [...new Set([...comHifen, ...semHifen].map(normalizarSigla))];
  }

  function extrairNumero(texto) {
    // Datas completas (dd/mm/aaaa) não são número de processo. Sem remover,
    // "29/11/2026" virava o processo falso "11/2026" nas linhas sem número.
    const semDatas = String(texto ?? '').replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ');
    const encontrado = semDatas.match(/\d{1,3}(?:\.\d{3})*\/\d{4}/);
    return encontrado ? encontrado[0] : '';
  }

  function celulas(tr) {
    return [...tr.querySelectorAll('td,th')].map((c) =>
      String(c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim());
  }

  function ler() {
    const tabelas = [...document.querySelectorAll('table')];
    let melhor = null;
    for (const tabela of tabelas) {
      const linhas = [...tabela.querySelectorAll('tr')];
      const pontos = linhas.reduce((total, tr) => total + tr.querySelectorAll('td').length, 0);
      if (!melhor || pontos > melhor.pontos) melhor = { linhas, pontos };
    }
    if (!melhor || melhor.linhas.length < 2) {
      dbg('content:ler', { motivo: 'sem tabela', tabelas: tabelas.length });
      return [];
    }

    const primeira = celulas(melhor.linhas[0]);
    const ehCabecalho = melhor.linhas[0].querySelectorAll('th').length > 0 ||
      primeira.some((h) => /n[º°]|processo/i.test(h));
    const cabecalhos = ehCabecalho ? primeira : [];
    const iNumero = cabecalhos.findIndex((h) => /n[º°]|processo|n[úu]mero/i.test(h));
    const iDe = cabecalhos.findIndex((h) => /^de\b/i.test(h.trim()) || /remetente/i.test(h));
    const iPara = cabecalhos.findIndex((h) => /^para\b/i.test(h.trim()) || /destinat[aá]rio/i.test(h));
    const iAssunto = cabecalhos.findIndex((h) => /assunto/i.test(h));

    // Ordem observada nas telas: N° (0), De (1), Participantes (2), Para (3), Assunto (4).
    const col = (indice, c, fallback) =>
      indice >= 0 && indice < c.length ? c[indice] : (c[fallback] ?? '');

    const resultado = [];
    for (const tr of melhor.linhas.slice(ehCabecalho ? 1 : 0)) {
      const c = celulas(tr);
      if (!c.length) continue;
      const numero = extrairNumero(col(iNumero, c, 0));
      if (!numero) continue;
      const siglasDe = extrairSiglas(col(iDe, c, 1));
      const siglasPara = extrairSiglas(col(iPara, c, 3));
      resultado.push({
        numero,
        assunto: String(col(iAssunto, c, 4)).split(/\n/)[0].slice(0, 160),
        origemSigla: siglasDe.find((s) => s !== 'SEFAZ-SPEO') ?? siglasDe[0] ?? '',
        // Na caixa de entrada, o destino é sempre o nosso setor.
        // Na Parte 2 o destino real da saída vem do despacho.
        destinoSigla: caixaAtual === 'entrada' ? 'SEFAZ-SPEO' : '',
        siglasPara,
      });
    }
    dbg('content:ler', {
      tabelas: tabelas.length,
      linhas: melhor.linhas.length,
      cabecalhos,
      indices: { iNumero, iDe, iPara, iAssunto },
      extraidas: resultado.length,
      primeira: resultado[0] ?? null,
    });
    return resultado;
  }

  // N nem toda listagem vem com "caixa=" na URL. Quando não vem, descobre
  // a aba ativa pelo texto/classes na própria tela.
  function detectarCaixa(params) {
    const caixa = params.get('caixa');
    if (caixa === 'entrada' || caixa === 'arquivo') return caixa;

    const candidatos = [...document.querySelectorAll('a,button,li,span,div')].filter((el) => {
      const texto = String(el.innerText || '').replace(/\s+/g, ' ').trim();
      return /em aberto|finalizados|caixa de sa[ií]da/i.test(texto) && texto.length < 80;
    }).slice(0, 16);

    const info = candidatos.map((el) => ({
      texto: String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50),
      tag: el.tagName,
      classe: String(el.className ?? '').slice(0, 100),
      pai: String(el.parentElement?.className ?? '').slice(0, 100),
    }));
    dbg('content:abas', {
      encontradas: info,
      corpo: String(document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 400),
      iframes: [...document.querySelectorAll('iframe')].map((f) => f.src).slice(0, 5),
    });

    const ativo = candidatos.find((el) =>
      /activ|select|current|selecionad/i.test(`${el.className} ${el.parentElement?.className ?? ''}`));
    if (!ativo) {
      dbg('content:abaAtiva', { motivo: 'nenhuma aba com classe ativa' });
      return null;
    }
    const texto = String(ativo.innerText || '').replace(/\s+/g, ' ').trim();
    dbg('content:abaAtiva', { texto, classe: String(ativo.className ?? '') });
    if (/^em aberto/i.test(texto)) return 'entrada';
    if (/^finalizados/i.test(texto)) return 'arquivo';
    return null;
  }

  let timer = null;
  let caixaAtual = null;
  let ultimoHash = '';

  function verificar() {
    const params = new URLSearchParams(location.search);
    const pagina = params.get('pg');
    const caixa = detectarCaixa(params);
    if (pagina !== 'doc/listar' || !caixa) {
      dbg('content:verificar', { motivo: 'sem caixa identificada', pagina, caixa, url: location.href });
      return;
    }
    caixaAtual = caixa;
    const linhas = ler();
    if (!linhas.length) return;
    const hash = `${caixa}|${linhas.map((l) => l.numero).join(',')}`;
    if (hash === ultimoHash) {
      dbg('content:inalterado', { lista: caixa, linhas: linhas.length });
      return;
    }
    ultimoHash = hash;
    dbg('content:enviar', { lista: caixa === 'arquivo' ? 'arquivo' : 'entrada', linhas: linhas.length });
    chrome.runtime.sendMessage({
      tipo: 'LISTAGEM_LIDA',
      lista: caixa === 'arquivo' ? 'arquivo' : 'entrada',
      linhas,
      vistaEm: new Date().toISOString(),
      url: location.href,
    }).then((resposta) => {
      dbg('content:resposta', resposta ?? null);
    }).catch((erro) => {
      dbg('content:erro', String(erro?.message ?? erro));
    });
  }

  function agendar() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; verificar(); }, 600);
  }

  if (document.readyState === 'complete') agendar();
  else window.addEventListener('load', agendar, { once: true });

  if (document.body) {
    new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true });
  }

  setTimeout(agendar, 1500);
})();
