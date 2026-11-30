import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { diaDe, exigir } from "@/lib/efetivos/servidor";

// Dados para a tela de visualização (macro contrato -> micro pessoa/dia) e os dashboards. Devolve as
// vagas (ativas e inativas, para o histórico) e as ocupações (abertas e fechadas) dentro do período
// pedido; quem usa (o front) monta os dias e as contagens a partir disso — é só isto que muda quando o
// período muda, então fica num lugar só.
export async function GET(req: Request) {
  const a = await exigir("ver");
  if ("erro" in a) return a.erro;

  const url = new URL(req.url);
  const de = url.searchParams.get("de");
  const ate = url.searchParams.get("ate");
  const desde = de ? new Date(`${de}T00:00:00.000Z`) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const ateQuando = ate ? new Date(`${ate}T23:59:59.999Z`) : new Date();

  const filtroCliente = a.cliente ? { OR: [{ cliente: a.cliente }, { cliente: null }] } : {};

  const vagas = await prisma.vaga.findMany({
    where: filtroCliente,
    select: { id: true, contrato: true, equipe: true, atividade: true, cargo: true, empresa: true, nivel: true, local: true, veiculoRef: true, status: true, ativa: true, cliente: true },
    orderBy: [{ contrato: "asc" }, { equipe: "asc" }],
  });
  const idsDasVagas = vagas.map((v) => v.id);

  const ocupacoes = await prisma.vagaOcupacao.findMany({
    where: { vagaId: { in: idsDasVagas }, inicio: { lte: ateQuando }, OR: [{ fim: null }, { vigente: true }, { fim: { gte: desde } }] },
    select: { id: true, vagaId: true, pessoaId: true, inicio: true, fim: true, vigente: true },
  });
  const idsDasPessoas = [...new Set(ocupacoes.map((o) => o.pessoaId))];
  const pessoas = await prisma.pessoa.findMany({
    where: { id: { in: idsDasPessoas } },
    select: { id: true, nome: true, empresa: true, nomeCompleto: true, cargo: true, nivel: true, equipePrincipal: true, contratoPrincipal: true, usaCarro: true, dirige4x4: true, carro: true, localBase: true, telefone: true, situacao: true },
  });

  // até que dia a base tem dado (última importação): o dashboard não conta como "queda" os dias que ainda não foram lançados
  const ultima = await prisma.importacao.findFirst({ orderBy: { dataReferencia: "desc" }, select: { dataReferencia: true, arquivo: true } });

  return NextResponse.json({
    periodo: { de: diaDe(desde), ate: diaDe(ateQuando) },
    ultimaImportacao: ultima ? { dataReferencia: ultima.dataReferencia.toISOString().slice(0, 10), arquivo: ultima.arquivo } : null,
    vagas,
    pessoas,
    ocupacoes: ocupacoes.map((o) => ({ id: o.id, vagaId: o.vagaId, pessoaId: o.pessoaId, inicio: diaDe(o.inicio), fim: diaDe(o.fim), vigente: o.vigente })),
  });
}
