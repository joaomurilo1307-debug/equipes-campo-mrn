import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigir } from "@/lib/efetivos/servidor";

// Cadastro de pessoa "solta" (sem vaga ainda) — pra pré-cadastrar alguém antes dela ter uma posição,
// ex.: uma contratação recém-fechada que ainda não tem vaga definida.
export async function POST(req: Request) {
  const a = await exigir("editar");
  if ("erro" in a) return a.erro;
  const body = await req.json().catch(() => null as any);
  if (!body || typeof body.nome !== "string" || !body.nome.trim()) {
    return NextResponse.json({ error: "Informe o nome." }, { status: 422 });
  }
  const nome = body.nome.trim();
  const existente = await prisma.pessoa.findFirst({ where: { nome: { equals: nome, mode: "insensitive" } } });
  if (existente) return NextResponse.json({ error: `Já existe uma pessoa cadastrada como "${existente.nome}".` }, { status: 409 });
  const criada = await prisma.pessoa.create({ data: { nome, empresa: typeof body.empresa === "string" ? body.empresa.trim() || null : null } });
  return NextResponse.json({ id: criada.id });
}
