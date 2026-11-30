import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigir } from "@/lib/efetivos/servidor";

// Ferramenta de uso unico: estica o inicio das ocupacoes recem-importadas (hoje) pra 1 ano atras,
// só pra ter dado espalhado no tempo pra demonstração/apresentação. Não cria nem apaga nada - só
// muda a data de início de ocupações que já existem. Pode rodar de novo sem duplicar (idempotente:
// só mexe em quem ainda está com início de hoje).
export async function POST(req: Request) {
  const a = await exigir("global");
  if ("erro" in a) return a.erro;

  const hoje = new Date();
  hoje.setUTCHours(0, 0, 0, 0);
  const umAnoAtras = new Date(hoje);
  umAnoAtras.setUTCDate(umAnoAtras.getUTCDate() - 365);

  const resultado = await prisma.vagaOcupacao.updateMany({
    where: { inicio: hoje, fim: null },
    data: { inicio: umAnoAtras },
  });

  return NextResponse.json({ ocupacoesEstendidas: resultado.count, de: hoje.toISOString().slice(0, 10), para: umAnoAtras.toISOString().slice(0, 10) });
}
