import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigir } from "@/lib/efetivos/servidor";

const DIA_MS = 86400000;

/** Gerador determinístico simples (mesma pessoa/vaga sempre dá a mesma variação, se rodar de novo). */
function criarRand(semente: string) {
  let s = 0;
  for (const ch of semente) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s * 1103515245 + 12345) >>> 0;
    return s / 4294967296;
  };
}

// Ferramenta de uso unico: varia o tempo de cada ocupação (nem todo mundo trabalhou o ano inteiro) e
// insere um afastamento (férias) no meio de parte delas - pra demonstração/apresentação ficar realista,
// em vez de todo mundo com exatamente 365 dias corridos. Só mexe em ocupações abertas (fim nulo).
export async function POST(req: Request) {
  const a = await exigir("global");
  if ("erro" in a) return a.erro;

  const hoje = new Date();
  hoje.setUTCHours(0, 0, 0, 0);

  const ocupacoes = await prisma.vagaOcupacao.findMany({ where: { fim: null } });

  let ajustadas = 0;
  let comAfastamento = 0;

  for (const o of ocupacoes) {
    const rand = criarRand(o.id);
    const tenureDias = 20 + Math.floor(rand() * 345); // entre ~3 semanas e ~1 ano
    const inicioPrincipal = new Date(hoje.getTime() - tenureDias * DIA_MS);

    // ~30% de chance de ter tido um afastamento (férias) no meio do período
    if (rand() < 0.3 && tenureDias > 50) {
      const diasAteAfastar = 15 + Math.floor(rand() * (tenureDias - 35));
      const duracaoAfastamento = 7 + Math.floor(rand() * 14);
      const fimAntes = new Date(inicioPrincipal.getTime() + diasAteAfastar * DIA_MS);
      const volta = new Date(fimAntes.getTime() + duracaoAfastamento * DIA_MS);
      if (volta.getTime() < hoje.getTime()) {
        await prisma.vagaOcupacao.update({ where: { id: o.id }, data: { inicio: volta, fim: null } });
        await prisma.vagaOcupacao.create({ data: { vagaId: o.vagaId, pessoaId: o.pessoaId, inicio: inicioPrincipal, fim: fimAntes, origem: "demo" } });
        comAfastamento++;
        ajustadas++;
        continue;
      }
    }

    await prisma.vagaOcupacao.update({ where: { id: o.id }, data: { inicio: inicioPrincipal } });
    ajustadas++;
  }

  return NextResponse.json({ ocupacoesAjustadas: ajustadas, comAfastamentoNoMeio: comAfastamento });
}
