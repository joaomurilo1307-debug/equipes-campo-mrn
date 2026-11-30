// Sincronização da "Planilha de Equipes MRN" (base de dados): Contratos, Equipes, Vagas (quadro), Pessoas e a
// grade Dias (pessoa × dia). Quem lê a planilha (o Sergio, no computador do João) manda para cá só o que é
// fato: os cadastros e, para cada pessoa, as CORRIDAS de dias seguidos na mesma equipe ([início, fim, código]).
// Regras:
//  - a planilha é a fonte de verdade para as pessoas que vieram e para as datas que ela cobre (o "período"):
//    o que existia dessas pessoas nessas datas é trocado pelo que a planilha diz. Antes e depois do período,
//    nada muda; pessoas que não vieram não são tocadas;
//  - dia trabalhado = dia com código de equipe. Folga/férias/afastado/treinamento e dia em branco não contam;
//  - várias pessoas podem ter o mesmo cargo na mesma equipe: cada uma ocupa uma vaga diferente (se faltar vaga
//    no quadro, nasce uma vaga "fora do quadro" — nunca se perde dia);
//  - "vigente" marca quem segue na vaga hoje (a ocupação guarda só os dias trabalhados; quem está de férias ou
//    folga continua dono da vaga).
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { normalizar } from "./importarPlanilha";

type Tx = Prisma.TransactionClient;

export type ContratoEntrada = { nome: string; ccu?: string | null; cliente?: string | null; descricao?: string | null; local?: string | null; situacao?: string | null; observacao?: string | null };
export type EquipeEntrada = { codigo: string; contrato: string; nome: string; atividade?: string | null; lider?: string | null; local?: string | null; situacao?: string | null; observacao?: string | null };
export type VagaEntrada = { equipe: string; cargo: string; nivel?: string | null; empresa: string; qtd?: number | null; dirige4x4?: boolean | null; local?: string | null; observacao?: string | null };
export type PessoaEntrada = {
  nome: string;
  nomeCompleto?: string | null;
  matricula?: string | null;
  empresa?: string | null;
  cargo?: string | null;
  nivel?: string | null;
  equipePrincipal?: string | null;
  usaCarro?: boolean | null;
  dirige4x4?: boolean | null;
  carro?: string | null;
  localBase?: string | null;
  telefone?: string | null;
  admissao?: string | null;
  situacao?: string | null;
  observacao?: string | null;
  /** Corridas de dias seguidos na mesma equipe: [início, fim, código da equipe], datas AAAA-MM-DD. */
  dias: [string, string, string][];
  /** Último código não vazio da linha dentro do período (FO, FE, AF, TR, DL ou o código de uma equipe). */
  ultimoCodigo?: string | null;
};
export type PayloadControle = {
  arquivo?: string;
  periodo: { de: string; ate: string };
  estrutura?: { completa?: boolean; contratos: ContratoEntrada[]; equipes: EquipeEntrada[]; vagas: VagaEntrada[] };
  pessoas: PessoaEntrada[];
};

export type ResumoControle = {
  periodo: { de: string; ate: string };
  contratos: number;
  equipes: number;
  vagasDoQuadro: number;
  vagasExtras: number;
  vagasDesativadas: number;
  pessoasNoLote: number;
  pessoaCriada: number;
  pessoaAtualizada: number;
  pessoasVigentes: number;
  pessoasForaDaEquipe: number;
  ocupacoesRemovidas: number;
  ocupacoesAjustadas: number;
  ocupacoesCriadas: number;
  diasTrabalhados: number;
  avisos: string[];
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const txt = (d: Date) => d.toISOString().slice(0, 10);

export function somarDias(s: string, n: number): string {
  const d = dia(s);
  d.setUTCDate(d.getUTCDate() + n);
  return txt(d);
}

/** Dias corridos entre duas datas AAAA-MM-DD, pontas incluídas. */
export function contarDias(ini: string, fim: string): number {
  return Math.round((dia(fim).getTime() - dia(ini).getTime()) / 86400000) + 1;
}

const limpo = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
  return t === "" ? null : t;
};

export const chaveDaVaga = (contrato: string, equipe: string, cargo: string, empresa: string) => `${normalizar(contrato)}|${normalizar(equipe)}|${normalizar(cargo)}|${normalizar(empresa)}`;

/** Confere o corpo do pedido antes de tocar no banco. */
export function validarPayload(bruto: any): { payload?: PayloadControle; erro?: string } {
  if (!bruto || typeof bruto !== "object") return { erro: "Corpo do pedido inválido." };
  const per = bruto.periodo;
  if (!per || typeof per.de !== "string" || typeof per.ate !== "string" || !ISO.test(per.de) || !ISO.test(per.ate) || per.de > per.ate) {
    return { erro: "Período inválido (informe de/ate em AAAA-MM-DD, com de <= ate)." };
  }
  if (!Array.isArray(bruto.pessoas)) return { erro: "Faltou a lista de pessoas." };
  if (bruto.pessoas.length > 3000) return { erro: "Pessoas demais numa chamada (máximo 3000)." };
  let corridas = 0;
  for (const p of bruto.pessoas) {
    if (!p || typeof p.nome !== "string" || !p.nome.trim()) return { erro: "Há uma pessoa sem nome." };
    if (!Array.isArray(p.dias)) return { erro: `"${p.nome}": faltou a lista de dias.` };
    for (const c of p.dias) {
      if (!Array.isArray(c) || c.length !== 3 || typeof c[0] !== "string" || typeof c[1] !== "string" || typeof c[2] !== "string" || !ISO.test(c[0]) || !ISO.test(c[1]) || c[0] > c[1] || !c[2].trim()) {
        return { erro: `"${p.nome}": corrida de dias inválida (${JSON.stringify(c)}).` };
      }
      if (c[0] < per.de || c[1] > per.ate) return { erro: `"${p.nome}": a corrida ${c[0]} a ${c[1]} está fora do período informado.` };
      corridas++;
    }
  }
  if (corridas > 300000) return { erro: "Corridas demais numa chamada." };
  const est = bruto.estrutura;
  if (est !== undefined && est !== null) {
    if (!Array.isArray(est.contratos) || !Array.isArray(est.equipes) || !Array.isArray(est.vagas)) return { erro: "Estrutura inválida (contratos, equipes e vagas devem ser listas)." };
  }
  return { payload: bruto as PayloadControle };
}

function camposDaPessoa(p: PessoaEntrada, contratoPrincipal: string | null) {
  const adm = limpo(p.admissao);
  return {
    nomeCompleto: limpo(p.nomeCompleto),
    matricula: limpo(p.matricula),
    empresa: limpo(p.empresa),
    cargo: limpo(p.cargo),
    nivel: limpo(p.nivel),
    equipePrincipal: limpo(p.equipePrincipal),
    contratoPrincipal,
    usaCarro: typeof p.usaCarro === "boolean" ? p.usaCarro : null,
    dirige4x4: typeof p.dirige4x4 === "boolean" ? p.dirige4x4 : null,
    carro: limpo(p.carro),
    localBase: limpo(p.localBase),
    telefone: limpo(p.telefone),
    admissao: adm && ISO.test(adm) ? dia(adm) : null,
    situacao: limpo(p.situacao),
    observacao: limpo(p.observacao),
  };
}

type InfoEquipe = { codigo: string; contrato: string; nome: string; atividade: string; cliente: string | null };
type VagaMem = { id: string; chave: string };
type Ocup = { pessoaId: string; ini: string; fim: string | null };

/**
 * Regra de "vigente": a pessoa segue na equipe hoje? `fimUltimaCorrida` = último dia trabalhado dela no
 * período; `ate` = último dia coberto pela planilha. Desligada (situação ou DL no fim) nunca é vigente;
 * férias/afastamento/treinamento no fim = segue na vaga; senão, precisa ter trabalhado nos últimos 14 dias.
 */
export function pessoaVigente(p: { situacao?: string | null; ultimoCodigo?: string | null }, fimUltimaCorrida: string, ate: string): boolean {
  const situacao = normalizar(p.situacao ?? "");
  const ultimo = (limpo(p.ultimoCodigo) ?? "").toUpperCase();
  if (situacao === "desligado" || ultimo === "DL") return false;
  if (ultimo === "FE" || ultimo === "AF" || ultimo === "TR") return true;
  return fimUltimaCorrida >= somarDias(ate, -13);
}

export async function sincronizarControle(tx: Tx, payload: PayloadControle): Promise<ResumoControle> {
  const { de, ate } = payload.periodo;
  const avisos: string[] = [];
  const resumo: ResumoControle = {
    periodo: { de, ate },
    contratos: 0,
    equipes: 0,
    vagasDoQuadro: 0,
    vagasExtras: 0,
    vagasDesativadas: 0,
    pessoasNoLote: 0,
    pessoaCriada: 0,
    pessoaAtualizada: 0,
    pessoasVigentes: 0,
    pessoasForaDaEquipe: 0,
    ocupacoesRemovidas: 0,
    ocupacoesAjustadas: 0,
    ocupacoesCriadas: 0,
    diasTrabalhados: 0,
    avisos,
  };
  const est = payload.estrutura;

  // ---------- 1. contratos e equipes ----------
  const contratosDb = await tx.contrato.findMany();
  const contratoIdPorNome = new Map<string, string>(contratosDb.map((c) => [normalizar(c.nome), c.id]));
  const clientePorContrato = new Map<string, string | null>(contratosDb.map((c) => [normalizar(c.nome), c.cliente]));
  if (est) {
    for (const c of est.contratos) {
      const nome = limpo(c.nome);
      if (!nome) continue;
      const dados = { ccu: limpo(c.ccu), cliente: limpo(c.cliente), descricao: limpo(c.descricao), local: limpo(c.local), situacao: limpo(c.situacao), observacao: limpo(c.observacao) };
      const existente = contratoIdPorNome.get(normalizar(nome));
      if (existente) await tx.contrato.update({ where: { id: existente }, data: dados });
      else {
        const novo = await tx.contrato.create({ data: { nome, ...dados } });
        contratoIdPorNome.set(normalizar(nome), novo.id);
      }
      clientePorContrato.set(normalizar(nome), dados.cliente);
      resumo.contratos++;
    }
  }

  const equipesDb = await tx.equipe.findMany();
  const equipePorCodigo = new Map<string, InfoEquipe>();
  for (const e of equipesDb) {
    if (e.codigo) equipePorCodigo.set(normalizar(e.codigo), { codigo: e.codigo, contrato: e.contrato, nome: e.nome, atividade: e.atividade ?? "", cliente: clientePorContrato.get(normalizar(e.contrato)) ?? null });
  }
  if (est) {
    for (const e of est.equipes) {
      const codigo = limpo(e.codigo);
      const contrato = limpo(e.contrato);
      const nome = limpo(e.nome);
      if (!codigo || !contrato || !nome) {
        avisos.push(`Equipes: linha incompleta ignorada (código "${e.codigo ?? ""}", contrato "${e.contrato ?? ""}", nome "${e.nome ?? ""}").`);
        continue;
      }
      if (!clientePorContrato.has(normalizar(contrato))) avisos.push(`Equipes: o contrato "${contrato}" da equipe ${codigo} não está na aba Contratos.`);
      const cliente = clientePorContrato.get(normalizar(contrato)) ?? null;
      const dados = { codigo, atividade: limpo(e.atividade), lider: limpo(e.lider), local: limpo(e.local), ativa: normalizar(e.situacao ?? "") !== "encerrada", observacao: limpo(e.observacao) };
      const existente = equipesDb.find((x) => normalizar(x.contrato) === normalizar(contrato) && normalizar(x.nome) === normalizar(nome));
      if (existente) await tx.equipe.update({ where: { id: existente.id }, data: dados });
      else await tx.equipe.create({ data: { contrato, nome, ...dados } });
      equipePorCodigo.set(normalizar(codigo), { codigo, contrato, nome, atividade: dados.atividade ?? "", cliente });
      resumo.equipes++;
    }
  }

  // ---------- 2. pessoas ----------
  const pessoasDb = await tx.pessoa.findMany({ select: { id: true, nome: true } });
  const pessoaIdPorNome = new Map<string, string>(pessoasDb.map((p) => [normalizar(p.nome), p.id]));
  const doLote = new Map<string, PessoaEntrada>(); // id -> linha
  const novas: Prisma.PessoaCreateManyInput[] = [];
  const vistos = new Set<string>();
  for (const p of payload.pessoas) {
    const chave = normalizar(p.nome);
    if (vistos.has(chave)) {
      avisos.push(`"${p.nome}" aparece mais de uma vez na planilha; usei só a primeira linha.`);
      continue;
    }
    vistos.add(chave);
    const principal = limpo(p.equipePrincipal);
    const contratoPrincipal = principal ? equipePorCodigo.get(normalizar(principal))?.contrato ?? null : null;
    if (principal && !equipePorCodigo.has(normalizar(principal))) avisos.push(`${p.nome}: equipe principal "${principal}" não está na aba Equipes.`);
    const campos = camposDaPessoa(p, contratoPrincipal);
    let id = pessoaIdPorNome.get(chave);
    if (id) {
      await tx.pessoa.update({ where: { id }, data: campos });
      resumo.pessoaAtualizada++;
    } else {
      id = randomUUID();
      novas.push({ id, nome: p.nome.trim(), ...campos });
      pessoaIdPorNome.set(chave, id);
      resumo.pessoaCriada++;
    }
    doLote.set(id, p);
  }
  if (novas.length > 0) await tx.pessoa.createMany({ data: novas });
  resumo.pessoasNoLote = doLote.size;

  // ---------- 3. tira do caminho o que existia dessas pessoas dentro do período ----------
  const deD = dia(de);
  const ateD = dia(ate);
  const antesDe = dia(somarDias(de, -1));
  const depoisAte = dia(somarDias(ate, 1));
  const ids = [...doLote.keys()];
  const existentes = ids.length > 0 ? await tx.vagaOcupacao.findMany({ where: { pessoaId: { in: ids }, inicio: { lte: ateD }, OR: [{ fim: null }, { fim: { gte: deD } }] } }) : [];
  const apagar: string[] = [];
  const caudas: Prisma.VagaOcupacaoCreateManyInput[] = [];
  for (const o of existentes) {
    if (o.inicio.getTime() >= deD.getTime()) {
      if (o.fim !== null && o.fim.getTime() > ateD.getTime()) await tx.vagaOcupacao.update({ where: { id: o.id }, data: { inicio: depoisAte } });
      else apagar.push(o.id);
    } else {
      const fimAntigo = o.fim;
      await tx.vagaOcupacao.update({ where: { id: o.id }, data: { fim: antesDe, vigente: false } });
      if (fimAntigo !== null && fimAntigo.getTime() > ateD.getTime()) caudas.push({ id: randomUUID(), vagaId: o.vagaId, pessoaId: o.pessoaId, inicio: depoisAte, fim: fimAntigo, origem: o.origem, vigente: false });
      resumo.ocupacoesAjustadas++;
    }
  }
  if (apagar.length > 0) {
    for (let i = 0; i < apagar.length; i += 1000) await tx.vagaOcupacao.deleteMany({ where: { id: { in: apagar.slice(i, i + 1000) } } });
  }
  resumo.ocupacoesRemovidas = apagar.length;

  // ---------- 4. vagas (quadro) ----------
  const vagasAtivas = await tx.vaga.findMany({ where: { ativa: true }, orderBy: [{ criadoEm: "asc" }, { id: "asc" }] });
  const grupos = new Map<string, VagaMem[]>();
  for (const v of vagasAtivas) {
    const chave = chaveDaVaga(v.contrato, v.equipe, v.cargo, v.empresa);
    const m = grupos.get(chave);
    if (m) m.push({ id: v.id, chave });
    else grupos.set(chave, [{ id: v.id, chave }]);
  }
  const vagasNovas: Prisma.VagaCreateManyInput[] = [];
  function criarVaga(eq: InfoEquipe, cargo: string, empresa: string, extra: { nivel: string | null; local: string | null; observacao: string | null }): VagaMem {
    const id = randomUUID();
    vagasNovas.push({ id, contrato: eq.contrato, equipe: eq.nome, atividade: eq.atividade || "—", cargo, empresa, cliente: eq.cliente, nivel: extra.nivel, local: extra.local, status: "Vigente", observacao: extra.observacao });
    const chave = chaveDaVaga(eq.contrato, eq.nome, cargo, empresa);
    const vaga = { id, chave };
    const m = grupos.get(chave);
    if (m) m.push(vaga);
    else grupos.set(chave, [vaga]);
    return vaga;
  }

  const chavesDoQuadro = new Set<string>();
  if (est) {
    const porChave = new Map<string, { eq: InfoEquipe; cargo: string; empresa: string; qtd: number; nivel: string | null; local: string | null; observacao: string | null }>();
    for (const q of est.vagas) {
      const eq = equipePorCodigo.get(normalizar(q.equipe));
      if (!eq) {
        avisos.push(`Vagas: a equipe "${q.equipe}" não está na aba Equipes; a linha de ${limpo(q.cargo) ?? "cargo em branco"} foi ignorada.`);
        continue;
      }
      const cargo = limpo(q.cargo) ?? "—";
      const empresa = limpo(q.empresa) ?? "—";
      const chave = chaveDaVaga(eq.contrato, eq.nome, cargo, empresa);
      const qtd = Math.max(1, Math.min(200, Math.floor(Number(q.qtd) || 1)));
      const atual = porChave.get(chave);
      if (atual) atual.qtd += qtd;
      else porChave.set(chave, { eq, cargo, empresa, qtd, nivel: limpo(q.nivel), local: limpo(q.local), observacao: limpo(q.observacao) });
    }
    for (const [chave, g] of porChave) {
      chavesDoQuadro.add(chave);
      const jaTem = grupos.get(chave)?.length ?? 0;
      for (let i = jaTem; i < g.qtd; i++) {
        criarVaga(g.eq, g.cargo, g.empresa, { nivel: g.nivel, local: g.local, observacao: g.observacao });
        resumo.vagasDoQuadro++;
      }
    }
  }

  // ---------- 5. quem ocupa o quê (para não colocar duas pessoas na mesma vaga ao mesmo tempo) ----------
  const ocupPorVaga = new Map<string, Ocup[]>();
  const naoMexidas = await tx.vagaOcupacao.findMany({
    where: { inicio: { lte: ateD }, OR: [{ fim: null }, { fim: { gte: deD } }] },
    select: { vagaId: true, pessoaId: true, inicio: true, fim: true },
  });
  for (const o of naoMexidas) {
    const lista = ocupPorVaga.get(o.vagaId);
    const item = { pessoaId: o.pessoaId, ini: txt(o.inicio), fim: o.fim ? txt(o.fim) : null };
    if (lista) lista.push(item);
    else ocupPorVaga.set(o.vagaId, [item]);
  }
  function livre(vagaId: string, pessoaId: string, ini: string, fim: string): boolean {
    for (const x of ocupPorVaga.get(vagaId) ?? []) {
      if (x.pessoaId === pessoaId) continue;
      const xf = x.fim ?? "9999-12-31";
      if (x.ini <= fim && xf >= ini) return false;
    }
    return true;
  }

  // ---------- 6. corridas -> ocupações ----------
  const novasOcup: Prisma.VagaOcupacaoCreateManyInput[] = [];
  const ultimaVaga = new Map<string, string>(); // `${pessoaId}|${chave}` -> vagaId
  const codigosSemEquipe = new Map<string, number>();
  const ordenadas = [...doLote.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, "pt-BR"));
  for (const [pessoaId, p] of ordenadas) {
    const cargo = limpo(p.cargo) ?? "—";
    const empresa = limpo(p.empresa) ?? "—";
    const corridas = [...p.dias].sort((x, y) => x[0].localeCompare(y[0]));
    let indiceUltima = -1;
    let fimUltima = "";
    for (const [ini, fim, codigoBruto] of corridas) {
      const eq = equipePorCodigo.get(normalizar(codigoBruto));
      if (!eq) {
        codigosSemEquipe.set(codigoBruto, (codigosSemEquipe.get(codigoBruto) ?? 0) + contarDias(ini, fim));
        continue;
      }
      const chave = chaveDaVaga(eq.contrato, eq.nome, cargo, empresa);
      const lista = grupos.get(chave) ?? [];
      let escolhida: VagaMem | undefined;
      const preferida = ultimaVaga.get(`${pessoaId}|${chave}`);
      if (preferida) {
        const pv = lista.find((x) => x.id === preferida);
        if (pv && livre(pv.id, pessoaId, ini, fim)) escolhida = pv;
      }
      if (!escolhida) escolhida = lista.find((x) => livre(x.id, pessoaId, ini, fim));
      if (!escolhida) {
        escolhida = criarVaga(eq, cargo, empresa, { nivel: limpo(p.nivel), local: limpo(p.localBase), observacao: "Fora do quadro (criada pela planilha de dias)" });
        resumo.vagasExtras++;
      }
      ultimaVaga.set(`${pessoaId}|${chave}`, escolhida.id);
      const item = { pessoaId, ini, fim };
      const o = ocupPorVaga.get(escolhida.id);
      if (o) o.push(item);
      else ocupPorVaga.set(escolhida.id, [item]);
      novasOcup.push({ id: randomUUID(), vagaId: escolhida.id, pessoaId, inicio: dia(ini), fim: dia(fim), origem: "controle", vigente: false });
      indiceUltima = novasOcup.length - 1;
      fimUltima = fim;
      resumo.diasTrabalhados += contarDias(ini, fim);
    }
    if (indiceUltima >= 0) {
      if (pessoaVigente(p, fimUltima, ate)) {
        novasOcup[indiceUltima].vigente = true;
        resumo.pessoasVigentes++;
      } else {
        resumo.pessoasForaDaEquipe++;
        const ultimo = (limpo(p.ultimoCodigo) ?? "").toUpperCase();
        if (ultimo !== "DL" && normalizar(p.situacao ?? "") !== "desligado") avisos.push(`${p.nome}: sem dia trabalhado desde ${fimUltima}; considerada fora da equipe.`);
      }
    } else if (p.dias.length === 0) {
      avisos.push(`${p.nome}: nenhum dia com código de equipe no período.`);
    }
  }
  for (const [codigo, n] of codigosSemEquipe) avisos.push(`Código "${codigo}" não está na aba Equipes: ${n} dia(s) ignorado(s).`);

  // conferência: ninguém deve ocupar a mesma vaga ao mesmo tempo que outra pessoa (não acontece com o que esta
  // importação cria; pode aparecer em dados antigos que já estavam no banco)
  let vagasComConflito = 0;
  for (const lista of ocupPorVaga.values()) {
    const ord = [...lista].sort((a, b) => a.ini.localeCompare(b.ini));
    let maxFim = "";
    let pessoaDoMax = "";
    for (const x of ord) {
      if (maxFim !== "" && x.ini <= maxFim && x.pessoaId !== pessoaDoMax) {
        vagasComConflito++;
        break;
      }
      const xf = x.fim ?? "9999-12-31";
      if (xf > maxFim) {
        maxFim = xf;
        pessoaDoMax = x.pessoaId;
      }
    }
  }
  if (vagasComConflito > 0) avisos.push(`Atenção: ${vagasComConflito} vaga(s) ficaram com duas pessoas ao mesmo tempo (dados antigos que já estavam no sistema).`);

  // ---------- 7. grava ----------
  if (vagasNovas.length > 0) for (let i = 0; i < vagasNovas.length; i += 1000) await tx.vaga.createMany({ data: vagasNovas.slice(i, i + 1000) });
  for (let i = 0; i < novasOcup.length; i += 1000) await tx.vagaOcupacao.createMany({ data: novasOcup.slice(i, i + 1000) });
  if (caudas.length > 0) await tx.vagaOcupacao.createMany({ data: caudas });
  resumo.ocupacoesCriadas = novasOcup.length;

  // ---------- 8. estrutura completa: o que não está mais no quadro e ninguém usa sai de uso ----------
  if (est?.completa) {
    for (const v of vagasAtivas) {
      const chave = chaveDaVaga(v.contrato, v.equipe, v.cargo, v.empresa);
      if (chavesDoQuadro.has(chave)) continue;
      if ((ocupPorVaga.get(v.id) ?? []).length > 0) continue;
      await tx.vaga.update({ where: { id: v.id }, data: { ativa: false } });
      resumo.vagasDesativadas++;
    }
  }

  return resumo;
}
