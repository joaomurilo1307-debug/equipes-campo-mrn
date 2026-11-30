import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dataDe, exigir, registrar } from "@/lib/efetivos/servidor";
import { sincronizarControle, validarPayload, type ResumoControle } from "@/lib/efetivos/sincronizarControle";

// Atualização semanal a partir da "Planilha de Equipes MRN" (base de dados). Quem lê a planilha manda JSON:
// cadastros (contratos, equipes, vagas, pessoas) e, por pessoa, as corridas de dias na mesma equipe.
// A planilha é a fonte de verdade para as pessoas enviadas e para as datas do período; ver
// src/lib/efetivos/sincronizarControle.ts. Com ?simular=1 roda tudo de verdade dentro de uma transação e
// desfaz no final (devolve exatamente o que aconteceria, sem gravar).
class RollbackSimulacao extends Error {}

export async function POST(req: Request) {
  const acesso = await exigir("global");
  if ("erro" in acesso) return acesso.erro;

  const simular = new URL(req.url).searchParams.get("simular") === "1";
  const bruto = await req.json().catch(() => null);
  const v = validarPayload(bruto);
  if (!v.payload) return NextResponse.json({ error: v.erro ?? "Pedido inválido." }, { status: 422 });
  const payload = v.payload;

  let capturado: ResumoControle | null = null;
  try {
    await prisma.$transaction(
      async (tx) => {
        capturado = await sincronizarControle(tx, payload);
        if (simular) throw new RollbackSimulacao();
      },
      { timeout: 120000, maxWait: 15000 }
    );
  } catch (e) {
    if (!(e instanceof RollbackSimulacao)) throw e;
  }
  if (capturado === null) return NextResponse.json({ error: "Falha ao processar a planilha" }, { status: 500 });
  const resumo: ResumoControle = capturado;

  if (!simular) {
    const arquivo = typeof payload.arquivo === "string" && payload.arquivo.trim() ? payload.arquivo.trim() : "Planilha de Equipes MRN";
    await prisma.importacao.create({
      data: { arquivo, dataReferencia: dataDe(payload.periodo.ate), criadoPorNome: acesso.nome, resumo: resumo as unknown as Prisma.InputJsonValue },
    });
    await registrar(
      acesso.userId,
      "IMPORTACAO",
      "IMPORTACAO",
      undefined,
      `Planilha-base "${arquivo}" (${payload.periodo.de} a ${payload.periodo.ate}) sincronizada por ${acesso.nome}: ${resumo.pessoasNoLote} pessoa(s), ${resumo.ocupacoesCriadas} período(s) de trabalho, ${resumo.vagasDoQuadro} vaga(s) do quadro, ${resumo.vagasExtras} fora do quadro.`
    );
  }

  return NextResponse.json({ simulacao: simular, ...resumo });
}
