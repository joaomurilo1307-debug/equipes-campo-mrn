import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dataDe, diaDe, exigir } from "@/lib/efetivos/servidor";
import { dataValida } from "@/lib/efetivos/disponibilidade";
import { normalizar } from "@/lib/efetivos/importarPlanilha";

// Equipe aqui é só a camada de planejamento (data de início / previsão de término) em cima do que já
// existe em Vaga.contrato + Vaga.equipe (que vem da planilha). Criar uma equipe não cria vaga nenhuma
// — é só registrar a previsão; as vagas de verdade continuam vindo da importação ou do cadastro manual.
export async function GET() {
  const a = await exigir("ver");
  if ("erro" in a) return a.erro;

  const filtroCliente = a.cliente ? { OR: [{ cliente: a.cliente }, { cliente: null }] } : {};
  const vagas = await prisma.vaga.findMany({
    where: { ativa: true, ...filtroCliente },
    select: { contrato: true, equipe: true, id: true, ocupacoes: { where: { OR: [{ fim: null }, { vigente: true }] }, select: { pessoaId: true } } },
  });

  const porChave = new Map<string, { contrato: string; equipe: string; vagas: number; pessoas: Set<string> }>();
  for (const v of vagas) {
    const chave = `${normalizar(v.contrato)}|${normalizar(v.equipe)}`;
    let g = porChave.get(chave);
    if (!g) {
      g = { contrato: v.contrato, equipe: v.equipe, vagas: 0, pessoas: new Set() };
      porChave.set(chave, g);
    }
    g.vagas++;
    for (const o of v.ocupacoes) g.pessoas.add(o.pessoaId);
  }

  const metadados = await prisma.equipe.findMany({ where: { ativa: true } });
  const metaPorChave = new Map(metadados.map((m) => [`${normalizar(m.contrato)}|${normalizar(m.nome)}`, m]));

  // equipes registradas que ainda não têm nenhuma vaga (recém-criadas) também entram
  for (const m of metadados) {
    const chave = `${normalizar(m.contrato)}|${normalizar(m.nome)}`;
    if (!porChave.has(chave)) porChave.set(chave, { contrato: m.contrato, equipe: m.nome, vagas: 0, pessoas: new Set() });
  }

  const lista = [...porChave.entries()].map(([chave, g]) => {
    const meta = metaPorChave.get(chave);
    return {
      id: meta?.id ?? null,
      contrato: g.contrato,
      equipe: g.equipe,
      vagas: g.vagas,
      pessoas: g.pessoas.size,
      dataInicio: diaDe(meta?.dataInicio ?? null),
      dataPrevisaoFim: diaDe(meta?.dataPrevisaoFim ?? null),
      observacao: meta?.observacao ?? null,
    };
  });
  lista.sort((x, y) => x.contrato.localeCompare(y.contrato) || x.equipe.localeCompare(y.equipe));

  return NextResponse.json({ equipes: lista });
}

export async function POST(req: Request) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;
  const body = await req.json().catch(() => null as any);
  if (!body || typeof body.contrato !== "string" || !body.contrato.trim() || typeof body.nome !== "string" || !body.nome.trim()) {
    return NextResponse.json({ error: "Informe contrato e nome da equipe." }, { status: 422 });
  }
  const existente = await prisma.equipe.findFirst({ where: { contrato: body.contrato.trim(), nome: body.nome.trim() } });
  if (existente) {
    const reativada = await prisma.equipe.update({ where: { id: existente.id }, data: { ativa: true } });
    return NextResponse.json({ id: reativada.id, reativada: true });
  }
  const criada = await prisma.equipe.create({
    data: { contrato: body.contrato.trim(), nome: body.nome.trim(), observacao: typeof body.observacao === "string" ? body.observacao.trim() || null : null },
  });
  return NextResponse.json({ id: criada.id });
}

/** Atualiza (ou cria, se a equipe só existe hoje por causa das vagas) a previsão de uma equipe. */
export async function PATCH(req: Request) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;
  const body = await req.json().catch(() => null as any);
  if (!body || typeof body.contrato !== "string" || !body.contrato.trim() || typeof body.nome !== "string" || !body.nome.trim()) {
    return NextResponse.json({ error: "Informe contrato e nome da equipe." }, { status: 422 });
  }
  const dataInicio = typeof body.dataInicio === "string" ? body.dataInicio.trim() : "";
  const dataPrevisaoFim = typeof body.dataPrevisaoFim === "string" ? body.dataPrevisaoFim.trim() : "";
  if (dataInicio && !dataValida(dataInicio)) return NextResponse.json({ error: "Data de início inválida." }, { status: 422 });
  if (dataPrevisaoFim && !dataValida(dataPrevisaoFim)) return NextResponse.json({ error: "Data de previsão de término inválida." }, { status: 422 });

  const dados = {
    dataInicio: dataInicio ? dataDe(dataInicio) : null,
    dataPrevisaoFim: dataPrevisaoFim ? dataDe(dataPrevisaoFim) : null,
    observacao: typeof body.observacao === "string" ? body.observacao.trim() || null : null,
    ativa: true,
  };
  const equipe = await prisma.equipe.upsert({
    where: { contrato_nome: { contrato: body.contrato.trim(), nome: body.nome.trim() } },
    update: dados,
    create: { contrato: body.contrato.trim(), nome: body.nome.trim(), ...dados },
  });
  return NextResponse.json({ id: equipe.id });
}
