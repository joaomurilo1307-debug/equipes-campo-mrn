"use client";

// Dashboard de insights: frases geradas a partir dos dados + gráficos por contrato (linhas, mapa de calor,
// variação e vagas). As contas ficam em src/lib/efetivos/insights.ts (testadas); aqui só se desenha.
import { useEffect, useMemo, useRef, useState } from "react";
import { Secao, Segmentado, Vazio } from "@/components/efetivos/ui";
import { fmtDiaCompleto, fmtDiaMes, fmtNum, gerarBuckets, gerarInsights, pessoasEmVariosContratos, seriePorContrato, variacaoPorContrato, type Bucket, type Insight, type LinhaDias, type ResumoMacro, type SerieContrato } from "@/lib/efetivos/insights";
import type { Dados2 } from "./dados2";

type Metrica = "mediaDia" | "pessoaDias";
type SerieVisual = { contrato: string; valores: number[]; cor: string };

// paleta categórica validada (uma cor por contrato, sempre na mesma ordem alfabética), rampa sequencial azul e tintas
const CORES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const RAMPA = ["#cde2fb", "#b7d3f6", "#9ec5f4", "#86b6ef", "#6da7ec", "#5598e7", "#3987e5", "#2a78d6", "#256abf", "#1c5cab", "#184f95", "#104281", "#0d366b"];
const TINTA = "#0b0b0b";
const MUDO = "#898781";
const GRADE = "#e1e0d9";
const EIXO = "#c3c2b7";
const SOBE = "#2a78d6";
const DESCE = "#e34948";

function maximoLimpo(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const passos = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  return (passos.find((p) => p >= f) ?? 10) * exp;
}

const ordemNatural = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });

// ------------------------------------------------------------------ insights em cartões

const ESTILO_INSIGHT: Record<Insight["tipo"], { cor: string; icone: string; texto: string; rotulo: string }> = {
  alta: { cor: "#0ca30c", icone: "▲", texto: "#ffffff", rotulo: "Em alta" },
  queda: { cor: "#d03b3b", icone: "▼", texto: "#ffffff", rotulo: "Em queda" },
  alerta: { cor: "#fab219", icone: "!", texto: "#0b0b0b", rotulo: "Atenção" },
  info: { cor: "#2a78d6", icone: "i", texto: "#ffffff", rotulo: "Informação" },
};

function CartaoInsight({ insight, onAbrirContrato }: { insight: Insight; onAbrirContrato: (c: string) => void }) {
  const e = ESTILO_INSIGHT[insight.tipo];
  const corpo = (
    <div className="card flex h-full gap-3 border-l-4 px-4 py-3 text-left transition-shadow hover:shadow-md" style={{ borderLeftColor: e.cor }}>
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold" style={{ background: e.cor, color: e.texto }} aria-hidden="true">
        {e.icone}
      </span>
      <div className="min-w-0">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-500">{e.rotulo}</div>
        <div className="font-display text-[14px] font-semibold text-ink">{insight.titulo}</div>
        <p className="mt-0.5 text-[12.5px] leading-snug text-gray-600">{insight.texto}</p>
        {insight.contrato && <div className="mt-1.5 text-[11.5px] font-medium text-brand">Ver {insight.contrato} →</div>}
      </div>
    </div>
  );
  if (!insight.contrato) return corpo;
  const contrato = insight.contrato;
  return (
    <button type="button" className="block h-full w-full" onClick={() => onAbrirContrato(contrato)} aria-label={`Abrir o contrato ${contrato}`}>
      {corpo}
    </button>
  );
}

// ------------------------------------------------------------------ gráfico de linhas por contrato

function GraficoLinhas({
  buckets,
  series,
  ocultos,
  formato,
  descricao,
}: {
  buckets: Bucket[];
  series: SerieVisual[];
  ocultos: Set<string>;
  formato: (v: number) => string;
  descricao: (b: Bucket) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // o gráfico usa a largura real do cartão (texto sempre legível, sem encolher junto com a tela)
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(640);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = () => setLargura(Math.max(300, Math.round(el.clientWidth)));
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [buckets.length > 0]);
  const L = largura;
  const A = 280;
  const estreito = L < 460;
  const ml = 36;
  const mr = estreito ? 66 : 104;
  const mt = 14;
  const mb = 26;
  const n = buckets.length;
  const visiveis = series.filter((s) => !ocultos.has(s.contrato));
  if (n === 0 || series.length === 0) return <Vazio titulo="Nada no período" texto="Ainda não há dias trabalhados para mostrar." />;
  const maior = visiveis.reduce((m, s) => Math.max(m, ...s.valores), 0);
  const topo = maximoLimpo(maior);
  const x = (i: number) => ml + (n <= 1 ? (L - ml - mr) / 2 : (i * (L - ml - mr)) / (n - 1));
  const y = (v: number) => A - mb - (topo > 0 ? (v / topo) * (A - mt - mb) : 0);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * topo);
  const passo = Math.max(1, Math.ceil(n / 8));
  const parcial = buckets[n - 1].parcial;

  // rótulos no fim das linhas, afastados uns dos outros
  const fins = visiveis.map((s) => ({ s, y: y(s.valores[n - 1]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < fins.length; i++) if (fins[i].y < fins[i - 1].y + 13) fins[i].y = fins[i - 1].y + 13;

  const caminho = (valores: number[], ate: number) => valores.slice(0, ate).map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  return (
    <div>
      <div className="relative" ref={caixa}>
        <svg width={L} height={A} viewBox={`0 0 ${L} ${A}`} style={{ display: "block", maxWidth: "100%" }} role="img" aria-label="Gráfico de linhas por contrato ao longo do tempo">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={ml} x2={L - mr} y1={y(t)} y2={y(t)} stroke={t === 0 ? EIXO : GRADE} strokeWidth={1} />
              <text x={ml - 6} y={y(t) + 3} fontSize="10" textAnchor="end" fill={MUDO}>
                {fmtNum(t, topo < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          {buckets.map((b, i) =>
            i % passo === 0 || i === n - 1 ? (
              <text key={b.chave} x={x(i)} y={A - 8} fontSize="10" textAnchor="middle" fill={MUDO}>
                {b.rotulo}
                {b.parcial && i === n - 1 ? "*" : ""}
              </text>
            ) : null
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={mt} y2={A - mb} stroke={EIXO} strokeDasharray="3 3" />}
          {visiveis.map((s) => (
            <g key={s.contrato}>
              <path d={caminho(s.valores, parcial && n > 1 ? n - 1 : n)} fill="none" stroke={s.cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {parcial && n > 1 && (
                <path d={`M${x(n - 2).toFixed(1)},${y(s.valores[n - 2]).toFixed(1)} L${x(n - 1).toFixed(1)},${y(s.valores[n - 1]).toFixed(1)}`} fill="none" stroke={s.cor} strokeWidth={2} strokeDasharray="4 3" strokeLinecap="round" />
              )}
              <circle cx={x(n - 1)} cy={y(s.valores[n - 1])} r={3.5} fill={parcial ? "#fff" : s.cor} stroke={s.cor} strokeWidth={2} />
            </g>
          ))}
          {hover !== null && visiveis.map((s) => <circle key={s.contrato} cx={x(hover)} cy={y(s.valores[hover])} r={4.5} fill={s.cor} stroke="#fff" strokeWidth={2} />)}
          {fins.map(({ s, y: yy }) => (
            <g key={s.contrato}>
              <circle cx={x(n - 1) + 12} cy={yy} r={3.5} fill={s.cor} />
              <text x={x(n - 1) + 20} y={yy + 3.5} fontSize="11" fill="#52514e">
                {s.contrato.length > (estreito ? 6 : 11) ? `${s.contrato.slice(0, estreito ? 5 : 10)}…` : s.contrato}
              </text>
            </g>
          ))}
          <rect
            x={ml}
            y={mt}
            width={L - ml - mr}
            height={A - mt - mb}
            fill="transparent"
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const rel = r.width > 0 ? (e.clientX - r.left) / r.width : 0;
              setHover(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
            }}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[10rem] rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: x(hover), transform: hover > (n - 1) / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
          >
            <div className="mb-1 font-semibold text-ink">{descricao(buckets[hover])}</div>
            {[...visiveis]
              .sort((a, b) => b.valores[hover] - a.valores[hover])
              .map((s) => (
                <div key={s.contrato} className="flex items-center gap-2 py-0.5">
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.cor }} />
                  <span className="truncate text-gray-600">{s.contrato}</span>
                  <span className="num ml-auto pl-3 font-medium text-ink">{formato(s.valores[hover])}</span>
                </div>
              ))}
          </div>
        )}
      </div>
      {parcial && <p className="mt-1 text-[11px] text-gray-400">* período ainda incompleto (tracejado).</p>}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-gray-500">Ver como tabela</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
          <table className="tbl">
            <thead>
              <tr>
                <th>Contrato</th>
                {buckets.map((b) => (
                  <th key={b.chave} className="text-right">
                    {b.rotulo}
                    {b.parcial ? "*" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.contrato}>
                  <td className="whitespace-nowrap font-medium">{s.contrato}</td>
                  {s.valores.map((v, i) => (
                    <td key={i} className="num text-right">
                      {formato(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// ------------------------------------------------------------------ mapa de calor contrato × mês

function MapaDeCalor({ meses, series, onAbrirContrato }: { meses: Bucket[]; series: SerieContrato[]; onAbrirContrato: (c: string) => void }) {
  const maior = series.reduce((m, s) => Math.max(m, ...s.mediaDia), 0);
  if (meses.length === 0 || series.length === 0 || maior <= 0) return <Vazio titulo="Nada no período" texto="Ainda não há dias trabalhados para mostrar." />;
  const temParcial = meses.some((m) => m.parcial);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full border-separate text-xs" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="px-2 py-1 text-left font-medium text-gray-500">Contrato</th>
              {meses.map((m) => (
                <th key={m.chave} className="px-1 py-1 text-center font-medium text-gray-500">
                  {m.rotulo}
                  {m.parcial ? "*" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.contrato}>
                <td className="whitespace-nowrap px-2 py-1">
                  <button type="button" className="font-medium text-ink hover:text-brand hover:underline" onClick={() => onAbrirContrato(s.contrato)}>
                    {s.contrato}
                  </button>
                </td>
                {s.mediaDia.map((v, i) => {
                  const idx = v <= 0 ? -1 : Math.min(RAMPA.length - 1, Math.floor((v / maior) * (RAMPA.length - 1)));
                  return (
                    <td
                      key={meses[i].chave}
                      className="num rounded px-1 py-1.5 text-center font-medium"
                      style={{ background: idx < 0 ? "#f1f0ec" : RAMPA[idx], color: idx >= 6 ? "#ffffff" : TINTA }}
                      title={`${s.contrato} em ${meses[i].rotulo}: ${fmtNum(v)} pessoas por dia`}
                    >
                      {v > 0 ? fmtNum(v) : "–"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
        <span>menos</span>
        <span className="flex overflow-hidden rounded">
          {[0, 3, 6, 9, 12].map((i) => (
            <span key={i} className="inline-block h-2.5 w-6" style={{ background: RAMPA[i] }} />
          ))}
        </span>
        <span>mais pessoas por dia</span>
        {temParcial && <span className="ml-2">* mês incompleto</span>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ variação por contrato

function BarrasVariacao({ itens, onAbrirContrato }: { itens: { contrato: string; base: number; atual: number; variacao: number | null }[]; onAbrirContrato: (c: string) => void }) {
  if (itens.length === 0) return <Vazio titulo="Período curto demais" texto="Precisa de pelo menos 56 dias com dados para comparar os últimos 28 dias com os 28 anteriores." />;
  const escala = Math.max(20, ...itens.map((i) => Math.min(100, Math.abs(i.variacao ?? 100))));
  return (
    <div className="space-y-2">
      {itens.map((i) => {
        const v = i.variacao;
        const estavel = v !== null && Math.abs(v) < 3;
        const sobe = v === null ? i.atual > 0 : v >= 0;
        const largura = estavel ? 1.5 : v === null ? 50 : (Math.min(100, Math.abs(v)) / escala) * 50;
        const corBarra = estavel ? EIXO : sobe ? SOBE : DESCE;
        return (
          <div key={i.contrato} className="grid grid-cols-[6rem_1fr_9.5rem] items-center gap-2 text-sm">
            <button type="button" className="truncate text-left font-medium text-ink hover:text-brand hover:underline" onClick={() => onAbrirContrato(i.contrato)} title={i.contrato}>
              {i.contrato}
            </button>
            <div className="relative h-4 rounded bg-gray-100" title={`${i.contrato}: ${fmtNum(i.base)} → ${fmtNum(i.atual)} pessoas por dia`}>
              <div className="absolute inset-y-0 left-1/2 w-px bg-gray-300" />
              <div className="absolute inset-y-0 rounded" style={{ background: corBarra, width: `${Math.max(1.5, largura)}%`, left: sobe ? "50%" : undefined, right: sobe ? undefined : "50%" }} />
            </div>
            <div className="num text-right text-[12.5px]">
              <span className="font-semibold text-ink">{estavel ? "= estável" : `${sobe ? "▲" : "▼"} ${v === null ? "novo" : `${v > 0 ? "+" : "−"}${fmtNum(Math.abs(v), 0)}%`}`}</span>
              <span className="ml-1.5 text-gray-500">
                {fmtNum(i.base)} → {fmtNum(i.atual)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ vagas ocupadas × abertas

function BarrasVagas({ macro, onAbrirContrato }: { macro: ResumoMacro[]; onAbrirContrato: (c: string) => void }) {
  const itens = macro.filter((c) => c.vagasTotal > 0).sort((a, b) => b.vagasTotal - a.vagasTotal);
  if (itens.length === 0) return <Vazio titulo="Sem vagas cadastradas" texto="As vagas aparecem depois da importação da planilha-base." />;
  const maior = Math.max(...itens.map((c) => c.vagasTotal), 1);
  return (
    <div>
      <div className="space-y-2">
        {itens.map((c) => {
          const ocupadas = c.vagasTotal - c.vagasAbertas;
          const pct = (c.vagasAbertas / c.vagasTotal) * 100;
          return (
            <div key={c.contrato} className="grid grid-cols-[6rem_1fr_9.5rem] items-center gap-2 text-sm">
              <button type="button" className="truncate text-left font-medium text-ink hover:text-brand hover:underline" onClick={() => onAbrirContrato(c.contrato)} title={c.contrato}>
                {c.contrato}
              </button>
              <div className="h-4 rounded bg-gray-50" title={`${ocupadas} ocupadas e ${c.vagasAbertas} abertas`}>
                <div className="flex h-full overflow-hidden rounded" style={{ width: `${(c.vagasTotal / maior) * 100}%` }}>
                  <div style={{ width: `${(ocupadas / c.vagasTotal) * 100}%`, background: SOBE }} />
                  <div style={{ width: `${pct}%`, background: EIXO }} />
                </div>
              </div>
              <div className="num text-right text-[12.5px]">
                <span className="font-semibold text-ink">{c.vagasAbertas}</span>
                <span className="text-gray-500"> de {c.vagasTotal} abertas ({fmtNum(pct, 0)}%)</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-4 text-[11px] text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SOBE }} />
          ocupadas
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: EIXO }} />
          abertas
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ página

export default function DashboardInsights({
  dados,
  macro,
  linhas,
  onAbrirContrato,
  onAbrirPessoa,
}: {
  dados: Dados2;
  macro: ResumoMacro[];
  linhas: LinhaDias[];
  onAbrirContrato: (c: string) => void;
  onAbrirPessoa: (id: string) => void;
}) {
  const [metrica, setMetrica] = useState<Metrica>("mediaDia");
  const [ocultos, setOcultos] = useState<Set<string>>(new Set());

  // os dias depois da última importação ainda não têm dado: não entram (senão o fim do gráfico "despenca")
  const ultima = dados.ultimaImportacao?.dataReferencia ?? null;
  const ateDados = ultima && ultima < dados.periodo.ate && ultima >= dados.periodo.de ? ultima : dados.periodo.ate;
  const janela = useMemo(() => ({ de: dados.periodo.de, ate: ateDados }), [dados.periodo.de, ateDados]);

  const semanas = useMemo(() => gerarBuckets(janela, "semana").slice(-16), [janela]);
  const meses = useMemo(() => gerarBuckets(janela, "mes").slice(-14), [janela]);
  const serieSemana = useMemo(() => seriePorContrato(linhas, semanas), [linhas, semanas]);
  const serieMes = useMemo(() => seriePorContrato(linhas, meses), [linhas, meses]);
  const insights = useMemo(() => gerarInsights({ linhas, macro, janela }), [linhas, macro, janela]);
  const variacoes = useMemo(() => variacaoPorContrato(linhas, janela, 28), [linhas, janela]);
  const circulacao = useMemo(() => pessoasEmVariosContratos(linhas).slice(0, 10), [linhas]);

  // uma cor por contrato (os 8 maiores), sempre na ordem alfabética: filtrar não repinta ninguém
  const { contratosMostrados, cores, escondidos } = useMemo(() => {
    const todos = serieMes.length > 0 ? serieMes : serieSemana;
    const top = todos.slice(0, 8).map((s) => s.contrato);
    const alfabetica = [...top].sort(ordemNatural);
    return { contratosMostrados: new Set(top), cores: new Map(alfabetica.map((c, i) => [c, CORES[i]] as [string, string])), escondidos: Math.max(0, todos.length - top.length) };
  }, [serieMes, serieSemana]);

  const comoSerie = (s: SerieContrato): SerieVisual => ({ contrato: s.contrato, valores: metrica === "mediaDia" ? s.mediaDia : s.pessoaDias, cor: cores.get(s.contrato) ?? "#898781" });
  const seriesSemana = serieSemana.filter((s) => contratosMostrados.has(s.contrato)).map(comoSerie);
  const seriesMes = serieMes.filter((s) => contratosMostrados.has(s.contrato)).map(comoSerie);
  const formato = (v: number) => (metrica === "mediaDia" ? `${fmtNum(v)} /dia` : fmtNum(v, 0));
  const unidade = metrica === "mediaDia" ? "pessoas por dia (média)" : "pessoa-dias";

  function alternar(c: string) {
    setOcultos((antes) => {
      const depois = new Set(antes);
      if (depois.has(c)) depois.delete(c);
      else depois.add(c);
      return depois;
    });
  }

  if (linhas.length === 0) return <Vazio titulo="Nada no período" texto="Ainda não há dias trabalhados para analisar. Importe a planilha ou amplie o período." />;

  return (
    <div className="space-y-5">
      <Secao
        titulo="Insights"
        sub={`Gerados automaticamente a partir dos dias trabalhados. Dados até ${fmtDiaCompleto(janela.ate)}${dados.ultimaImportacao ? ` (última atualização da base).` : "."}`}
      >
        {insights.length === 0 ? (
          <Vazio titulo="Poucos dados para analisar" texto="Os insights aparecem quando há pelo menos algumas semanas de dias lançados." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {insights.map((i) => (
              <CartaoInsight key={i.id} insight={i} onAbrirContrato={onAbrirContrato} />
            ))}
          </div>
        )}
      </Secao>

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Segmentado
          valor={metrica}
          opcoes={[
            { id: "mediaDia", rotulo: "Pessoas por dia" },
            { id: "pessoaDias", rotulo: "Pessoa-dias" },
          ]}
          onChange={setMetrica}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Contratos</span>
          {serieMes
            .filter((s) => contratosMostrados.has(s.contrato))
            .map((s) => {
              const oculto = ocultos.has(s.contrato);
              return (
                <button
                  key={s.contrato}
                  type="button"
                  aria-pressed={!oculto}
                  onClick={() => alternar(s.contrato)}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors ${oculto ? "border-line bg-white text-gray-400" : "border-line bg-gray-50 text-ink hover:bg-gray-100"}`}
                  title={oculto ? "Clique para mostrar" : "Clique para ocultar"}
                >
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: oculto ? "#d4d3cd" : cores.get(s.contrato) }} />
                  <span className={oculto ? "line-through" : ""}>{s.contrato}</span>
                </button>
              );
            })}
          {escondidos > 0 && <span className="text-[11px] text-gray-400">+{escondidos} contrato(s) menor(es) só nas tabelas</span>}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Secao titulo="Por semana, em cada contrato" sub={`${unidade} — últimas ${semanas.length} semanas (segunda a domingo).`}>
          <GraficoLinhas buckets={semanas} series={seriesSemana} ocultos={ocultos} formato={formato} descricao={(b) => `Semana de ${fmtDiaMes(b.de)} a ${fmtDiaMes(b.ate)}${b.parcial ? " (incompleta)" : ""}`} />
        </Secao>
        <Secao titulo="Por mês, em cada contrato" sub={`${unidade} — comparativo mês a mês.`}>
          <GraficoLinhas buckets={meses} series={seriesMes} ocultos={ocultos} formato={formato} descricao={(b) => `${b.rotulo}${b.parcial ? ` (${b.dias} dias com dado)` : ""}`} />
        </Secao>
      </div>

      <Secao titulo="Mapa de calor: contrato × mês" sub="Média de pessoas por dia. Quanto mais escuro, mais gente em campo. Clique no contrato para abrir.">
        <MapaDeCalor meses={meses} series={serieMes} onAbrirContrato={onAbrirContrato} />
      </Secao>

      <div className="grid gap-5 lg:grid-cols-2">
        <Secao titulo="Quem subiu e quem caiu" sub="Média de pessoas por dia nos últimos 28 dias contra os 28 anteriores.">
          <BarrasVariacao itens={variacoes} onAbrirContrato={onAbrirContrato} />
        </Secao>
        <Secao titulo="Vagas por contrato" sub="Quanto do quadro está ocupado e quanto está aberto.">
          <BarrasVagas macro={macro} onAbrirContrato={onAbrirContrato} />
        </Secao>
      </div>

      <Secao titulo="Quem circula entre contratos" sub="Pessoas que trabalharam em mais de um contrato no período (as 10 com mais contratos).">
        {circulacao.length === 0 ? (
          <Vazio titulo="Ninguém circulou" texto="No período, cada pessoa trabalhou em um único contrato." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th>Contratos (dias em cada)</th>
                  <th className="text-right">Dias</th>
                </tr>
              </thead>
              <tbody>
                {circulacao.map((p) => (
                  <tr key={p.pessoaId}>
                    <td className="whitespace-nowrap">
                      <button type="button" className="font-medium text-ink hover:text-brand hover:underline" onClick={() => onAbrirPessoa(p.pessoaId)}>
                        {p.nome}
                      </button>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {p.contratos.map((c) => (
                          <span key={c.contrato} className="chip-info">
                            {c.contrato}: {c.dias}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="num text-right font-medium">{p.diasTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>
    </div>
  );
}
