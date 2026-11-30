// Sincronizacao do modelo simplificado (Pessoa/Vaga/VagaOcupacao) a partir da planilha do Samuel.
// Diferente da carga antiga (so_acrescenta.ts / rota /api/efetivos/importar), aqui a planilha e a
// fonte de verdade a cada importacao: quem nao aparece mais fecha a ocupacao e a vaga vira inativa;
// quem mudou de vaga fecha a ocupacao antiga e abre uma nova; nada e apagado, so fica inativo/fechado.
//
// Casamento de vaga (sem ID na planilha): pela chave (contrato, equipe, cargo, empresa). Dentro do
// mesmo grupo, casa primeiro quem já está lá com o MESMO nome (não fecha/abre à toa); o resto casa
// pela posição em que aparece. Uma pessoa pode estar em mais de um contrato ao mesmo tempo (o João
// confirmou que isso acontece de verdade) — não é tratado como erro.
import type { Prisma } from "@prisma/client";
import { normalizar, type LinhaHistoricoImportada, type ResultadoImportacao, type VagaImportada } from "./importarPlanilha";

type Tx = Prisma.TransactionClient;

export type LinhaDaPlanilha = {
  contrato: string;
  equipe: string;
  atividade: string;
  cargo: string;
  empresa: string;
  cliente: string | null;
  nivel: string | null;
  nome: string | null;
  veiculoRef: string | null;
  status: string;
  observacao: string | null;
};

const SEM_CONTRATO = "A definir";

/** Linhas prontas para sincronizar: junta vaga + nome da equipe (não o código interno) + identificação da viatura. */
export function linhasDoResultado(lido: ResultadoImportacao): LinhaDaPlanilha[] {
  const equipePorCodigo = new Map(lido.equipes.map((e) => [e.codigo, e]));
  const veiculoPorRef = new Map(lido.veiculos.map((v) => [v.ref, v.identificacao]));
  return lido.vagas
    .filter((v) => v.equipeCodigo !== "APOIO")
    .map((v: VagaImportada) => {
      const eq = equipePorCodigo.get(v.equipeCodigo);
      return {
        contrato: v.contrato || eq?.projeto || SEM_CONTRATO,
        equipe: eq?.nome ?? v.equipeCodigo,
        atividade: v.atividade || "",
        cargo: v.cargo || "—",
        empresa: v.empresa || "—",
        cliente: eq?.cliente ?? null,
        nivel: v.nivel ?? null,
        nome: v.nome,
        veiculoRef: v.carroRef ? veiculoPorRef.get(v.carroRef) ?? null : null,
        status: v.status || "Vigente",
        observacao: v.observacao ?? null,
      };
    });
}

const chaveDoGrupo = (l: Pick<LinhaDaPlanilha, "contrato" | "equipe" | "cargo" | "empresa">) => `${normalizar(l.contrato)}|${normalizar(l.equipe)}|${normalizar(l.cargo)}|${normalizar(l.empresa)}`;

function agrupar<T>(itens: T[], chave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of itens) {
    const k = chave(it);
    const lista = m.get(k);
    if (lista) lista.push(it);
    else m.set(k, [it]);
  }
  return m;
}

/** Para um ajuste manual (fora da importação): acha a pessoa pelo nome (sem acento/caixa) ou cria. */
export async function encontrarOuCriarPessoa(tx: Tx, nome: string): Promise<{ id: string; criada: boolean }> {
  const chave = normalizar(nome);
  const todas = await tx.pessoa.findMany({ select: { id: true, nome: true } });
  const existente = todas.find((p) => normalizar(p.nome) === chave);
  if (existente) return { id: existente.id, criada: false };
  const criada = await tx.pessoa.create({ data: { nome, empresa: null } });
  return { id: criada.id, criada: true };
}

export type ResumoSincronizacao = {
  linhas: number;
  semMudanca: number;
  pessoaEntrou: number; // ocupacao nova (vaga que estava aberta, ou vaga nova)
  pessoaSaiu: number; // ocupacao fechada (vaga ficou aberta, ou vaga saiu de uso)
  vagaNova: number;
  vagaEncerrada: number;
  pessoaCriada: number;
  avisos: string[];
};

/**
 * Aplica o resultado de uma leitura (já combinada, se vieram várias abas) no banco. Só grava; quem
 * chamou decide se é simulação (não chama isto) ou gravação de verdade.
 */
export async function sincronizarDaPlanilha(tx: Tx, lido: ResultadoImportacao, dataReferencia: Date): Promise<ResumoSincronizacao> {
  const linhas = linhasDoResultado(lido);
  const resumo: ResumoSincronizacao = { linhas: linhas.length, semMudanca: 0, pessoaEntrou: 0, pessoaSaiu: 0, vagaNova: 0, vagaEncerrada: 0, pessoaCriada: 0, avisos: [...lido.avisos] };

  const vagasAtuais = await tx.vaga.findMany({ where: { ativa: true }, include: { ocupacoes: { where: { fim: null }, include: { pessoa: true } } } });
  const gruposAtuais = agrupar(vagasAtuais, (v) => chaveDoGrupo(v));
  const gruposNovos = agrupar(linhas, chaveDoGrupo);

  const vagasTocadas = new Set<string>();
  // nome normalizado -> id; carregada uma vez (evita uma consulta por linha e qualquer dúvida sobre
  // comparação de acentos no banco — a comparação é sempre feita aqui, com a mesma função normalizar).
  const pessoaPorNome = new Map<string, string>();
  for (const p of await tx.pessoa.findMany({ select: { id: true, nome: true } })) pessoaPorNome.set(normalizar(p.nome), p.id);

  async function idDaPessoa(nome: string): Promise<{ id: string; criada: boolean }> {
    const chave = normalizar(nome);
    const existente = pessoaPorNome.get(chave);
    if (existente) return { id: existente, criada: false };
    const criada = await tx.pessoa.create({ data: { nome, empresa: null } });
    pessoaPorNome.set(chave, criada.id);
    return { id: criada.id, criada: true };
  }

  for (const [chave, linhasDoGrupo] of gruposNovos) {
    const candidatas = [...(gruposAtuais.get(chave) ?? [])];
    const usadasNesteGrupo = new Set<string>();

    // 1a passada: quem já ocupa com o MESMO nome fica como está (não fecha/abre ocupação à toa).
    const semParComNome: typeof linhasDoGrupo = [];
    for (const linha of linhasDoGrupo) {
      if (!linha.nome) {
        semParComNome.push(linha);
        continue;
      }
      const alvo = candidatas.find((v) => !usadasNesteGrupo.has(v.id) && v.ocupacoes[0] && normalizar(v.ocupacoes[0].pessoa.nome) === normalizar(linha.nome!));
      if (!alvo) {
        semParComNome.push(linha);
        continue;
      }
      usadasNesteGrupo.add(alvo.id);
      vagasTocadas.add(alvo.id);
      resumo.semMudanca++;
      // mesmo sem trocar de pessoa, status/observação/veículo podem ter mudado — atualiza a vaga.
      await tx.vaga.update({ where: { id: alvo.id }, data: { status: linha.status, observacao: linha.observacao, veiculoRef: linha.veiculoRef, nivel: linha.nivel, atividade: linha.atividade, cliente: linha.cliente ?? alvo.cliente } });
    }

    // 2a passada: o resto casa pela posição entre as vagas do grupo ainda não usadas.
    const restantes = candidatas.filter((v) => !usadasNesteGrupo.has(v.id));
    for (let i = 0; i < semParComNome.length; i++) {
      const linha = semParComNome[i];
      const vagaExistente = restantes[i];
      if (!vagaExistente) {
        // mais linhas na planilha do que vagas no banco neste grupo: vaga nova.
        const nova = await tx.vaga.create({
          data: { contrato: linha.contrato, equipe: linha.equipe, atividade: linha.atividade, cargo: linha.cargo, empresa: linha.empresa, cliente: linha.cliente, nivel: linha.nivel, veiculoRef: linha.veiculoRef, status: linha.status, observacao: linha.observacao },
        });
        vagasTocadas.add(nova.id);
        resumo.vagaNova++;
        if (linha.nome) {
          const pessoa = await idDaPessoa(linha.nome);
          if (pessoa.criada) resumo.pessoaCriada++;
          await tx.vagaOcupacao.create({ data: { vagaId: nova.id, pessoaId: pessoa.id, inicio: dataReferencia, origem: "importacao" } });
          resumo.pessoaEntrou++;
        }
        continue;
      }
      usadasNesteGrupo.add(vagaExistente.id);
      vagasTocadas.add(vagaExistente.id);
      const ocupacaoAtual = vagaExistente.ocupacoes[0] ?? null;
      await tx.vaga.update({ where: { id: vagaExistente.id }, data: { status: linha.status, observacao: linha.observacao, veiculoRef: linha.veiculoRef, nivel: linha.nivel, atividade: linha.atividade, cliente: linha.cliente ?? vagaExistente.cliente } });
      if (ocupacaoAtual && !linha.nome) {
        // tinha gente, planilha agora não informa nome: fecha (vaga aberta ou sem nome informado).
        await tx.vagaOcupacao.update({ where: { id: ocupacaoAtual.id }, data: { fim: dataReferencia } });
        resumo.pessoaSaiu++;
      } else if (!ocupacaoAtual && linha.nome) {
        const pessoa = await idDaPessoa(linha.nome);
        if (pessoa.criada) resumo.pessoaCriada++;
        await tx.vagaOcupacao.create({ data: { vagaId: vagaExistente.id, pessoaId: pessoa.id, inicio: dataReferencia, origem: "importacao" } });
        resumo.pessoaEntrou++;
      } else if (ocupacaoAtual && linha.nome && normalizar(ocupacaoAtual.pessoa.nome) !== normalizar(linha.nome)) {
        // trocou de pessoa: fecha a ocupação de quem saiu e abre a de quem entrou.
        await tx.vagaOcupacao.update({ where: { id: ocupacaoAtual.id }, data: { fim: dataReferencia } });
        const pessoa = await idDaPessoa(linha.nome);
        if (pessoa.criada) resumo.pessoaCriada++;
        await tx.vagaOcupacao.create({ data: { vagaId: vagaExistente.id, pessoaId: pessoa.id, inicio: dataReferencia, origem: "importacao" } });
        resumo.pessoaSaiu++;
        resumo.pessoaEntrou++;
      } else {
        resumo.semMudanca++;
      }
    }
  }

  // vagas que existiam e não apareceram nesta importação (nem casadas, nem de grupo novo): encerra.
  for (const v of vagasAtuais) {
    if (vagasTocadas.has(v.id)) continue;
    await tx.vaga.update({ where: { id: v.id }, data: { ativa: false } });
    const ocupacaoAtual = v.ocupacoes[0];
    if (ocupacaoAtual) {
      await tx.vagaOcupacao.update({ where: { id: ocupacaoAtual.id }, data: { fim: dataReferencia } });
      resumo.pessoaSaiu++;
    }
    resumo.vagaEncerrada++;
  }

  return resumo;
}

const dataDeDia = (dia: string) => new Date(`${dia}T00:00:00.000Z`);
const chaveDaVaga = (l: Pick<LinhaHistoricoImportada, "contrato" | "equipe" | "cargo" | "empresa">) => `${normalizar(l.contrato)}|${normalizar(l.equipe)}|${normalizar(l.cargo)}|${normalizar(l.empresa)}`;

/**
 * Aplica a aba Historico (log de eventos) no banco: processa as linhas em ordem de data e, pra cada
 * uma, garante que a vaga (contrato/equipe/cargo/empresa) e a pessoa estejam exatamente como a linha
 * diz, A PARTIR daquela data — fechando a ocupação anterior da pessoa (se estava em outra vaga) e a
 * de quem estava antes nesta vaga (se era outra pessoa), nessa data. Nada é apagado, só fechado.
 */
export async function sincronizarHistorico(tx: Tx, linhasOriginais: LinhaHistoricoImportada[]): Promise<ResumoSincronizacao> {
  const linhas = [...linhasOriginais].sort((a, b) => a.data.localeCompare(b.data) || a.linha - b.linha);
  const resumo: ResumoSincronizacao = { linhas: linhas.length, semMudanca: 0, pessoaEntrou: 0, pessoaSaiu: 0, vagaNova: 0, vagaEncerrada: 0, pessoaCriada: 0, avisos: [] };

  const pessoaPorNome = new Map<string, string>();
  for (const p of await tx.pessoa.findMany({ select: { id: true, nome: true } })) pessoaPorNome.set(normalizar(p.nome), p.id);
  async function idDaPessoa(nome: string): Promise<{ id: string; criada: boolean }> {
    const chave = normalizar(nome);
    const existente = pessoaPorNome.get(chave);
    if (existente) return { id: existente, criada: false };
    const criada = await tx.pessoa.create({ data: { nome, empresa: null } });
    pessoaPorNome.set(chave, criada.id);
    return { id: criada.id, criada: true };
  }

  type VagaCache = { id: string; ocupacaoAbertaId: string | null; ocupantePessoaId: string | null };
  const vagaPorChave = new Map<string, VagaCache>();
  const ocupacaoAbertaDaPessoa = new Map<string, { vagaId: string; ocupacaoId: string }>();

  const vagasAtuais = await tx.vaga.findMany({ where: { ativa: true }, include: { ocupacoes: { where: { fim: null } } } });
  for (const v of vagasAtuais) {
    const ocupacaoAberta = v.ocupacoes[0] ?? null;
    vagaPorChave.set(chaveDaVaga(v), { id: v.id, ocupacaoAbertaId: ocupacaoAberta?.id ?? null, ocupantePessoaId: ocupacaoAberta?.pessoaId ?? null });
    if (ocupacaoAberta) ocupacaoAbertaDaPessoa.set(ocupacaoAberta.pessoaId, { vagaId: v.id, ocupacaoId: ocupacaoAberta.id });
  }

  for (const linha of linhas) {
    const chave = chaveDaVaga(linha);
    const dataEvento = dataDeDia(linha.data);
    let vaga = vagaPorChave.get(chave);
    if (!vaga) {
      const nova = await tx.vaga.create({
        data: { contrato: linha.contrato, equipe: linha.equipe, atividade: linha.equipe, cargo: linha.cargo, empresa: linha.empresa, nivel: linha.nivel, local: linha.local, veiculoRef: linha.carro, status: linha.status, observacao: linha.obs },
      });
      vaga = { id: nova.id, ocupacaoAbertaId: null, ocupantePessoaId: null };
      vagaPorChave.set(chave, vaga);
      resumo.vagaNova++;
    } else {
      await tx.vaga.update({ where: { id: vaga.id }, data: { nivel: linha.nivel, local: linha.local, veiculoRef: linha.carro, status: linha.status, observacao: linha.obs } });
    }

    const pessoa = await idDaPessoa(linha.nome);
    if (pessoa.criada) resumo.pessoaCriada++;

    if (vaga.ocupantePessoaId === pessoa.id) {
      resumo.semMudanca++;
      continue; // já era esta pessoa nesta vaga; só os campos acima podem ter mudado
    }
    const ocupacaoAnteriorDaPessoa = ocupacaoAbertaDaPessoa.get(pessoa.id);
    if (ocupacaoAnteriorDaPessoa) {
      await tx.vagaOcupacao.update({ where: { id: ocupacaoAnteriorDaPessoa.ocupacaoId }, data: { fim: dataEvento } });
      ocupacaoAbertaDaPessoa.delete(pessoa.id);
      const vagaAnterior = [...vagaPorChave.values()].find((v) => v.id === ocupacaoAnteriorDaPessoa.vagaId);
      if (vagaAnterior) {
        vagaAnterior.ocupacaoAbertaId = null;
        vagaAnterior.ocupantePessoaId = null;
      }
      resumo.pessoaSaiu++;
    }
    if (vaga.ocupacaoAbertaId && vaga.ocupantePessoaId) {
      await tx.vagaOcupacao.update({ where: { id: vaga.ocupacaoAbertaId }, data: { fim: dataEvento } });
      ocupacaoAbertaDaPessoa.delete(vaga.ocupantePessoaId);
      resumo.pessoaSaiu++;
    }
    const novaOcupacao = await tx.vagaOcupacao.create({ data: { vagaId: vaga.id, pessoaId: pessoa.id, inicio: dataEvento, origem: "historico" } });
    vaga.ocupacaoAbertaId = novaOcupacao.id;
    vaga.ocupantePessoaId = pessoa.id;
    ocupacaoAbertaDaPessoa.set(pessoa.id, { vagaId: vaga.id, ocupacaoId: novaOcupacao.id });
    resumo.pessoaEntrou++;
  }

  return resumo;
}
