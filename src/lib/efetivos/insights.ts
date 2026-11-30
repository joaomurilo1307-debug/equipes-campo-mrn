// Contas dos insights do dashboard (pessoa-dias por contrato, tendências, variações e alertas).
// Só funções puras: recebem as "linhas" (pessoa × contrato × dias trabalhados) e devolvem números e frases,
// para que a tela e os testes usem exatamente as mesmas contas.

export type LinhaDias = { pessoaId: string; nome: string; contrato: string; dias: Set<string> };
export type ResumoMacro = { contrato: string; pessoas: number; pessoaDias: number; vagasAbertas: number; vagasTotal: number };
export type Janela = { de: string; ate: string };
/** Um período do gráfico (semana de segunda a domingo, ou mês), já recortado pela janela que está na tela. */
export type Bucket = { chave: string; rotulo: string; de: string; ate: string; dias: number; parcial: boolean };
export type SerieContrato = { contrato: string; pessoaDias: number[]; mediaDia: number[] };
export type TipoInsight = "alta" | "queda" | "alerta" | "info";
export type Insight = { id: string; tipo: TipoInsight; titulo: string; texto: string; contrato?: string };

const MS_DIA = 86400000;
const MES_ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export const diaParaNumero = (s: string): number => Math.floor(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / MS_DIA);
export const numeroParaDia = (n: number): string => new Date(n * MS_DIA).toISOString().slice(0, 10);
export const fmtDiaMes = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const fmtDiaCompleto = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const fmtNum = (n: number, casas = 1): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });

/** Segunda-feira da semana do dia informado. */
export function segundaDaSemana(dia: string): string {
  const n = diaParaNumero(dia);
  const dow = new Date(n * MS_DIA).getUTCDay(); // 0 = domingo
  return numeroParaDia(n - ((dow + 6) % 7));
}

/** Último dia do mês "AAAA-MM". */
export function fimDoMes(mes: string): string {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  return numeroParaDia(Math.floor(Date.UTC(a, m, 1) / MS_DIA) - 1);
}

/** Semanas (segunda a domingo) ou meses que cobrem a janela; as pontas ficam recortadas e marcadas como parciais. */
export function gerarBuckets(janela: Janela, por: "semana" | "mes"): Bucket[] {
  const out: Bucket[] = [];
  if (janela.de > janela.ate) return out;
  const fimJanela = diaParaNumero(janela.ate);
  let n = diaParaNumero(janela.de);
  while (n <= fimJanela) {
    const dia = numeroParaDia(n);
    let ini: string;
    let fimTeorico: string;
    let chave: string;
    let rotulo: string;
    if (por === "semana") {
      ini = segundaDaSemana(dia);
      fimTeorico = numeroParaDia(diaParaNumero(ini) + 6);
      chave = ini;
      rotulo = fmtDiaMes(ini);
    } else {
      const mes = dia.slice(0, 7);
      ini = `${mes}-01`;
      fimTeorico = fimDoMes(mes);
      chave = mes;
      rotulo = `${MES_ABREV[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`;
    }
    const de = ini < janela.de ? janela.de : ini;
    const ate = fimTeorico > janela.ate ? janela.ate : fimTeorico;
    out.push({ chave, rotulo, de, ate, dias: diaParaNumero(ate) - diaParaNumero(de) + 1, parcial: ini < janela.de || fimTeorico > janela.ate });
    n = diaParaNumero(fimTeorico) + 1;
  }
  return out;
}

/** Pessoa-dias e média de pessoas por dia, por contrato, em cada período. Ordenado do contrato com mais pessoa-dias para o menor. */
export function seriePorContrato(linhas: LinhaDias[], buckets: Bucket[]): SerieContrato[] {
  const indiceDoDia = new Map<string, number>();
  buckets.forEach((b, i) => {
    for (let n = diaParaNumero(b.de), f = diaParaNumero(b.ate); n <= f; n++) indiceDoDia.set(numeroParaDia(n), i);
  });
  const soma = new Map<string, number[]>();
  for (const l of linhas) {
    let v = soma.get(l.contrato);
    if (!v) {
      v = new Array<number>(buckets.length).fill(0);
      soma.set(l.contrato, v);
    }
    for (const d of l.dias) {
      const i = indiceDoDia.get(d);
      if (i !== undefined) v[i]++;
    }
  }
  const total = (v: number[]) => v.reduce((s, x) => s + x, 0);
  return [...soma.entries()]
    .map(([contrato, pessoaDias]) => ({ contrato, pessoaDias, mediaDia: pessoaDias.map((x, i) => Math.round((x / Math.max(1, buckets[i].dias)) * 10) / 10) }))
    .sort((a, b) => total(b.pessoaDias) - total(a.pessoaDias) || a.contrato.localeCompare(b.contrato, "pt-BR"));
}

/** Pessoas distintas trabalhando em cada dia da janela (todos os contratos juntos). */
export function pessoasPorDia(linhas: LinhaDias[], janela: Janela): Map<string, number> {
  const conjuntos = new Map<string, Set<string>>();
  for (const l of linhas) {
    for (const d of l.dias) {
      if (d < janela.de || d > janela.ate) continue;
      let s = conjuntos.get(d);
      if (!s) {
        s = new Set<string>();
        conjuntos.set(d, s);
      }
      s.add(l.pessoaId);
    }
  }
  const out = new Map<string, number>();
  for (const [d, s] of conjuntos) out.set(d, s.size);
  return out;
}

/** Pessoas por dia de um contrato na janela (cada pessoa conta uma vez por dia). */
function pessoasPorDiaDoContrato(linhas: LinhaDias[], janela: Janela): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const l of linhas) {
    let m = out.get(l.contrato);
    if (!m) {
      m = new Map<string, number>();
      out.set(l.contrato, m);
    }
    for (const d of l.dias) {
      if (d < janela.de || d > janela.ate) continue;
      m.set(d, (m.get(d) ?? 0) + 1);
    }
  }
  return out;
}

function mediaNoIntervalo(porDia: Map<string, number>, de: string, ate: string): number {
  const n0 = diaParaNumero(de);
  const n1 = diaParaNumero(ate);
  let s = 0;
  for (let n = n0; n <= n1; n++) s += porDia.get(numeroParaDia(n)) ?? 0;
  return s / Math.max(1, n1 - n0 + 1);
}

const variacaoPct = (atual: number, base: number): number | null => (base > 0 ? ((atual - base) / base) * 100 : null);
const textoVariacao = (v: number | null): string => (v === null ? "" : Math.abs(v) < 3 ? "estável" : `${v > 0 ? "+" : "−"}${fmtNum(Math.abs(v), 0)}%`);

export type VariacaoContrato = { contrato: string; base: number; atual: number; variacao: number | null };

/** Média de pessoas por dia nos últimos `dias` dias da janela contra os `dias` anteriores, por contrato. Vazio se a janela for curta. */
export function variacaoPorContrato(linhas: LinhaDias[], janela: Janela, dias = 28): VariacaoContrato[] {
  const fim = diaParaNumero(janela.ate);
  if (fim - diaParaNumero(janela.de) + 1 < dias * 2) return [];
  const recente = { de: numeroParaDia(fim - dias + 1), ate: janela.ate };
  const anterior = { de: numeroParaDia(fim - dias * 2 + 1), ate: numeroParaDia(fim - dias) };
  const porContrato = pessoasPorDiaDoContrato(linhas, janela);
  return [...porContrato.entries()]
    .map(([contrato, m]) => {
      const atual = mediaNoIntervalo(m, recente.de, recente.ate);
      const base = mediaNoIntervalo(m, anterior.de, anterior.ate);
      return { contrato, base, atual, variacao: variacaoPct(atual, base) };
    })
    .filter((v) => v.base > 0 || v.atual > 0)
    .sort((a, b) => (b.variacao ?? (b.atual > 0 ? 1e9 : 0)) - (a.variacao ?? (a.atual > 0 ? 1e9 : 0)));
}

export type PessoaEmVariosContratos = { pessoaId: string; nome: string; contratos: { contrato: string; dias: number }[]; diasTotal: number };

/** Quem trabalhou em mais de um contrato no período, de quem mais circulou para quem menos. */
export function pessoasEmVariosContratos(linhas: LinhaDias[]): PessoaEmVariosContratos[] {
  const porPessoa = new Map<string, PessoaEmVariosContratos>();
  for (const l of linhas) {
    let p = porPessoa.get(l.pessoaId);
    if (!p) {
      p = { pessoaId: l.pessoaId, nome: l.nome, contratos: [], diasTotal: 0 };
      porPessoa.set(l.pessoaId, p);
    }
    p.contratos.push({ contrato: l.contrato, dias: l.dias.size });
    p.diasTotal += l.dias.size;
  }
  return [...porPessoa.values()]
    .filter((p) => p.contratos.length > 1)
    .map((p) => ({ ...p, contratos: [...p.contratos].sort((a, b) => b.dias - a.dias) }))
    .sort((a, b) => b.contratos.length - a.contratos.length || b.diasTotal - a.diasTotal || a.nome.localeCompare(b.nome, "pt-BR"));
}

const diaDaSemana = (dia: string): number => new Date(diaParaNumero(dia) * MS_DIA).getUTCDay();

/** Frases e alertas do dashboard, geradas só com o que os dados mostram. A janela é a parte do período que tem dado. */
export function gerarInsights({ linhas, macro, janela }: { linhas: LinhaDias[]; macro: ResumoMacro[]; janela: Janela }): Insight[] {
  const out: Insight[] = [];
  const nDias = diaParaNumero(janela.ate) - diaParaNumero(janela.de) + 1;
  if (linhas.length === 0 || nDias < 1) return out;
  const porDia = pessoasPorDia(linhas, janela);
  const fim = diaParaNumero(janela.ate);

  // 1) panorama: últimos 28 dias contra os 28 anteriores
  if (nDias >= 56) {
    const atual = mediaNoIntervalo(porDia, numeroParaDia(fim - 27), janela.ate);
    const base = mediaNoIntervalo(porDia, numeroParaDia(fim - 55), numeroParaDia(fim - 28));
    const v = variacaoPct(atual, base);
    const tipo: TipoInsight = v === null || Math.abs(v) < 3 ? "info" : v > 0 ? "alta" : "queda";
    const comparacao = v === null ? "" : Math.abs(v) < 3 ? `, estável em relação aos 28 dias anteriores (${fmtNum(base)})` : `, ${textoVariacao(v)} em relação aos 28 dias anteriores (${fmtNum(base)})`;
    out.push({
      id: "panorama",
      tipo,
      titulo: "Efetivo em campo",
      texto: `Nos últimos 28 dias (${fmtDiaMes(numeroParaDia(fim - 27))} a ${fmtDiaMes(janela.ate)}) havia em média ${fmtNum(atual)} pessoas por dia trabalhando${comparacao}.`,
    });
  }

  // 2) tendência das últimas 8 semanas completas
  const semanas = gerarBuckets(janela, "semana").filter((b) => !b.parcial);
  if (semanas.length >= 8) {
    const ult = semanas.slice(-8).map((b) => mediaNoIntervalo(porDia, b.de, b.ate));
    const primeira = (ult[0] + ult[1] + ult[2] + ult[3]) / 4;
    const segunda = (ult[4] + ult[5] + ult[6] + ult[7]) / 4;
    const v = variacaoPct(segunda, primeira);
    const tipo: TipoInsight = v === null || Math.abs(v) < 3 ? "info" : v > 0 ? "alta" : "queda";
    out.push({
      id: "tendencia",
      tipo,
      titulo: "Tendência das últimas 8 semanas",
      texto:
        v === null || Math.abs(v) < 3
          ? `O efetivo ficou estável: ${fmtNum(primeira)} pessoas por dia nas 4 primeiras semanas e ${fmtNum(segunda)} nas 4 últimas.`
          : `O efetivo ${v > 0 ? "subiu" : "caiu"} ${fmtNum(Math.abs(v), 0)}%: de ${fmtNum(primeira)} pessoas por dia (4 primeiras semanas) para ${fmtNum(segunda)} (4 últimas).`,
    });
  }

  // 3) contratos que mais cresceram e mais caíram (28 dias contra 28 dias)
  const variacoes = variacaoPorContrato(linhas, janela, 28);
  const subiram = variacoes.filter((x) => x.atual - x.base >= 0.5 && (x.variacao === null || x.variacao >= 10)).slice(0, 2);
  const cairam = [...variacoes]
    .reverse()
    .filter((x) => x.base - x.atual >= 0.5 && x.variacao !== null && x.variacao <= -10)
    .slice(0, 2);
  for (const x of subiram) {
    out.push({
      id: `sobe-${x.contrato}`,
      tipo: "alta",
      titulo: `${x.contrato} cresceu`,
      contrato: x.contrato,
      texto: x.base === 0 ? `Passou de nenhuma pessoa para ${fmtNum(x.atual)} por dia nos últimos 28 dias.` : `Média de ${fmtNum(x.base)} para ${fmtNum(x.atual)} pessoas por dia (${textoVariacao(x.variacao)}) nos últimos 28 dias contra os 28 anteriores.`,
    });
  }
  for (const x of cairam) {
    out.push({
      id: `cai-${x.contrato}`,
      tipo: "queda",
      titulo: `${x.contrato} diminuiu`,
      contrato: x.contrato,
      texto: `Média de ${fmtNum(x.base)} para ${fmtNum(x.atual)} pessoas por dia (${textoVariacao(x.variacao)}) nos últimos 28 dias contra os 28 anteriores.`,
    });
  }

  // 4) concentração dos pessoa-dias
  const totalPD = macro.reduce((s, c) => s + c.pessoaDias, 0);
  const ordenados = [...macro].filter((c) => c.pessoaDias > 0).sort((a, b) => b.pessoaDias - a.pessoaDias);
  if (ordenados.length >= 2 && totalPD > 0) {
    const s1 = (ordenados[0].pessoaDias / totalPD) * 100;
    const s2 = ((ordenados[0].pessoaDias + ordenados[1].pessoaDias) / totalPD) * 100;
    out.push({
      id: "concentracao",
      tipo: s1 >= 50 ? "alerta" : "info",
      titulo: "Concentração por contrato",
      contrato: ordenados[0].contrato,
      texto: `${ordenados[0].contrato} concentra ${fmtNum(s1, 0)}% dos pessoa-dias do período; os dois maiores contratos (${ordenados[0].contrato} e ${ordenados[1].contrato}) somam ${fmtNum(s2, 0)}%.`,
    });
  }

  // 5) vagas abertas
  const totalVagas = macro.reduce((s, c) => s + c.vagasTotal, 0);
  const totalAbertas = macro.reduce((s, c) => s + c.vagasAbertas, 0);
  if (totalVagas > 0) {
    const pior = [...macro].filter((c) => c.vagasTotal >= 3).sort((a, b) => b.vagasAbertas / b.vagasTotal - a.vagasAbertas / a.vagasTotal)[0];
    const semAberta = macro.filter((c) => c.vagasTotal > 0 && c.vagasAbertas === 0).map((c) => c.contrato);
    const pctTotal = (totalAbertas / totalVagas) * 100;
    let texto = `${totalAbertas} de ${totalVagas} vagas estão abertas (${fmtNum(pctTotal, 0)}%).`;
    if (pior && pior.vagasAbertas > 0) texto += ` A maior proporção é em ${pior.contrato}: ${pior.vagasAbertas} de ${pior.vagasTotal} (${fmtNum((pior.vagasAbertas / pior.vagasTotal) * 100, 0)}%).`;
    if (semAberta.length > 0) texto += ` Sem vaga aberta: ${semAberta.join(", ")}.`;
    out.push({ id: "vagas", tipo: pctTotal >= 40 ? "alerta" : "info", titulo: "Vagas abertas", contrato: pior && pior.vagasAbertas > 0 ? pior.contrato : undefined, texto });
  }

  // 6) quem tem dia no período mas nenhum nos últimos 14 dias
  if (nDias >= 30) {
    const ultimoDia = new Map<string, { nome: string; ultimo: string; total: number }>();
    for (const l of linhas) {
      let maior = "";
      for (const d of l.dias) if (d > maior) maior = d;
      const atual = ultimoDia.get(l.pessoaId);
      if (!atual) ultimoDia.set(l.pessoaId, { nome: l.nome, ultimo: maior, total: l.dias.size });
      else {
        if (maior > atual.ultimo) atual.ultimo = maior;
        atual.total += l.dias.size;
      }
    }
    const corte = numeroParaDia(fim - 13);
    const sumidos = [...ultimoDia.values()].filter((p) => p.ultimo !== "" && p.ultimo < corte && p.total >= 5).sort((a, b) => b.ultimo.localeCompare(a.ultimo));
    if (sumidos.length > 0) {
      const nomes = sumidos.slice(0, 5).map((p) => p.nome).join(", ");
      out.push({
        id: "sem-dias-recentes",
        tipo: "alerta",
        titulo: "Sem dias nas últimas 2 semanas",
        texto: `${sumidos.length} ${sumidos.length === 1 ? "pessoa teve" : "pessoas tiveram"} dias de trabalho no período, mas nenhum desde ${fmtDiaMes(corte)}: ${nomes}${sumidos.length > 5 ? " e outras" : ""}. Vale conferir se saíram da equipe ou se faltou lançar.`,
      });
    }
  }

  // 7) circulação entre contratos
  const pessoasTotal = new Set(linhas.map((l) => l.pessoaId)).size;
  const varios = pessoasEmVariosContratos(linhas);
  if (varios.length > 0 && pessoasTotal > 0) {
    const nomes = varios
      .slice(0, 3)
      .map((p) => `${p.nome} (${p.contratos.length})`)
      .join(", ");
    out.push({
      id: "circulacao",
      tipo: "info",
      titulo: "Pessoas em mais de um contrato",
      texto: `${varios.length} de ${pessoasTotal} pessoas (${fmtNum((varios.length / pessoasTotal) * 100, 0)}%) trabalharam em mais de um contrato no período. Mais circulação: ${nomes}.`,
    });
  }

  // 8) pico e vale do efetivo (só os últimos 90 dias: o começo dos dados costuma ter pouca gente lançada)
  const inicioRecente = numeroParaDia(Math.max(diaParaNumero(janela.de), fim - 89));
  const dias = [...porDia.entries()].filter(([d, n]) => n > 0 && d >= inicioRecente);
  if (dias.length >= 7) {
    const pico = dias.reduce((a, b) => (b[1] > a[1] ? b : a));
    const uteis = dias.filter(([d]) => diaDaSemana(d) >= 1 && diaDaSemana(d) <= 5);
    const vale = uteis.length > 0 ? uteis.reduce((a, b) => (b[1] < a[1] ? b : a)) : null;
    const pessoas = (n: number) => `${n} ${n === 1 ? "pessoa" : "pessoas"}`;
    out.push({
      id: "pico-vale",
      tipo: "info",
      titulo: "Pico e vale do efetivo",
      texto: `Nos últimos ${fim - diaParaNumero(inicioRecente) + 1} dias, o maior efetivo foi de ${pessoas(pico[1])} em ${fmtDiaMes(pico[0])}.${vale ? ` O menor em dia útil foi de ${pessoas(vale[1])} em ${fmtDiaMes(vale[0])}.` : ""}`,
    });
  }

  // 9) fim de semana contra dias úteis
  let somaUtil = 0;
  let nUtil = 0;
  let somaFim = 0;
  let nFim = 0;
  for (let n = diaParaNumero(janela.de); n <= fim; n++) {
    const d = numeroParaDia(n);
    const dow = diaDaSemana(d);
    const v = porDia.get(d) ?? 0;
    if (dow === 0 || dow === 6) {
      somaFim += v;
      nFim++;
    } else {
      somaUtil += v;
      nUtil++;
    }
  }
  if (nUtil >= 10 && nFim >= 4 && somaUtil / nUtil >= 1) {
    const mu = somaUtil / nUtil;
    const mf = somaFim / nFim;
    out.push({
      id: "fim-de-semana",
      tipo: "info",
      titulo: "Fins de semana",
      texto: `Aos sábados e domingos trabalham em média ${fmtNum(mf)} pessoas, ${fmtNum((mf / mu) * 100, 0)}% do efetivo dos dias úteis (${fmtNum(mu)}).`,
    });
  }

  // alertas e quedas primeiro, depois altas e informações
  const prioridade: Record<TipoInsight, number> = { alerta: 0, queda: 1, alta: 2, info: 3 };
  return out.map((x, i) => ({ x, i })).sort((a, b) => prioridade[a.x.tipo] - prioridade[b.x.tipo] || a.i - b.i).map((p) => p.x);
}
