import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dataDe, exigir, registrar } from "@/lib/efetivos/servidor";
import { dataValida } from "@/lib/efetivos/disponibilidade";
import { lerPlanilhasEfetivos } from "@/lib/efetivos/combinarPlanilhas";
import { instanteBrasilia } from "@/lib/efetivos/hoje";
import { sincronizarDaPlanilha, type ResumoSincronizacao } from "@/lib/efetivos/sincronizarBase";
import { tokenDeCargaValido } from "@/lib/efetivos/token";

const MAX_BYTES = 8 * 1024 * 1024;

// Carga a partir das planilhas do Samuel para o modelo simplificado (Pessoa/Vaga/VagaOcupacao).
// Diferente de /api/efetivos/importar (carga única, nunca sobrescreve): aqui a planilha É a fonte de
// verdade a cada importação — pode repetir toda semana. Quem desapareceu da planilha fecha a
// ocupação e a vaga vira inativa (fica no histórico, não é apagada).
// Com ?simular=1 roda a sincronização de verdade dentro de uma transação e desfaz no final (devolve
// exatamente o que aconteceria, sem gravar).
class RollbackSimulacao extends Error {}

export async function POST(req: Request) {
  let a: { userId: string | null; nome: string };
  if (tokenDeCargaValido(req)) {
    a = { userId: null, nome: "Carga inicial" };
  } else {
    const acesso = await exigir("global");
    if ("erro" in acesso) return acesso.erro;
    a = acesso;
  }

  const url = new URL(req.url);
  const simular = url.searchParams.get("simular") === "1";

  const form = await req.formData().catch(() => null);
  const arquivos = (form?.getAll("arquivo") ?? []).filter((x): x is File => typeof x !== "string" && typeof (x as File).arrayBuffer === "function");
  if (arquivos.length === 0) {
    return NextResponse.json({ error: "Envie a planilha (.xlsx) no campo 'arquivo'" }, { status: 422 });
  }
  if (arquivos.length > 10) return NextResponse.json({ error: "Envie no máximo 10 planilhas de uma vez" }, { status: 422 });
  if (arquivos.some((f) => f.size > MAX_BYTES)) return NextResponse.json({ error: "Arquivo grande demais (máximo 8 MB cada)" }, { status: 422 });
  const nomeDosArquivos = arquivos.map((f) => f.name).join(" + ");
  const refInformada = String(form?.get("dataReferencia") ?? "");
  const clienteInformado = String(form?.get("cliente") ?? "").trim() || undefined;
  const dataRef = dataValida(refInformada) ? refInformada : instanteBrasilia().iso;

  let lido;
  try {
    lido = lerPlanilhasEfetivos(
      await Promise.all(arquivos.map(async (f) => Buffer.from(await f.arrayBuffer()))),
      { anoReferencia: Number(dataRef.slice(0, 4)), cliente: clienteInformado }
    );
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? "Não consegui ler a planilha" }, { status: 422 });
  }

  let capturado: ResumoSincronizacao | null = null;
  try {
    await prisma.$transaction(
      async (tx) => {
        capturado = await sincronizarDaPlanilha(tx, lido, dataDe(dataRef));
        if (simular) throw new RollbackSimulacao();
      },
      { timeout: 90000, maxWait: 15000 }
    );
  } catch (e) {
    if (!(e instanceof RollbackSimulacao)) throw e;
  }
  if (capturado === null) return NextResponse.json({ error: "Falha ao processar a planilha" }, { status: 500 });
  const resumo: ResumoSincronizacao = capturado;

  if (!simular) {
    await prisma.importacao.create({
      data: { arquivo: nomeDosArquivos, dataReferencia: dataDe(dataRef), criadoPorNome: a.nome, resumo: resumo as unknown as Prisma.InputJsonValue },
    });
    await registrar(
      a.userId,
      "IMPORTACAO",
      "IMPORTACAO",
      undefined,
      `Planilha "${nomeDosArquivos}" sincronizada por ${a.nome}: ${resumo.vagaNova} vaga(s) nova(s), ${resumo.vagaEncerrada} encerrada(s), ${resumo.pessoaEntrou} entrada(s), ${resumo.pessoaSaiu} saída(s), ${resumo.pessoaCriada} pessoa(s) nova(s).`
    );
  }

  return NextResponse.json({ simulacao: simular, formato: lido.formato, dataReferencia: dataRef, ...resumo });
}
