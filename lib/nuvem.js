// Integração com a REST API do Supabase.
// A chave publishable é pública por design (a service_role nunca entra aqui).

const URL_BASE = 'https://vdumgwsfvpmeatukbqkx.supabase.co/rest/v1';
const CHAVE = 'sb_publishable_Yd9Q4UknDO7OPJeJYvZnaw_9UWrnGGG';

function cabecalhos(upsert = false) {
  return {
    apikey: CHAVE,
    Authorization: `Bearer ${CHAVE}`,
    'Content-Type': 'application/json',
    ...(upsert ? { Prefer: 'resolution=merge-duplicates,return=minimal' } : {}),
  };
}

function paraLinha(e) {
  return {
    id: e.id,
    tipo: e.tipo,
    processo: e.processo,
    assunto: e.assunto ?? null,
    lista: e.lista ?? null,
    origem_sigla: e.origemSigla ?? null,
    destino_sigla: e.destinoSigla ?? null,
    vista_em: e.vistaEm ?? null,
    ultima_visao: e.ultimaVisao ?? null,
    entrada_id: e.entradaId ?? null,
    estimado: e.estimado ?? true,
    despacho: e.despacho ?? null,
    autor: e.autor ?? null,
    abertura_em: e.aberturaEm ?? null,
    abertura_por: e.aberturaPor ?? null,
    visualizacoes: e.visualizacoes ?? null,
    url: e.url ?? null,
    atualizado_em: new Date().toISOString(),
  };
}

function paraEvento(l) {
  return {
    id: l.id,
    tipo: l.tipo,
    processo: l.processo,
    assunto: l.assunto ?? '',
    lista: l.lista ?? '',
    origemSigla: l.origem_sigla ?? '',
    destinoSigla: l.destino_sigla ?? '',
    vistaEm: l.vista_em,
    ultimaVisao: l.ultima_visao ?? l.vista_em,
    entradaId: l.entrada_id ?? null,
    estimado: l.estimado ?? true,
    despacho: l.despacho ?? null,
    autor: l.autor ?? '',
    aberturaEm: l.abertura_em ?? null,
    aberturaPor: l.abertura_por ?? null,
    visualizacoes: l.visualizacoes ?? [],
    url: l.url ?? '',
  };
}

// Upsert pelo id: reenvios atualizam a mesma linha em vez de duplicar.
export async function enviarEventos(eventos) {
  if (!eventos?.length) return { enviados: 0 };
  const resposta = await fetch(`${URL_BASE}/eventos`, {
    method: 'POST',
    headers: cabecalhos(true),
    body: JSON.stringify(eventos.map(paraLinha)),
  });
  if (!resposta.ok) {
    throw new Error(`Supabase ${resposta.status}: ${(await resposta.text()).slice(0, 200)}`);
  }
  return { enviados: eventos.length };
}

export async function listarEventosNuvem() {
  const resposta = await fetch(
    `${URL_BASE}/eventos?select=*&order=vista_em.asc`,
    { headers: cabecalhos() },
  );
  if (!resposta.ok) {
    throw new Error(`Supabase ${resposta.status}: ${(await resposta.text()).slice(0, 200)}`);
  }
  const linhas = await resposta.json();
  return (linhas ?? []).map(paraEvento);
}
