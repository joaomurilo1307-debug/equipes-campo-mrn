import { test } from "node:test";
import assert from "node:assert/strict";
import { chaveDaVaga, contarDias, pessoaVigente, somarDias, validarPayload } from "../src/lib/efetivos/sincronizarControle";

const base = { periodo: { de: "2026-11-01", ate: "2026-11-30" }, pessoas: [{ nome: "Ana", dias: [["2026-11-02", "2026-11-06", "FN1"]] }] };

test("Datas da planilha-base: somar e contar dias corridos, sem depender de fuso", () => {
  assert.equal(somarDias("2026-11-30", 1), "2026-12-01");
  assert.equal(somarDias("2026-03-01", -1), "2026-02-28");
  assert.equal(somarDias("2026-11-30", -13), "2026-11-17");
  assert.equal(contarDias("2026-11-02", "2026-11-06"), 5);
  assert.equal(contarDias("2026-11-30", "2026-11-30"), 1);
  assert.equal(contarDias("2026-10-30", "2026-11-02"), 4);
});

test("Pedido da planilha-base: aceita o certo e recusa período invertido, corrida fora do período e pessoa sem nome", () => {
  assert.ok(validarPayload(base).payload);
  assert.match(validarPayload({ ...base, periodo: { de: "2026-11-30", ate: "2026-11-01" } }).erro ?? "", /Período inválido/);
  assert.match(validarPayload({ ...base, periodo: { de: "01/11/2026", ate: "30/11/2026" } }).erro ?? "", /Período inválido/);
  assert.match(validarPayload({ ...base, pessoas: [{ nome: "Ana", dias: [["2026-12-01", "2026-12-02", "FN1"]] }] }).erro ?? "", /fora do período/);
  assert.match(validarPayload({ ...base, pessoas: [{ nome: "Ana", dias: [["2026-11-06", "2026-11-02", "FN1"]] }] }).erro ?? "", /inválida/);
  assert.match(validarPayload({ ...base, pessoas: [{ nome: "  ", dias: [] }] }).erro ?? "", /sem nome/);
  assert.match(validarPayload({ ...base, pessoas: "x" }).erro ?? "", /lista de pessoas/);
  assert.match(validarPayload(null).erro ?? "", /inválido/);
  assert.match(validarPayload({ ...base, estrutura: { contratos: [], equipes: "x", vagas: [] } }).erro ?? "", /Estrutura inválida/);
});

test("Vigente: quem trabalhou nos últimos 14 dias segue na vaga; férias/afastamento/treinamento também; desligado nunca", () => {
  const ate = "2026-11-30";
  assert.equal(pessoaVigente({}, "2026-11-27", ate), true); // sexta passada
  assert.equal(pessoaVigente({}, "2026-11-17", ate), true); // limite: 14 dias contando o último
  assert.equal(pessoaVigente({}, "2026-11-16", ate), false); // sumiu há mais de 14 dias
  assert.equal(pessoaVigente({ ultimoCodigo: "FE" }, "2026-10-01", ate), true); // de férias há semanas: segue dona da vaga
  assert.equal(pessoaVigente({ ultimoCodigo: "AF" }, "2026-10-01", ate), true);
  assert.equal(pessoaVigente({ ultimoCodigo: "TR" }, "2026-10-01", ate), true);
  assert.equal(pessoaVigente({ ultimoCodigo: "DL" }, "2026-11-27", ate), false); // desligada no fim da linha
  assert.equal(pessoaVigente({ situacao: "Desligado" }, "2026-11-27", ate), false); // cadastro diz desligado
  assert.equal(pessoaVigente({ situacao: "Vigente", ultimoCodigo: "fo" }, "2026-11-27", ate), true); // folga no último dia não tira da vaga
});

test("Chave da vaga ignora acento, caixa e espaços repetidos", () => {
  assert.equal(chaveDaVaga("3686 PNM", "Flanco  Norte - Equipe 01", "Biólogo de Fauna", "Consominas"), chaveDaVaga("3686 pnm", "FLANCO NORTE - EQUIPE 01", "biologo de fauna", "CONSOMINAS"));
  assert.notEqual(chaveDaVaga("3686", "A", "Auxiliar", "Consominas"), chaveDaVaga("3686", "A", "Auxiliar", "Cooperativa"));
});
