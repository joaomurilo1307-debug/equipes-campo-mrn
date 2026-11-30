"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CabecalhoPagina, Secao, Segmentado, Vazio } from "@/components/efetivos/ui";
import { diasEntre, ocupacaoAtual, pessoasPorContrato, resumoPorContrato, resumoPorMes, resumoPorPessoa, resumoPorSemana, useDados2, type PontoPeriodo } from "./dados2";
import { LinhaVaga } from "./LinhaVaga";

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const fmtDia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Barra horizontal proporcional ao máximo, com o número ao lado (nunca só a cor). */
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

/** Gráfico de barras simples (rótulo + barra + número), pra comparar semana a semana ou mês a mês. */
function GraficoBarras({ pontos, corClara }: { pontos: PontoPeriodo[]; corClara?: boolean }) {
  const maximo = pontos.reduce((m, p) => Math.max(m, p.pessoaDias), 1);
  if (pontos.length === 0) return <Vazio titulo="Nada no período" texto="Importe a planilha ou amplie o período." />;
  return (
    <div className="space-y-1.5">
      {pontos.map((p) => (
        <div key={p.rotulo} className="flex items-center gap-2 text-sm" title={p.rotulo}>
          <span className="w-32 shrink-0 truncate text-[12px] text-gray-500 sm:w-40">{p.rotulo}</span>
          <div className="h-4 flex-1 overflow-hidden rounded bg-gray-100">
            <div className={`h-full rounded ${corClara ? "bg-accent" : "bg-brand"}`} style={{ width: `${Math.max(p.pessoaDias > 0 ? 3 : 0, Math.round((p.pessoaDias / maximo) * 100))}%` }} />
          </div>
          <span className="num w-10 shrink-0 text-right font-medium text-ink">{p.pessoaDias}</span>
        </div>
      ))}
    </div>
  );
}

/** Gráfico de linha (tendência ao longo do tempo) com os pontos marcados e o valor em cima de cada um. */
function GraficoLinha({ pontos, cor }: { pontos: PontoPeriodo[]; cor: string }) {
  if (pontos.length === 0) return <Vazio titulo="Nada no período" texto="Importe a planilha ou amplie o período." />;
  const largura = 640;
  const altura = 200;
  const margemX = 10;
  const margemTopo = 28;
  const margemBase = 24;
  const maximo = Math.max(...pontos.map((p) => p.pessoaDias), 1);
  const passo = pontos.length > 1 ? (largura - margemX * 2) / (pontos.length - 1) : 0;
  const xDe = (i: number) => margemX + i * passo;
  const yDe = (v: number) => altura - margemBase - (v / maximo) * (altura - margemTopo - margemBase);
  const linha = pontos.map((p, i) => `${xDe(i)},${yDe(p.pessoaDias)}`).join(" ");
  const areaFechada = `${margemX},${altura - margemBase} ${linha} ${xDe(pontos.length - 1)},${altura - margemBase}`;
  const passoRotulo = Math.max(1, Math.ceil(pontos.length / 8));
  return (
    <div>
      <svg viewBox={`0 0 ${largura} ${altura}`} className="w-full" style={{ height: 180 }} preserveAspectRatio="none">
        <polygon points={areaFechada} fill={cor} opacity={0.08} />
        <polyline points={linha} fill="none" stroke={cor} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {pontos.map((p, i) => (
          <g key={p.rotulo}>
            <circle cx={xDe(i)} cy={yDe(p.pessoaDias)} r={3.5} fill={cor} />
            {(i % passoRotulo === 0 || i === pontos.length - 1) && (
              <text x={xDe(i)} y={yDe(p.pessoaDias) - 10} fontSize="11" textAnchor="middle" fill="#231F20" fontWeight={600}>
                {p.pessoaDias}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-gray-400">
        {pontos.map((p, i) => (i % passoRotulo === 0 || i === pontos.length - 1 ? <span key={p.rotulo}>{p.rotulo}</span> : null))}
      </div>
    </div>
  );
}

type Aba = "contratos" | "pessoas" | "dashboard";

export default function Visao() {
  const [de, setDe] = useState(diasAtras(364));
  const [ate, setAte] = useState(hoje());
  const [aba, setAba] = useState<Aba>("contratos");
  const [contratoSel, setContratoSel] = useState<string | null>(null);
  const [pessoaSel, setPessoaSel] = useState<string | null>(null);
  const { dados, carregando, erro, recarregar } = useDados2(de, ate);

  const macro = useMemo(() => (dados ? resumoPorContrato(dados) : []), [dados]);
  const comparativoPessoas = useMemo(() => (dados ? resumoPorPessoa(dados) : []), [dados]);
  const porSemana = useMemo(() => (dados ? resumoPorSemana(dados).slice(-12) : []), [dados]);
  const porMes = useMemo(() => (dados ? resumoPorMes(dados) : []), [dados]);
  const linhasDoContrato = useMemo(() => (dados && contratoSel ? pessoasPorContrato(dados).filter((l) => l.contrato === contratoSel) : []), [dados, contratoSel]);
  const colunas = useMemo(() => (dados ? diasEntre(dados.periodo.de, dados.periodo.ate) : []), [dados]);
  const nomeDaPessoaSel = useMemo(() => dados?.pessoas.find((p) => p.id === pessoaSel)?.nome ?? "", [dados, pessoaSel]);
  // ficha de cadastro (vem da aba Pessoas da planilha-base de dados): só mostra o que está preenchido
  const fichaDaPessoaSel = useMemo(() => {
    const p = dados?.pessoas.find((x) => x.id === pessoaSel);
    if (!p) return [] as [string, string][];
    const campos: [string, string | null | undefined][] = [
      ["Nome completo", p.nomeCompleto],
      ["Cargo", p.cargo],
      ["Nível", p.nivel],
      ["Empresa", p.empresa],
      ["Equipe principal", p.equipePrincipal],
      ["Contrato principal", p.contratoPrincipal],
      ["Carro", p.carro ?? (p.usaCarro ? "Usa carro" : null)],
      ["Dirige 4x4", p.dirige4x4 === true ? "Sim" : p.dirige4x4 === false ? "Não" : null],
      ["Local base", p.localBase],
      ["Telefone", p.telefone],
      ["Situação", p.situacao],
    ];
    return campos.filter((c): c is [string, string] => !!c[1]);
  }, [dados, pessoaSel]);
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
  const resumoDaPessoaSel = useMemo(() => {
    if (contratoPorDiaDaPessoa.size === 0) return null;
    const diasPorContrato = new Map<string, number>();
    for (const contratos of contratoPorDiaDaPessoa.values()) {
      for (const c of contratos) diasPorContrato.set(c, (diasPorContrato.get(c) ?? 0) + 1);
    }
    return { diasTotal: contratoPorDiaDaPessoa.size, contratos: [...diasPorContrato.entries()].map(([contrato, dias]) => ({ contrato, dias })) };
  }, [contratoPorDiaDaPessoa]);
  const maxPessoaDias = useMemo(() => macro.reduce((m, c) => Math.max(m, c.pessoaDias), 1), [macro]);
  const maxDiasPessoa = useMemo(() => comparativoPessoas.reduce((m, p) => Math.max(m, p.diasTotal), 1), [comparativoPessoas]);
  const vagasDoContrato = useMemo(() => (dados && contratoSel ? dados.vagas.filter((v) => v.contrato === contratoSel && v.ativa) : []), [dados, contratoSel]);
  const ocupanteAtual = useMemo(() => {
    if (!dados) return new Map<string, string>();
    const m = new Map<string, string>();
    const pessoaPorId = new Map(dados.pessoas.map((p) => [p.id, p.nome]));
    for (const o of dados.ocupacoes) if (ocupacaoAtual(o)) m.set(o.vagaId, pessoaPorId.get(o.pessoaId) ?? "");
    return m;
  }, [dados]);

  const totais = useMemo(
    () => ({
      pessoas: new Set(dados?.ocupacoes.filter(ocupacaoAtual).map((o) => o.pessoaId)).size,
      vagasAbertas: macro.reduce((s, c) => s + c.vagasAbertas, 0),
      contratos: macro.length,
      pessoaDias: macro.reduce((s, c) => s + c.pessoaDias, 0),
    }),
    [dados, macro]
  );

  const detalheContratoRef = useRef<HTMLDivElement>(null);
  const detalhePessoaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (contratoSel) detalheContratoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [contratoSel]);
  useEffect(() => {
    if (pessoaSel) detalhePessoaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pessoaSel]);

  function selecionarContrato(c: string) {
    setContratoSel(c);
  }
  function selecionarPessoa(id: string) {
    setPessoaSel(id);
  }

  return (
    <div>
      <CabecalhoPagina
        titulo="Visão geral"
        subtitulo="Quem trabalhou em qual contrato, em quais dias — do macro (contratos) para o micro (pessoas e dias)."
        acoes={
          <div className="flex flex-wrap items-center gap-3">
            <Segmentado valor={aba} opcoes={[{ id: "contratos", rotulo: "Contratos" }, { id: "pessoas", rotulo: "Pessoas" }, { id: "dashboard", rotulo: "Dashboard" }]} onChange={setAba} />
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
          </div>
        }
      />

      {erro && <div className="mb-4 rounded-xl border border-bad/25 bg-bad-soft px-4 py-3 text-sm text-bad">{erro}</div>}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { rotulo: "Pessoas ativas agora", valor: totais.pessoas, cor: "border-l-brand" },
          { rotulo: "Contratos no período", valor: totais.contratos, cor: "border-l-info" },
          { rotulo: "Vagas abertas", valor: totais.vagasAbertas, cor: "border-l-warn" },
          { rotulo: "Pessoa-dias no período", valor: totais.pessoaDias, cor: "border-l-accent" },
        ].map((c) => (
          <div key={c.rotulo} className={`card border-l-4 px-4 py-3 transition-shadow hover:shadow-md ${c.cor}`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{c.rotulo}</div>
            <div className="num mt-1 font-display text-2xl font-semibold text-ink">{carregando ? "…" : c.valor}</div>
          </div>
        ))}
      </div>

      {aba === "contratos" && (
        <div className="space-y-5">
          <Secao titulo="Contratos" sub="Clique num contrato para ver as pessoas e os dias dele, aqui embaixo.">
            {macro.length === 0 ? (
              <Vazio titulo="Nada no período" texto="Importe a planilha ou amplie o período acima." />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Contrato</th>
                    <th className="text-right">Pessoas</th>
                    <th>Pessoa-dias</th>
                    <th className="text-right">Vagas abertas</th>
                    <th className="text-right">Vagas</th>
                  </tr>
                </thead>
                <tbody>
                  {macro.map((c) => (
                    <tr key={c.contrato} className={`cursor-pointer transition-colors hover:bg-brand-soft/30 ${contratoSel === c.contrato ? "bg-brand-soft/60" : ""}`} onClick={() => selecionarContrato(c.contrato)}>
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

          {contratoSel && (
            <div ref={detalheContratoRef} className="scroll-mt-4 space-y-5">
              <Secao
                titulo={`Pessoas e dias — ${contratoSel}`}
                sub="Cada linha é uma pessoa; cada coluna, um dia do período."
                direita={
                  <button className="btn-ghost btn-sm" onClick={() => setContratoSel(null)}>
                    Fechar
                  </button>
                }
              >
                <div className="overflow-x-auto rounded-xl border border-line">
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
        </div>
      )}

      {aba === "pessoas" && (
        <div className="space-y-5">
          <Secao titulo="Comparativo de pessoas" sub="Quem mais trabalhou, em quantos dias. Clique numa pessoa pra ver a trilha dela, aqui embaixo.">
            {comparativoPessoas.length === 0 ? (
              <Vazio titulo="Nada no período" />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Pessoa</th>
                    <th>Contrato(s)</th>
                    <th>Dias</th>
                  </tr>
                </thead>
                <tbody>
                  {comparativoPessoas.map((p) => (
                    <tr key={p.pessoaId} className={`cursor-pointer transition-colors hover:bg-brand-soft/30 ${pessoaSel === p.pessoaId ? "bg-brand-soft/60" : ""}`} onClick={() => selecionarPessoa(p.pessoaId)}>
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

          {pessoaSel && (
            <div ref={detalhePessoaRef} className="scroll-mt-4">
            <Secao
              titulo={`Dias trabalhados — ${nomeDaPessoaSel}`}
              sub="Em qual contrato ela esteve em cada dia do período (pessoa pode passar por mais de um contrato)."
              direita={
                <button className="btn-ghost btn-sm" onClick={() => setPessoaSel(null)}>
                  Fechar
                </button>
              }
            >
              {fichaDaPessoaSel.length > 0 && (
                <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl border border-line bg-gray-50/60 px-4 py-3 text-sm sm:grid-cols-4">
                  {fichaDaPessoaSel.map(([rotulo, valor]) => (
                    <div key={rotulo}>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{rotulo}</div>
                      <div className="text-ink">{valor}</div>
                    </div>
                  ))}
                </div>
              )}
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
      )}

      {aba === "dashboard" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Secao titulo="Pessoa-dias por semana" sub="Últimas semanas do período, pra ver a tendência.">
            <GraficoLinha pontos={porSemana} cor="#008C6E" />
          </Secao>
          <Secao titulo="Pessoa-dias por mês" sub="Comparativo mês a mês dentro do período.">
            <GraficoLinha pontos={porMes} cor="#E73A3C" />
          </Secao>
          <Secao titulo={`Contratos (${macro.length})`} sub="Todos, do que mais teve gente trabalhando pro que menos teve.">
            <div className="max-h-96 overflow-y-auto pr-1">
              <GraficoBarras pontos={macro.map((c) => ({ rotulo: c.contrato, pessoaDias: c.pessoaDias }))} />
            </div>
          </Secao>
          <Secao titulo={`Pessoas (${comparativoPessoas.length})`} sub="Todas, de quem mais trabalhou pra quem menos trabalhou.">
            <div className="max-h-96 overflow-y-auto pr-1">
              <GraficoBarras pontos={comparativoPessoas.map((p) => ({ rotulo: p.nome, pessoaDias: p.diasTotal }))} corClara />
            </div>
          </Secao>
        </div>
      )}
    </div>
  );
}
