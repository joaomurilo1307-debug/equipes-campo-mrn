import { test } from "node:test";
import assert from "node:assert/strict";
import { diaParaNumero, fimDoMes, gerarBuckets, gerarInsights, numeroParaDia, pessoasEmVariosContratos, segundaDaSemana, seriePorContrato, variacaoPorContrato, type LinhaDias } from "../src/lib/efetivos/insights";

function dias(de: string, ate: string): Set<string> {
  const s = new Set<string>();
  for (let n = diaParaNumero(de); n <= diaParaNumero(ate); n++) s.add(numeroParaDia(n));
  return s;
}

test("Semanas começam na segunda e meses terminam no último dia (inclusive fevereiro de ano bissexto)", () => {
  assert.equal(segundaDaSemana("2026-11-30"), "2026-11-30"); // segunda
  assert.equal(segundaDaSemana("2026-11-29"), "2026-11-23"); // domingo volta para a segunda anterior
  assert.equal(segundaDaSemana("2026-12-02"), "2026-11-30");
  assert.equal(fimDoMes("2026-02"), "2026-02-28");
  assert.equal(fimDoMes("2028-02"), "2028-02-29");
  assert.equal(fimDoMes("2026-12"), "2026-12-31");
});

test("Os períodos do gráfico recortam as pontas e marcam como parciais", () => {
  const semanas = gerarBuckets({ de: "2026-11-04", ate: "2026-11-30" }, "semana");
  assert.deepEqual(semanas.map((b) => b.chave), ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);
  assert.deepEqual(semanas.map((b) => b.parcial), [true, false, false, false, true]);
  assert.deepEqual(semanas.map((b) => b.dias), [5, 7, 7, 7, 1]);
  assert.equal(semanas[1].rotulo, "09/11");
  const meses = gerarBuckets({ de: "2026-10-15", ate: "2026-12-10" }, "mes");
  assert.deepEqual(meses.map((b) => b.chave), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(meses.map((b) => b.dias), [17, 30, 10]);
  assert.deepEqual(meses.map((b) => b.parcial), [true, false, true]);
  assert.equal(meses[1].rotulo, "nov/26");
  assert.deepEqual(gerarBuckets({ de: "2026-12-01", ate: "2026-11-01" }, "mes"), []);
});

test("Pessoa-dias e média de pessoas por dia, por contrato e por semana", () => {
  const linhas: LinhaDias[] = [
    { pessoaId: "p1", nome: "Ana", contrato: "A", dias: dias("2026-11-02", "2026-11-06") },
    { pessoaId: "p2", nome: "Bia", contrato: "B", dias: dias("2026-11-09", "2026-11-10") },
  ];
  const b = gerarBuckets({ de: "2026-11-02", ate: "2026-11-15" }, "semana");
  const s = seriePorContrato(linhas, b);
  const a = s.find((x) => x.contrato === "A");
  const bb = s.find((x) => x.contrato === "B");
  assert.deepEqual(a?.pessoaDias, [5, 0]);
  assert.deepEqual(bb?.pessoaDias, [0, 2]);
  assert.deepEqual(a?.mediaDia, [0.7, 0]);
  assert.deepEqual(bb?.mediaDia, [0, 0.3]);
  assert.equal(s[0].contrato, "A"); // o de mais pessoa-dias vem primeiro
});

// cenário: contrato A tinha 10 pessoas e passou a ter 5 nos últimos 28 dias; 5 delas somem desde 01/11
function cenarioQueda(): { linhas: LinhaDias[]; janela: { de: string; ate: string } } {
  const janela = { de: "2026-10-01", ate: "2026-11-29" };
  const linhas: LinhaDias[] = [];
  for (let i = 1; i <= 10; i++) linhas.push({ pessoaId: `p${i}`, nome: `Pessoa ${i}`, contrato: "A", dias: i <= 5 ? dias(janela.de, janela.ate) : dias(janela.de, "2026-11-01") });
  return { linhas, janela };
}

test("Variação por contrato compara os últimos 28 dias com os 28 anteriores", () => {
  const { linhas, janela } = cenarioQueda();
  const v = variacaoPorContrato(linhas, janela, 28);
  assert.equal(v.length, 1);
  assert.equal(v[0].contrato, "A");
  assert.equal(v[0].base, 10);
  assert.equal(v[0].atual, 5);
  assert.equal(v[0].variacao, -50);
  assert.deepEqual(variacaoPorContrato(linhas, { de: "2026-11-01", ate: "2026-11-29" }, 28), []); // janela curta demais
});

test("Insights: queda no contrato, alerta de quem sumiu e vagas abertas", () => {
  const { linhas, janela } = cenarioQueda();
  const insights = gerarInsights({ linhas, macro: [{ contrato: "A", pessoas: 10, pessoaDias: 0, vagasAbertas: 2, vagasTotal: 10 }], janela });
  const ids = insights.map((i) => i.id);
  assert.ok(ids.includes("panorama") && ids.includes("tendencia") && ids.includes("cai-A") && ids.includes("sem-dias-recentes") && ids.includes("vagas"));
  assert.equal(insights.find((i) => i.id === "panorama")?.tipo, "queda");
  assert.equal(insights.find((i) => i.id === "cai-A")?.contrato, "A");
  const sumidos = insights.find((i) => i.id === "sem-dias-recentes");
  assert.equal(sumidos?.tipo, "alerta");
  assert.match(sumidos?.texto ?? "", /^5 pessoas tiveram dias/);
  assert.match(insights.find((i) => i.id === "vagas")?.texto ?? "", /2 de 10 vagas estão abertas \(20%\)/);
  // alertas vêm antes das quedas, que vêm antes das informações
  const ordem = insights.map((i) => i.tipo);
  assert.ok(ordem.indexOf("alerta") < ordem.indexOf("queda"));
  assert.deepEqual(gerarInsights({ linhas: [], macro: [], janela }), []);
});

test("Quem trabalhou em mais de um contrato aparece com os dias em cada um", () => {
  const linhas: LinhaDias[] = [
    { pessoaId: "x", nome: "Xavier", contrato: "A", dias: dias("2026-11-02", "2026-11-04") },
    { pessoaId: "x", nome: "Xavier", contrato: "B", dias: dias("2026-11-09", "2026-11-13") },
    { pessoaId: "y", nome: "Yara", contrato: "A", dias: dias("2026-11-02", "2026-11-13") },
  ];
  const r = pessoasEmVariosContratos(linhas);
  assert.equal(r.length, 1);
  assert.equal(r[0].nome, "Xavier");
  assert.deepEqual(r[0].contratos, [{ contrato: "B", dias: 5 }, { contrato: "A", dias: 3 }]);
  assert.equal(r[0].diasTotal, 8);
});
