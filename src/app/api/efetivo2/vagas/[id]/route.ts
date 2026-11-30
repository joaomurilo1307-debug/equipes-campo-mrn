import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dataDe, exigir, registrar } from "@/lib/efetivos/servidor";
import { instanteBrasilia } from "@/lib/efetivos/hoje";
import { normalizar } from "@/lib/efetivos/importarPlanilha";
import { encontrarOuCriarPessoa } from "@/lib/efetivos/sincronizarBase";

const CAMPOS_EDITAVEIS = ["contrato", "equipe", "atividade", "cargo", "empresa", "nivel", "local", "veiculoRef", "status", "observacao"] as const;

// Ajuste manual de uma vaga: trocar/adicionar/retirar a pessoa (campo "pessoaNome", string ou null) e/ou
// os outros campos. Isto é o que a tela de visualização usa para "arrumar" sem esperar a próxima
// importação — e o que a tela de cadastro usa para editar uma vaga já existente.
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;

  const vaga = await prisma.vaga.findUnique({ where: { id: params.id } });
  if (!vaga) return NextResponse.json({ error: "Vaga não encontrada" }, { status: 404 });
  if (a.cliente && vaga.cliente && vaga.cliente !== a.cliente) {
    return NextResponse.json({ error: `Isto não é do cliente ${a.cliente}: seu acesso é restrito a ${a.cliente}.` }, { status: 403 });
  }

  const body = await req.json().catch(() => null as any);
  if (!body) return NextResponse.json({ error: "Corpo do pedido inválido" }, { status: 422 });

  const hoje = dataDe(instanteBrasilia().iso);
  let pessoaEntrou: string | null = null;
  let pessoaSaiu: string | null = null;

  await prisma.$transaction(async (tx) => {
    const campos: Record<string, string | null> = {};
    for (const campo of CAMPOS_EDITAVEIS) {
      if (typeof body[campo] === "string" || body[campo] === null) campos[campo] = body[campo];
    }
    if (Object.keys(campos).length > 0) await tx.vaga.update({ where: { id: vaga.id }, data: campos });

    if ("pessoaNome" in body) {
      const novoNome = typeof body.pessoaNome === "string" ? body.pessoaNome.trim() : null;
      const atual = await tx.vagaOcupacao.findFirst({ where: { vagaId: vaga.id, OR: [{ fim: null }, { vigente: true }] }, include: { pessoa: true } });
      const mesmaPessoa = atual ? novoNome !== null && normalizar(atual.pessoa.nome) === normalizar(novoNome) : novoNome === null;
      if (!mesmaPessoa) {
        if (atual) {
          // ocupação aberta fecha hoje; a que veio da planilha (fim = último dia trabalhado) só deixa de ser vigente
          await tx.vagaOcupacao.update({ where: { id: atual.id }, data: atual.fim === null ? { fim: hoje, vigente: false } : { vigente: false } });
          pessoaSaiu = atual.pessoa.nome;
        }
        if (novoNome) {
          const pessoa = await encontrarOuCriarPessoa(tx, novoNome);
          await tx.vagaOcupacao.create({ data: { vagaId: vaga.id, pessoaId: pessoa.id, inicio: hoje, origem: "manual" } });
          pessoaEntrou = novoNome;
        }
      }
    }
  });

  const partes: string[] = [];
  if (pessoaSaiu && pessoaEntrou) partes.push(`${pessoaSaiu} saiu, ${pessoaEntrou} entrou`);
  else if (pessoaSaiu) partes.push(`${pessoaSaiu} saiu (vaga ficou aberta)`);
  else if (pessoaEntrou) partes.push(`${pessoaEntrou} entrou`);
  await registrar(a.userId, "AJUSTE_VAGA", "VAGA", vaga.id, `Vaga ${vaga.cargo} (${vaga.contrato} / ${vaga.equipe}) ajustada por ${a.nome}${partes.length ? ": " + partes.join("; ") : ""}.`);
  return NextResponse.json({ ok: true });
}
