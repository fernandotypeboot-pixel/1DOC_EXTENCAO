# Especificação — recebimento, operação, tempo e destino (1doc / SEFAZ-SPEO)

> Substitui a versão anterior (fotos periódicas, marcos T0/T1/T2/T3 e marcação por tag). O modelo antigo contava processos e dependia da tag — que não é confiável: alguém pode pegar o processo, resolver e passar para frente sem tag.

## 1. Objetivo

Medir o tempo real dos processos na SEFAZ-SPEO: **quando entraram, quem operou, quanto tempo gastaram e para onde foram enviados**. A contagem de processos não reflete o trabalho — o mesmo processo pode levar 10 minutos ou 3 horas, e pode entrar várias vezes no mesmo dia.

## 2. Princípios

- A leitura é **automática no carregamento da tela** pelo próprio usuário — não é `polling`, nem refresh automático.
- Apenas **leitura do DOM da página já aberta**. Sem `fetch`, `XMLHttpRequest` ou chamada de API fora da navegação normal.
- **Sem** abertura de processo por conta própria e **sem** clique em "Quem já visualizou" (o clique gera requisição extra).
- Gravação **local** (IndexedDB) com espelhamento no **Supabase** via REST. O rastro dessa requisição foi aceito; a restrição mantida é não ter robô navegando sem o usuário ver.
- A chave `publishable` do Supabase é pública por design; a `service_role` nunca entra na extensão.
- A **tag não é fonte de verdade**; "quem operou" vem do remetente do despacho de saída.
- Classificação por **sigla** (`SMS-SPSS`, `SEFAZ-SPEO`, `SEFAZ-ST`), não por nome por extenso.
- Não se classifica o motivo da saída: **devolução para corrigir** e **encaminhamento para seguir o trâmite** são ambos saída.

## 3. Acumulação de eventos

A lista é um instante — pode mostrar 14 processos agora, mas terem entrado 50 no dia. A extensão **acumula eventos** ao longo do dia:

- Cada aparição na caixa de entrada gera um evento `entrada`, **mesmo que o número já tenha aparecido antes**.
- Cada aparição em finalizados gera um evento `saída`, fechando o ciclo aberto daquele processo.
- O mesmo número pode entrar **23 vezes no dia** — são 23 entradas, cada uma com sua saída e seu tempo.
- Se o processo **continuou na caixa** e a tela foi aberta de novo, **não** entra nova entrada: apenas se atualiza a última visão. Só vira entrada nova se houver uma saída registrada antes.

### Exemplo validado

```
3:29  → entrada na caixa        quem mandou: [sigla de origem]
4:10  → Fernando abriu o processo
4:50  → Fernando despachou para o destino X
5:00  → voltou corrigido         nova entrada do mesmo número
```

| Trecho | Duração |
|---|---|
| 3:29 → 4:10 | 41 min parado na caixa |
| 4:10 → 4:50 | 40 min de execução |
| 3:29 → 4:50 | 81 min de ciclo |
| 4:50 → 5:00 | 10 min fora, até voltar |

## 4. Quatro marcos

| Marco | Significado | Onde é lido |
|---|---|---|
| Entrada | processo caiu na caixa; quem mandou e sigla de origem | listagem Em aberto |
| Abertura | operador abriu o processo | timeline (Parte 2) — validação: na lista "Quem já visualizou?" do despacho de entrada, a linha cujo nome bate com **quem enviou o processo** (autor do despacho de saída) define a pessoa e o horário |
| Saída | operador despachou para frente; autor e sigla de destino | timeline (Parte 2) |
| Reentrada | mesmo número volta corrigido | listagem Em aberto |

Na Parte 1, antes do clique, a saída é registrada como **estimada** (hora em que o processo apareceu em finalizados). Na Parte 2, ao abrir o processo, a extensão troca pela hora exata do despacho e completa quem enviou e o destino.

## 5. Campos do evento

| Campo | Descrição |
| --- | --- |
| `id` | UUID local |
| `tipo` | `entrada` / `saida` |
| `processo` | número (ex.: `36.906/2026`) |
| `assunto` | texto da coluna Assunto |
| `lista` | `entrada` / `arquivo` |
| `origemSigla` | sigla de quem mandou (entrada) |
| `destinoSigla` | sigla do destino (saída, quando conhecida) |
| `vistaEm` | ISO: quando a extensão viu o evento na tela |
| `entradaId` | id da entrada que esta saída fecha |
| `estimado` | `true` quando a hora veio da listagem, não do despacho |
| `url` | URL da página lida |

## 6. Onde ler na tela

### Listagens — `pg=doc/listar&caixa=entrada` e `caixa=arquivo`

Colunas: `N°`, `De`, `Participantes`, `Para`, `Assunto`, `Última atividade`, `Prazo`.
As siglas aparecem em etiquetas ao lado dos nomes e na coluna `Para`.
A coluna `Última atividade` (`Há 42 minutos`) é pista, não marco oficial.

### Histórico — `pg=doc/ver&hash=...` (Parte 2)

- Timeline: `.timeline_conteudo`, `.desp_despacho`, `.desp_notificacao`; eventos `.dn_0`, `.dn_1`, etc.
- Cabeçalho do despacho: número e data/hora (`Despacho 38 - 36.906/2026`, `10/12/2026 10:46`).
- Remetente `.rf_de` (nome completo em `data-content`), destinatário `.rf_para`.
- `.quem_leu_link` — ler só se já estiver expandido.
- Marcadores (`.badge_marcador`, etc.) — somente leitura, nunca fonte de "quem operou".

## 7. Normalização de siglas

Os prints mostram variações (`SEFAZ-SPEO`, `SEFAZ-SPO`, `SEFAZ-SPCO`, `SEFAZ-SPED`). A leitura normaliza para `SEFAZ-SPEO`. A lista exata será confirmada com o HTML real na Parte 2.

## 8. Estatística diária

- Contar **eventos de entrada** por dia: *"em 10/12 entraram 50 processos na sua caixa"*.
- Quebrar por sigla de origem e por estado atual (em aberto / finalizado).
- Sem backfill: só o que foi visto a partir da instalação. Processos já presentes têm a data sinalizada como aproximada.
- Filtros na tela: dia, faixa de horário, tipo de evento, número/assunto/sigla.

## 9. Divisão em partes

- **Parte 1 — Recebimento (nesta entrega)**: leitura automática das duas listagens, acumulação de eventos e tela com todos os processos capturados, com filtros por dia/horário. Ainda sem clique no processo.
- **Parte 2 — Detalhe**: clique no processo → abertura, despacho de saída, autor e destino lidos da timeline.
- **Parte 3 — Saída**: consolidação final e ajuste dos horários estimados.

## 10. Fora de escopo

- Motivo da pendência; "pagamento × devolução" como classificação.
- "Em lista" / "Em gerência"; selo "Respondido" como vínculo.
- Tag como fonte de quem operou; clique em "Quem já visualizou".
- Abertura automática de processo; robô de clique; monitoramento em tempo real.
- Envio de dados a servidor/terceiros; exposição da estatística ao grupo.

## 11. Limitações

- Sem histórico anterior à instalação.
- Antes da Parte 2, a hora de saída é estimada pela aparição em finalizados.
- Tempo no sistema ≠ tempo trabalhando (pode haver espera de documento/retorno).
- A leitura depende do DOM real; seletores são ajustáveis na tela.

## 12. Estado do código

Partes 1 e 2 implementadas em arquivos novos (`content/listener.js`, `content/processo.js`, `background/service-worker.js`, `lib/eventos.js`, `lib/recebimento.js`, `lib/debug.js`, `panel/recebimento.*`, `popup/entrada.*`). Validação com o processo 36.906/2026: entrada 10:46 (despacho 38, `SMS-SPSS`) e saída 11:12 (despacho 39, `SEFAZ-ST`) = 26 minutos. A abertura depende da tabela "Quem já visualizou?" já expandida pelo usuário — a extensão nunca clica. O código antigo (fotos, anonimização, painel T0/T1/T3) foi removido. Integração com Supabase implementada em `lib/nuvem.js` e `docs/tabela-eventos.sql`: o service worker espelha os eventos no banco e o painel lê dele com reserva local.
