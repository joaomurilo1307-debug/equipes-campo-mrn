import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dataDe, exigir, registrar } from "@/lib/efetivos/servidor";
import { instanteBrasilia } from "@/lib/efetivos/hoje";
import { encontrarOuCriarPessoa } from "@/lib/efetivos/sincronizarBase";

// Cadastro de uma vaga nova (tela de cadastro). Quem está restrito a um cliente só cria vaga do
// próprio cliente, mesmo que informe outro no corpo do pedido.
export async function POST(req: Request) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;

  const body = await req.json().catch(() => null as any);
  if (!body) return NextResponse.json({ error: "Corpo do pedido inválido" }, { status: 422 });
  const obrigatorios = ["contrato", "equipe", "atividade", "cargo", "empresa"] as const;
  for (const campo of obrigatorios) {
    if (typeof body[campo] !== "string" || !body[campo].trim()) return NextResponse.json({ error: `Campo "${campo}" é obrigatório.` }, { status: 422 });
  }

  const vaga = await prisma.vaga.create({
    data: {
      contrato: body.contrato.trim(),
      equipe: body.equipe.trim(),
      atividade: body.atividade.trim(),
      cargo: body.cargo.trim(),
      empresa: body.empresa.trim(),
      cliente: a.cliente ?? (typeof body.cliente === "string" && body.cliente.trim() ? body.cliente.trim() : null),
      nivel: typeof body.nivel === "string" && body.nivel.trim() ? body.nivel.trim() : null,
      local: typeof body.local === "string" && body.local.trim() ? body.local.trim() : null,
      veiculoRef: typeof body.veiculoRef === "string" && body.veiculoRef.trim() ? body.veiculoRef.trim() : null,
      status: typeof body.status === "string" && body.status.trim() ? body.status.trim() : "Vigente",
      observacao: typeof body.observacao === "string" && body.observacao.trim() ? body.observacao.trim() : null,
    },
  });

  const nomeDaPessoa = typeof body.pessoaNome === "string" ? body.pessoaNome.trim() : "";
  if (nomeDaPessoa) {
    await prisma.$transaction(async (tx) => {
      const pessoa = await encontrarOuCriarPessoa(tx, nomeDaPessoa);
      await tx.vagaOcupacao.create({ data: { vagaId: vaga.id, pessoaId: pessoa.id, inicio: dataDe(instanteBrasilia().iso), origem: "manual" } });
    });
  }

  await registrar(a.userId, "NOVA_VAGA", "VAGA", vaga.id, `Vaga nova (${vaga.cargo}, ${vaga.contrato} / ${vaga.equipe}) cadastrada por ${a.nome}${nomeDaPessoa ? ` com ${nomeDaPessoa}` : ""}.`);
  return NextResponse.json({ id: vaga.id });
}
