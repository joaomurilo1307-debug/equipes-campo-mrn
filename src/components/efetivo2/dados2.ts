"use client";

// Dados e contas do modelo simplificado (Pessoa/Vaga/VagaOcupacao). Uma função só por conta, para os
// dashboards e a visão macro/micro usarem os mesmos números.
import { useCallback, useEffect, useState } from "react";

export type Vaga2 = {
  id: string;
  contrato: string;
  equipe: string;
  atividade: string;
  cargo: string;
  empresa: string;
  nivel: string | null;
  local: string | null;
  veiculoRef: string | null;
  status: string;
  ativa: boolean;
  cliente: string | null;
};
export type Pessoa2 = {
  id: string;
  nome: string;
  empresa: string | null;
  // cadastro completo (vem da aba Pessoas da planilha-base de dados; tudo opcional)
  nomeCompleto?: string | null;
  cargo?: string | null;
  nivel?: string | null;
  equipePrincipal?: string | null;
  contratoPrincipal?: string | null;
  usaCarro?: boolean | null;
  dirige4x4?: boolean | null;
  carro?: string | null;
  localBase?: string | null;
  telefone?: string | null;
  situacao?: string | null;
};
export type Ocupacao2 = { id: string; vagaId: string; pessoaId: string; inicio: string; fim: string | null; vigente?: boolean };

/** A pessoa segue nesta vaga agora? Aberta (fim nulo) ou marcada como vigente (a planilha só guarda os dias trabalhados). */
export const ocupacaoAtual = (o: Ocupacao2): boolean => o.fim === null || o.vigente === true;
export type Dados2 = {
  periodo: { de: string; ate: string };
  /** Última atualização da base (planilha importada): até este dia há dado; depois dele ainda não foi lançado. */
  ultimaImportacao?: { dataReferencia: string; arquivo: string } | null;
  vagas: Vaga2[];
  pessoas: Pessoa2[];
  ocupacoes: Ocupacao2[];
};

export function useDados2(de?: string, ate?: string) {
  const [dados, setDados] = useState<Dados2 | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const recarregar = useCallback(() => {
    setCarregando(true);
    const qs = new URLSearchParams();
    if (de) qs.set("de", de);
    if (ate) qs.set("ate", ate);
    fetch(`/api/efetivo2/dados?${qs.toString()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "Erro ao carregar os dados");
        return r.json() as Promise<Dados2>;
      })
      .then((d) => {
        setDados(d);
        setErro(null);
      })
      .catch((e) => setErro(e?.message ?? "Erro ao carregar os dados"))
      .finally(() => setCarregando(false));
  }, [de, ate]);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  return { dados, carregando, erro, recarregar };
}

/** Dias "AAAA-MM-DD" de `a` até `b`, incluindo as pontas. */
export function diasEntre(a: string, b: string): string[] {
  const out: string[] = [];
  let d = new Date(`${a}T00:00:00.000Z`);
  const fim = new Date(`${b}T00:00:00.000Z`);
  while (d.getTime() <= fim.getTime()) {
    out.push(d.toISOString().slice(0, 10));
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

/** Os dias da ocupação que caem dentro de [de, ate] (fim nulo = segue até `ate`). */
export function diasDaOcupacao(o: Ocupacao2, de: string, ate: string): string[] {
  const inicio = o.inicio > de ? o.inicio : de;
  const fimReal = o.fim ?? ate;
  const fim = fimReal < ate ? fimReal : ate;
  if (inicio > fim) return [];
  return diasEntre(inicio, fim);
}

export type LinhaPessoaContrato = { pessoaId: string; nome: string; contrato: string; dias: Set<string> };

/** Uma linha por (pessoa, contrato) que teve ao menos 1 dia no período, com os dias que ela trabalhou lá. */
export function pessoasPorContrato(dados: Dados2): LinhaPessoaContrato[] {
  const vagaPorId = new Map(dados.vagas.map((v) => [v.id, v]));
  const pessoaPorId = new Map(dados.pessoas.map((p) => [p.id, p]));
  const porChave = new Map<string, LinhaPessoaContrato>();
  for (const o of dados.ocupacoes) {
    const vaga = vagaPorId.get(o.vagaId);
    const pessoa = pessoaPorId.get(o.pessoaId);
    if (!vaga || !pessoa) continue;
    const dias = diasDaOcupacao(o, dados.periodo.de, dados.periodo.ate);
    if (dias.length === 0) continue;
    const chave = `${pessoa.id}|${vaga.contrato}`;
    let linha = porChave.get(chave);
    if (!linha) {
      linha = { pessoaId: pessoa.id, nome: pessoa.nome, contrato: vaga.contrato, dias: new Set() };
      porChave.set(chave, linha);
    }
    for (const d of dias) linha.dias.add(d);
  }
  return [...porChave.values()];
}

export type ResumoContrato = { contrato: string; pessoas: number; pessoaDias: number; vagasAbertas: number; vagasTotal: number };

/** Visão macro: um resumo por contrato. Ordenado pelo mais movimentado (pessoa-dias) primeiro. */
export function resumoPorContrato(dados: Dados2): ResumoContrato[] {
  const pessoasDoContrato = new Map<string, Set<string>>();
  const diasDoContrato = new Map<string, number>();
  for (const l of pessoasPorContrato(dados)) {
    if (!pessoasDoContrato.has(l.contrato)) pessoasDoContrato.set(l.contrato, new Set());
    pessoasDoContrato.get(l.contrato)!.add(l.pessoaId);
    diasDoContrato.set(l.contrato, (diasDoContrato.get(l.contrato) ?? 0) + l.dias.size);
  }

  const vagasAbertasDoContrato = new Map<string, number>();
  const vagasTotalDoContrato = new Map<string, number>();
  const vagaTemOcupacaoAberta = new Set(dados.ocupacoes.filter(ocupacaoAtual).map((o) => o.vagaId));
  for (const v of dados.vagas) {
    if (!v.ativa) continue;
    vagasTotalDoContrato.set(v.contrato, (vagasTotalDoContrato.get(v.contrato) ?? 0) + 1);
    if (!vagaTemOcupacaoAberta.has(v.id)) vagasAbertasDoContrato.set(v.contrato, (vagasAbertasDoContrato.get(v.contrato) ?? 0) + 1);
  }

  const contratos = new Set<string>([...vagasTotalDoContrato.keys(), ...pessoasDoContrato.keys()]);
  return [...contratos]
    .map((contrato) => ({
      contrato,
      pessoas: pessoasDoContrato.get(contrato)?.size ?? 0,
      pessoaDias: diasDoContrato.get(contrato) ?? 0,
      vagasAbertas: vagasAbertasDoContrato.get(contrato) ?? 0,
      vagasTotal: vagasTotalDoContrato.get(contrato) ?? 0,
    }))
    .sort((a, b) => b.pessoaDias - a.pessoaDias);
}

export type PontoPeriodo = { rotulo: string; pessoaDias: number };

function chaveSemanaDe(dia: string): string {
  const d = new Date(`${dia}T00:00:00.000Z`);
  const inicioAno = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const diasDesde = Math.floor((d.getTime() - inicioAno.getTime()) / 86400000);
  const semana = Math.floor(diasDesde / 7) + 1;
  return `${d.getUTCFullYear()}-S${String(semana).padStart(2, "0")}`;
}
const chaveMesDe = (dia: string) => dia.slice(0, 7);

/** Pessoa-dias por período (semana ou mês), pro dashboard comparar ao longo do tempo. */
function resumoPorPeriodo(dados: Dados2, chaveDoPeriodo: (dia: string) => string): PontoPeriodo[] {
  const porChave = new Map<string, number>();
  for (const o of dados.ocupacoes) {
    for (const d of diasDaOcupacao(o, dados.periodo.de, dados.periodo.ate)) {
      const chave = chaveDoPeriodo(d);
      porChave.set(chave, (porChave.get(chave) ?? 0) + 1);
    }
  }
  return [...porChave.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rotulo, pessoaDias]) => ({ rotulo, pessoaDias }));
}
export const resumoPorSemana = (dados: Dados2) => resumoPorPeriodo(dados, chaveSemanaDe);
export const resumoPorMes = (dados: Dados2) => resumoPorPeriodo(dados, chaveMesDe);

export type ResumoPessoa = { pessoaId: string; nome: string; contratos: { contrato: string; dias: number }[]; diasTotal: number };

/** Visão micro (comparativo): um resumo por pessoa, com os contratos em que ela esteve no período. */
export function resumoPorPessoa(dados: Dados2): ResumoPessoa[] {
  const porPessoa = new Map<string, ResumoPessoa>();
  for (const l of pessoasPorContrato(dados)) {
    let r = porPessoa.get(l.pessoaId);
    if (!r) {
      r = { pessoaId: l.pessoaId, nome: l.nome, contratos: [], diasTotal: 0 };
      porPessoa.set(l.pessoaId, r);
    }
    r.contratos.push({ contrato: l.contrato, dias: l.dias.size });
    r.diasTotal += l.dias.size;
  }
  return [...porPessoa.values()].sort((a, b) => b.diasTotal - a.diasTotal);
}
