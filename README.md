# 1doc — Recebimento e tempos (SEFAZ-SPEO)

Extensão de navegador (Manifest V3) que mede o **tempo real** dos processos no departamento: quando entraram, quem operou, quanto tempo gastaram e para onde foram enviados. A contagem de processos não reflete o trabalho — o mesmo processo pode levar 10 minutos ou 3 horas, e pode entrar várias vezes no mesmo dia.

## Princípios

- A leitura é **automática no carregamento da tela** pelo usuário — não é `polling`, nem refresh automático.
- Apenas **leitura do DOM da página já aberta**. Sem `fetch`, `XMLHttpRequest` ou chamada de API fora da navegação normal.
- **Sem** abertura de processo por conta própria.
- **Sem** clique em "Quem já visualizou" — o clique gera requisição extra. Você clica; a extensão só lê a tabela se ela já estiver aberta.
- Gravação **local** (IndexedDB) com espelhamento no **Supabase**. Você aceitou o rastro dessa requisição; a restrição que importava era não ter robô navegando sem você ver.
- A **tag não é fonte de verdade** — ela pode ser retirada ou jamais aplicada. "Quem operou" vem do remetente do despacho de saída.
- Classificação por **sigla** (`SMS-SPSS`, `SEFAZ-SPEO`, `SEFAZ-ST`), não por nome por extenso.

## Banco de dados (Supabase)

Os eventos são gravados no IndexedDB e **espelhados** no Supabase via REST. O painel lê do Supabase e usa o IndexedDB como reserva se a internet falhar.

- Projeto: `https://vdumgwsfvpmeatukbqkx.supabase.co`
- Tabela: `public.eventos` — SQL em `docs/tabela-eventos.sql`
- Chave: `publishable` (pública por design). A `service_role` nunca entra na extensão.
- Políticas RLS liberam SELECT/INSERT/UPDATE/DELETE para `anon`.

O envio usa `Prefer: resolution=merge-duplicates`, então reenvios **atualizam** a linha pelo `id` — não duplicam.

## Painel web

Acessível de qualquer computador:.

```
https://1doc-recebimento.vercel.app/
```

Ele lê direto do Supabase, atualiza sozinho a cada 10 segundos quando a aba está visível, e é somente leitura — não grava, não apaga e não abre processos.

## Instalar

1. Chrome/Edge → `chrome://extensions` (ou `edge://extensions`).
2. Ativar **Modo desenvolvedor**.
3. **Carregar descompactado** → selecionar esta pasta.
4. A cada alteração nos arquivos, clique em **Recarregar** na extensão.

> Content scripts só entram quando a página carrega de novo. Se a aba do 1Doc já estava aberta antes de instalar/recarregar, dê **F5** nela.

## Como usar

1. Abra o 1Doc e entre em **Em aberto** (Processos Administrativos). A extensão lê a lista automaticamente.
2. Clique em **Finalizados**. A extensão lê as saídas automaticamente.
3. Abra um processo (navegação normal). A extensão lê a timeline e completa os marcos exatos.
4. No despacho de entrada, clique em **"Quem já visualizou? 2 ou mais pessoas"** e deixe a tabela aberta. É o único clique que depende de você — a extensão não clica.
5. Clique no ícone da extensão → **Abrir tela de recebimento**.
6. No painel, use os filtros de dia, horário, tipo e busca. Clique no **número do processo** para ver o detalhe.

## O que o painel mostra

- **Resumo do período**: entradas, saídas, processos distintos, reentradas e em aberto.
- **Origem das entradas** por sigla.
- **Processos capturados**: entradas, saídas, tempo registrado e estado.
- **Detalhe do processo** (clicando no número): os quatro marcos — entrou na caixa, abriu o processo, enviou para frente e estado — mais a tabela de eventos e a lista "Quem visualizou".
- **Debug**: log local da leitura, da mensagem e da gravação.
- **Limpar duplicatas**: remove saídas repetidas criadas por releituras antigas.

## Validação (processo 36.906/2026)

| Marco | Valor |
|---|---|
| Entrou na caixa | 10/12/2026 10:46 — despacho 38 — `SMS-SPSS` |
| Abriu o processo | 10/12/2026 11:09 — Lohaynne |
| Enviou para frente | 10/12/2026 11:12 — despacho 39 — `SEFAZ-ST` |
| Tempo | **26 minutos** |

"Quem abriu" é validado cruzando a lista "Quem já visualizou?" do despacho de entrada com **quem enviou o processo** (autor do despacho de saída).

## Regra de acumulação

A lista é um instante — pode mostrar 16 processos agora, mas terem entrado 50 no dia. A extensão acumula **eventos**:

- Cada aparição na caixa de entrada gera uma `entrada`, mesmo que o número já tenha aparecido antes.
- Cada aparição em finalizados gera uma `saída`, fechando o ciclo aberto daquele processo.
- O mesmo número pode entrar 23 vezes no dia — são 23 entradas, cada uma com sua saída e seu tempo.
- Se o processo continuou na caixa e a tela foi aberta de novo, **não** entra nova entrada — só atualiza a última visão.
- Reabrir a tela de finalizados **não** cria nova saída — só atualiza a última visão.

## Arquivos

```
manifest.json                  configuração e injeção dos leitores
background/service-worker.js   recebe leituras e grava no IndexedDB
content/listener.js            leitura das listagens (entrada e finalizados)
content/processo.js            leitura da timeline (doc/ver)
lib/eventos.js                 banco local e regra de ciclos
lib/recebimento.js             agregação e estatística diária
lib/debug.js                   log local (chrome.storage.local)
lib/nuvem.js                   integração REST com o Supabase
docs/tabela-eventos.sql        criação da tabela e políticas no Supabase
panel/recebimento.*            painel com filtros e detalhe do processo
popup/entrada.*                resumo do dia e botão para abrir o painel
docs/especificacao-extensao-relatorios.md   especificação completa
```

## Fora de escopo

Motivo da pendência; classificação "pagamento × devolução"; "Em lista" / "Em gerência"; selo "Respondido" como vínculo; tag como fonte de quem operou; clique automático em "Quem já visualizou"; abertura automática de processo; monitoramento em tempo real; envio de dados a servidor ou terceiros.

## Limitações

- **Sem backfill**: só entram os processos vistos a partir da instalação.
- Antes da leitura da timeline, a hora de saída é estimada pela aparição em finalizados.
- "Abriu o processo" depende da tabela "Quem já visualizou?" estar aberta na tela — a extensão não clica.
- Tempo no sistema ≠ tempo trabalhando (pode haver espera de documento ou retorno).
- A leitura depende do DOM real; as siglas são normalizadas para lidar com variações (`SEFAZ-ST-SUPER` → `SEFAZ-ST`).
