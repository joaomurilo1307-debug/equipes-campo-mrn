import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dataDe, exigir, registrar } from "@/lib/efetivos/servidor";
import { instanteBrasilia } from "@/lib/efetivos/hoje";

// Encerra uma equipe: fecha a ocupação de quem estava nas vagas dela (hoje) e marca as vagas como
// inativas. Não apaga nada — fica no histórico. Pensado pra quando a previsão de término chega mesmo.
export async function POST(req: Request) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;
  const body = await req.json().catch(() => null as any);
  if (!body || typeof body.contrato !== "string" || typeof body.nome !== "string") {
    return NextResponse.json({ error: "Informe contrato e nome da equipe." }, { status: 422 });
  }
  const hoje = dataDe(instanteBrasilia().iso);

  const vagas = await prisma.vaga.findMany({ where: { contrato: body.contrato, equipe: body.nome, ativa: true }, include: { ocupacoes: { where: { fim: null } } } });
  let pessoasEncerradas = 0;
  await prisma.$transaction(async (tx) => {
    for (const v of vagas) {
      for (const o of v.ocupacoes) {
        await tx.vagaOcupacao.update({ where: { id: o.id }, data: { fim: hoje } });
        pessoasEncerradas++;
      }
      await tx.vaga.update({ where: { id: v.id }, data: { ativa: false } });
    }
    await tx.equipe.upsert({
      where: { contrato_nome: { contrato: body.contrato, nome: body.nome } },
      update: { ativa: false },
      create: { contrato: body.contrato, nome: body.nome, ativa: false },
    });
  });

  await registrar(a.userId, "ENCERRAR_EQUIPE", "EQUIPE", undefined, `Equipe "${body.nome}" (${body.contrato}) encerrada por ${a.nome}: ${vagas.length} vaga(s) fechada(s), ${pessoasEncerradas} pessoa(s) liberada(s).`);
  return NextResponse.json({ vagasEncerradas: vagas.length, pessoasEncerradas });
}
