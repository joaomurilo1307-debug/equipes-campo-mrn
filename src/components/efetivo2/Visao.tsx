"use client";

import { useMemo, useState } from "react";
import { CabecalhoPagina, Secao, Vazio } from "@/components/efetivos/ui";
import { diasEntre, pessoasPorContrato, resumoPorContrato, resumoPorPessoa, useDados2 } from "./dados2";
import { LinhaVaga } from "./LinhaVaga";

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const fmtDia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Barra horizontal proporcional ao máximo da coluna, com o número ao lado (nunca só a cor). */
function BarraMagnitude({ valor, maximo }: { valor: number; maximo: number }) {
  const pct = maximo > 0 ? Math.max(valor > 0 ? 6 : 0, Math.round((valor / maximo) * 100)) : 0;
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <span className="num w-6 text-right font-medium text-ink">{valor}</span>
    </div>
  );
}

export default function Visao() {
  const [de, setDe] = useState(diasAtras(29));
  const [ate, setAte] = useState(hoje());
  const [contratoSel, setContratoSel] = useState<string | null>(null);
  const [pessoaSel, setPessoaSel] = useState<string | null>(null);
  const { dados, carregando, erro, recarregar } = useDados2(de, ate);

  function selecionarContrato(c: string) {
    setContratoSel(c);
    setPessoaSel(null);
  }
  function selecionarPessoa(id: string) {
    setPessoaSel(id);
    setContratoSel(null);
  }

  const macro = useMemo(() => (dados ? resumoPorContrato(dados) : []), [dados]);
  const comparativoPessoas = useMemo(() => (dados ? resumoPorPessoa(dados) : []), [dados]);
  const linhasDoContrato = useMemo(() => (dados && contratoSel ? pessoasPorContrato(dados).filter((l) => l.contrato === contratoSel) : []), [dados, contratoSel]);
  const colunas = useMemo(() => (dados ? diasEntre(dados.periodo.de, dados.periodo.ate) : []), [dados]);
  const nomeDaPessoaSel = useMemo(() => dados?.pessoas.find((p) => p.id === pessoaSel)?.nome ?? "", [dados, pessoaSel]);
  const contratoPorDiaDaPessoa = useMemo(() => {
    const m = new Map<string, string[]>();
    if (!dados || !pessoaSel) return m;
    for (const l of pessoasPorContrato(dados)) {
      if (l.pessoaId !== pessoaSel) continue;
      for (const d of l.dias) {
        const lista = m.get(d) ?? [];
        if (!lista.includes(l.contrato)) lista.push(l.contrato);
        m.set(d, lista);
      }
    }
    return m;
  }, [dados, pessoaSel]);
  const maxPessoaDias = useMemo(() => macro.reduce((m, c) => Math.max(m, c.pessoaDias), 1), [macro]);
  const maxDiasPessoa = useMemo(() => comparativoPessoas.reduce((m, p) => Math.max(m, p.diasTotal), 1), [comparativoPessoas]);
  const resumoDaPessoaSel = useMemo(() => {
    if (contratoPorDiaDaPessoa.size === 0) return null;
    const diasPorContrato = new Map<string, number>();
    for (const contratos of contratoPorDiaDaPessoa.values()) {
      for (const c of contratos) diasPorContrato.set(c, (diasPorContrato.get(c) ?? 0) + 1);
    }
    return { diasTotal: contratoPorDiaDaPessoa.size, contratos: [...diasPorContrato.entries()].map(([contrato, dias]) => ({ contrato, dias })) };
  }, [contratoPorDiaDaPessoa]);
  const vagasDoContrato = useMemo(() => (dados && contratoSel ? dados.vagas.filter((v) => v.contrato === contratoSel && v.ativa) : []), [dados, contratoSel]);
  const ocupanteAtual = useMemo(() => {
    if (!dados) return new Map<string, string>();
    const m = new Map<string, string>();
    const pessoaPorId = new Map(dados.pessoas.map((p) => [p.id, p.nome]));
    for (const o of dados.ocupacoes) if (o.fim === null) m.set(o.vagaId, pessoaPorId.get(o.pessoaId) ?? "");
    return m;
  }, [dados]);

  const totais = useMemo(
    () => ({
      pessoas: new Set(dados?.ocupacoes.filter((o) => o.fim === null).map((o) => o.pessoaId)).size,
      vagasAbertas: macro.reduce((s, c) => s + c.vagasAbertas, 0),
      contratos: macro.length,
      pessoaDias: macro.reduce((s, c) => s + c.pessoaDias, 0),
    }),
    [dados, macro]
  );

  return (
    <div>
      <CabecalhoPagina
        titulo="Visão geral"
        subtitulo="Quem trabalhou em qual contrato, em quais dias — do macro (contratos) para o micro (pessoas e dias)."
        acoes={
          <div className="flex items-center gap-2 text-sm">
            <label className="flex items-center gap-1.5">
              <span className="label">De</span>
              <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="field !mt-0 !py-1.5" max={ate} />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="label">até</span>
              <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="field !mt-0 !py-1.5" min={de} max={hoje()} />
            </label>
          </div>
        }
      />

      {erro && <div className="mb-4 rounded-xl border border-bad/25 bg-bad-soft px-4 py-3 text-sm text-bad">{erro}</div>}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { rotulo: "Pessoas ativas agora", valor: totais.pessoas },
          { rotulo: "Contratos no período", valor: totais.contratos },
          { rotulo: "Vagas abertas", valor: totais.vagasAbertas },
          { rotulo: "Pessoa-dias no período", valor: totais.pessoaDias },
        ].map((c) => (
          <div key={c.rotulo} className="card px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{c.rotulo}</div>
            <div className="num mt-1 font-display text-2xl font-semibold text-ink">{carregando ? "…" : c.valor}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <Secao titulo="Contratos" sub="Clique num contrato para ver as pessoas e os dias (micro).">
          {macro.length === 0 ? (
            <Vazio titulo="Nada no período" texto="Importe a planilha ou amplie o período acima." />
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Contrato</th>
                  <th className="text-right">Pessoas</th>
                  <th className="text-right">Pessoa-dias</th>
                  <th className="text-right">Vagas abertas</th>
                  <th className="text-right">Vagas</th>
                </tr>
              </thead>
              <tbody>
                {macro.map((c) => (
                  <tr key={c.contrato} className={`cursor-pointer ${contratoSel === c.contrato ? "bg-brand-soft/60" : ""}`} onClick={() => selecionarContrato(c.contrato)}>
                    <td className="font-medium">{c.contrato}</td>
                    <td className="num text-right">{c.pessoas}</td>
                    <td>
                      <BarraMagnitude valor={c.pessoaDias} maximo={maxPessoaDias} />
                    </td>
                    <td className="num text-right">{c.vagasAbertas > 0 ? <span className="chip-warn">{c.vagasAbertas}</span> : 0}</td>
                    <td className="num text-right text-gray-500">{c.vagasTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Secao>

        <Secao titulo="Comparativo de pessoas" sub="Quem mais trabalhou, em quantos dias. Clique numa pessoa para ver os dias dela, contrato por contrato.">
          {comparativoPessoas.length === 0 ? (
            <Vazio titulo="Nada no período" />
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th>Contrato(s)</th>
                  <th className="text-right">Dias</th>
                </tr>
              </thead>
              <tbody>
                {comparativoPessoas.slice(0, 20).map((p) => (
                  <tr key={p.pessoaId} className={`cursor-pointer ${pessoaSel === p.pessoaId ? "bg-brand-soft/60" : ""}`} onClick={() => selecionarPessoa(p.pessoaId)}>
                    <td className="whitespace-nowrap font-medium">{p.nome}</td>
                    <td className="text-gray-500">{p.contratos.map((c) => c.contrato).join(", ")}</td>
                    <td>
                      <BarraMagnitude valor={p.diasTotal} maximo={maxDiasPessoa} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Secao>
      </div>

      {contratoSel && (
        <div className="mt-5 space-y-5">
          <Secao titulo={`Pessoas e dias — ${contratoSel}`} sub="Cada linha é uma pessoa; cada coluna, um dia do período." direita={<button className="btn-ghost btn-sm" onClick={() => setContratoSel(null)}>Fechar</button>} semPadding>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="sticky left-0 bg-gray-50">Pessoa</th>
                    {colunas.map((d) => (
                      <th key={d} className="text-center !px-1.5">
                        {fmtDia(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhasDoContrato.length === 0 && (
                    <tr>
                      <td colSpan={colunas.length + 1} className="text-center text-gray-400">
                        Sem ninguém registrado neste contrato no período.
                      </td>
                    </tr>
                  )}
                  {linhasDoContrato.map((l) => (
                    <tr key={l.pessoaId}>
                      <td className="sticky left-0 whitespace-nowrap bg-white font-medium">{l.nome}</td>
                      {colunas.map((d) => (
                        <td key={d} className="!px-1.5 text-center">
                          <span className={`inline-block h-3 w-3 rounded-sm ${l.dias.has(d) ? "bg-brand" : "bg-gray-100"}`} title={l.dias.has(d) ? `Trabalhou em ${d}` : undefined} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Secao>

          <Secao titulo={`Vagas de ${contratoSel}`} sub="Trocar, adicionar ou retirar uma pessoa sem esperar a próxima importação." semPadding>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Equipe</th>
                  <th>Cargo</th>
                  <th>Empresa</th>
                  <th>Pessoa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {vagasDoContrato.map((v) => (
                  <LinhaVaga key={v.id} vaga={v} pessoaAtual={ocupanteAtual.get(v.id) ?? null} onSalvo={recarregar} />
                ))}
              </tbody>
            </table>
          </Secao>
        </div>
      )}

      {pessoaSel && (
        <div className="mt-5">
          <Secao
            titulo={`Dias trabalhados — ${nomeDaPessoaSel}`}
            sub="Em qual contrato ela esteve em cada dia do período (pessoa pode passar por mais de um contrato)."
            direita={
              <button className="btn-ghost btn-sm" onClick={() => setPessoaSel(null)}>
                Fechar
              </button>
            }
          >
            {resumoDaPessoaSel && (
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="card px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Dias trabalhados</div>
                  <div className="num mt-1 font-display text-2xl font-semibold text-ink">{resumoDaPessoaSel.diasTotal}</div>
                </div>
                <div className="card px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Contratos no período</div>
                  <div className="num mt-1 font-display text-2xl font-semibold text-ink">{resumoDaPessoaSel.contratos.length}</div>
                </div>
                <div className="card px-4 py-3 sm:col-span-1 col-span-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Dias por contrato</div>
                  <div className="mt-1 text-sm text-gray-700">{resumoDaPessoaSel.contratos.map((c) => `${c.contrato}: ${c.dias}`).join(" · ")}</div>
                </div>
              </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="tbl">
                <thead>
                  <tr>
                    {colunas.map((d) => (
                      <th key={d} className="text-center !px-1.5">
                        {fmtDia(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {colunas.map((d) => {
                      const contratos = contratoPorDiaDaPessoa.get(d) ?? [];
                      return (
                        <td key={d} className="!px-1.5 text-center" title={contratos.length ? contratos.join(" + ") : undefined}>
                          {contratos.length > 0 && <span className="chip-info !text-[10px]">{contratos.length > 1 ? `${contratos.length} ctr.` : contratos[0]}</span>}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </Secao>
        </div>
      )}
    </div>
  );
}
