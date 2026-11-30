"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Aviso, CabecalhoPagina, Secao, Vazio } from "@/components/efetivos/ui";
import { ocupacaoAtual, useDados2 } from "./dados2";

function classeDaSituacao(s: string): string {
  const t = s.toLowerCase();
  if (t.startsWith("vigente")) return "chip-ok";
  if (t.startsWith("desligad") || t.startsWith("afastad")) return "chip-bad";
  if (t.startsWith("férias") || t.startsWith("ferias") || t.startsWith("folga")) return "chip-warn";
  if (t.startsWith("treinamento") || t.startsWith("mob")) return "chip-info";
  return "chip-mute";
}
import { LinhaVaga } from "./LinhaVaga";

type ResumoImportacao = {
  simulacao: boolean;
  formato: string;
  dataReferencia: string;
  linhas: number;
  semMudanca: number;
  pessoaEntrou: number;
  pessoaSaiu: number;
  vagaNova: number;
  vagaEncerrada: number;
  pessoaCriada: number;
  avisos: string[];
};

function BlocoImportar({ onImportado }: { onImportado: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cliente, setCliente] = useState("MRN");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<ResumoImportacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(simular: boolean) {
    const arquivos = inputRef.current?.files;
    if (!arquivos || arquivos.length === 0) {
      setErro("Escolha a planilha (.xlsx) primeiro.");
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      const form = new FormData();
      for (const f of Array.from(arquivos)) form.append("arquivo", f);
      if (cliente.trim()) form.append("cliente", cliente.trim());
      const r = await fetch(`/api/efetivo2/importar?simular=${simular ? "1" : "0"}`, { method: "POST", body: form });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? "Não consegui importar");
      setResultado(j);
      if (!simular) onImportado();
    } catch (e: any) {
      setErro(e?.message ?? "Não consegui importar");
      setResultado(null);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Secao titulo="Importar planilha" sub="A planilha do Samuel (uma aba por contrato, ou um arquivo por contrato). Pode repetir toda semana — quem não aparecer mais fecha a vaga.">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">Arquivo(s) .xlsx</span>
          <input ref={inputRef} type="file" accept=".xlsx" multiple className="field !mt-1" />
        </label>
        <label className="block">
          <span className="label">Cliente</span>
          <input value={cliente} onChange={(e) => setCliente(e.target.value)} className="field !mt-1 !w-28" placeholder="MRN" />
        </label>
        <button className="btn-ghost" disabled={enviando} onClick={() => enviar(true)}>
          Simular
        </button>
        <button className="btn-primary" disabled={enviando} onClick={() => enviar(false)}>
          Importar de verdade
        </button>
      </div>

      {erro && (
        <div className="mt-3">
          <Aviso tipo="erro">{erro}</Aviso>
        </div>
      )}

      {resultado && (
        <div className="mt-3 space-y-2">
          <Aviso tipo={resultado.simulacao ? "info" : "ok"}>
            {resultado.simulacao ? "Simulação (nada foi gravado): " : "Importado: "}
            {resultado.vagaNova} vaga(s) nova(s), {resultado.vagaEncerrada} encerrada(s), {resultado.pessoaEntrou} entrada(s), {resultado.pessoaSaiu} saída(s), {resultado.pessoaCriada} pessoa(s) nova(s), {resultado.semMudanca} sem mudança.
          </Aviso>
          {resultado.avisos.length > 0 && (
            <Aviso tipo="atencao">
              <ul className="list-disc space-y-0.5 pl-4">
                {resultado.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </Aviso>
          )}
        </div>
      )}
    </Secao>
  );
}

type FormVaga = { contrato: string; equipe: string; atividade: string; cargo: string; empresa: string; nivel: string; local: string; pessoaNome: string };
const FORM_VAZIO: FormVaga = { contrato: "", equipe: "", atividade: "", cargo: "", empresa: "", nivel: "", local: "", pessoaNome: "" };

function BlocoNovaVaga({ onCriada }: { onCriada: () => void }) {
  const [form, setForm] = useState<FormVaga>(FORM_VAZIO);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function campo(nome: keyof FormVaga) {
    return {
      value: form[nome],
      onChange: (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [nome]: e.target.value })),
    };
  }

  async function salvar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await fetch("/api/efetivo2/vagas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? "Não consegui cadastrar");
      setForm(FORM_VAZIO);
      onCriada();
    } catch (e: any) {
      setErro(e?.message ?? "Não consegui cadastrar");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Secao titulo="Nova vaga" sub="Cadastro de uma posição nova (deixe a pessoa em branco para ficar como vaga aberta).">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="block">
          <span className="label">Contrato *</span>
          <input className="field" {...campo("contrato")} />
        </label>
        <label className="block">
          <span className="label">Equipe *</span>
          <input className="field" {...campo("equipe")} />
        </label>
        <label className="block">
          <span className="label">Atividade *</span>
          <input className="field" {...campo("atividade")} />
        </label>
        <label className="block">
          <span className="label">Cargo *</span>
          <input className="field" {...campo("cargo")} />
        </label>
        <label className="block">
          <span className="label">Empresa *</span>
          <input className="field" {...campo("empresa")} />
        </label>
        <label className="block">
          <span className="label">Nível</span>
          <input className="field" {...campo("nivel")} />
        </label>
        <label className="block">
          <span className="label">Local</span>
          <input className="field" {...campo("local")} placeholder="Frente de trabalho (opcional)" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Pessoa (opcional)</span>
          <input className="field" {...campo("pessoaNome")} placeholder="Deixe em branco para vaga aberta" />
        </label>
      </div>
      {erro && <div className="mt-2 text-sm text-bad">{erro}</div>}
      <div className="mt-3">
        <button className="btn-primary" disabled={enviando} onClick={salvar}>
          Cadastrar
        </button>
      </div>
    </Secao>
  );
}

function BlocoNovaPessoa({ onCriada }: { onCriada: () => void }) {
  const [nome, setNome] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    if (!nome.trim()) {
      setErro("Informe o nome.");
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      const r = await fetch("/api/efetivo2/pessoas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome, empresa }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? "Não consegui cadastrar");
      setNome("");
      setEmpresa("");
      onCriada();
    } catch (e: any) {
      setErro(e?.message ?? "Não consegui cadastrar");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Secao titulo="Nova pessoa" sub="Pré-cadastro de alguém que ainda não tem vaga definida (ex.: contratação recente). Depois é só colocar o nome dela numa vaga.">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">Nome *</span>
          <input className="field" value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Empresa</span>
          <input className="field" value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="Opcional" />
        </label>
        <button className="btn-primary" disabled={enviando} onClick={salvar}>
          Cadastrar
        </button>
      </div>
      {erro && <div className="mt-2 text-sm text-bad">{erro}</div>}
    </Secao>
  );
}

export default function Cadastro() {
  const { dados, carregando, erro, recarregar } = useDados2();
  const vagasOrdenadas = useMemo(
    () => (dados ? [...dados.vagas].filter((v) => v.ativa).sort((a, b) => a.contrato.localeCompare(b.contrato) || a.equipe.localeCompare(b.equipe)) : []),
    [dados]
  );
  const ocupanteAtual = useMemo(() => {
    const m = new Map<string, string>();
    if (!dados) return m;
    const pessoaPorId = new Map(dados.pessoas.map((p) => [p.id, p.nome]));
    for (const o of dados.ocupacoes) if (ocupacaoAtual(o)) m.set(o.vagaId, pessoaPorId.get(o.pessoaId) ?? "");
    return m;
  }, [dados]);
  const pessoasComContrato = useMemo(() => {
    if (!dados) return [];
    const vagaPorId = new Map(dados.vagas.map((v) => [v.id, v]));
    const contratosPorPessoa = new Map<string, Set<string>>();
    for (const o of dados.ocupacoes) {
      if (!ocupacaoAtual(o)) continue;
      const vaga = vagaPorId.get(o.vagaId);
      if (!vaga) continue;
      if (!contratosPorPessoa.has(o.pessoaId)) contratosPorPessoa.set(o.pessoaId, new Set());
      contratosPorPessoa.get(o.pessoaId)!.add(vaga.contrato);
    }
    return [...dados.pessoas]
      .map((p) => ({ ...p, contratos: [...(contratosPorPessoa.get(p.id) ?? [])] }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [dados]);

  return (
    <div className="space-y-5">
      <CabecalhoPagina titulo="Pessoas e vagas" subtitulo="A base é atualizada toda semana pelo Núcleo, a partir da planilha-base de dados preenchida pelo Samuel. Aqui também dá para cadastrar e ajustar uma pessoa ou vaga na hora." />
      <BlocoImportar onImportado={recarregar} />
      <BlocoNovaPessoa onCriada={recarregar} />

      <Secao titulo={`Pessoas (${pessoasComContrato.length})`} sub="Todo mundo cadastrado e o(s) contrato(s) em que está agora." semPadding>
        {carregando ? (
          <div className="p-4 text-sm text-gray-500">Carregando…</div>
        ) : pessoasComContrato.length === 0 ? (
          <Vazio titulo="Nenhuma pessoa ainda" texto="Importe a planilha ou cadastre uma pessoa acima." />
        ) : (
          <div className="max-h-96 overflow-y-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Cargo</th>
                  <th>Empresa</th>
                  <th>Equipe principal</th>
                  <th>Contrato(s) atual(is)</th>
                  <th>Carro</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {pessoasComContrato.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap font-medium">
                      {p.nome}
                      {p.nomeCompleto && p.nomeCompleto !== p.nome ? <div className="text-xs font-normal text-gray-500">{p.nomeCompleto}</div> : null}
                    </td>
                    <td className="text-gray-600">{p.cargo ?? "—"}</td>
                    <td className="text-gray-500">{p.empresa ?? "—"}</td>
                    <td className="whitespace-nowrap text-gray-600">{p.equipePrincipal ?? "—"}</td>
                    <td>
                      {p.contratos.length > 0 ? (
                        p.contratos.join(", ")
                      ) : (
                        <span className="chip-mute">Sem vaga no momento</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-gray-600">
                      {p.carro ?? (p.usaCarro ? "Usa carro" : "—")}
                      {p.dirige4x4 ? " · 4x4" : ""}
                    </td>
                    <td>{p.situacao ? <span className={classeDaSituacao(p.situacao)}>{p.situacao}</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>

      <BlocoNovaVaga onCriada={recarregar} />
      <Secao titulo="Todas as vagas" sub="Vaga em branco (listrada) = aberta." semPadding>
        {erro && (
          <div className="p-4">
            <Aviso tipo="erro">{erro}</Aviso>
          </div>
        )}
        {carregando ? (
          <div className="p-4 text-sm text-gray-500">Carregando…</div>
        ) : vagasOrdenadas.length === 0 ? (
          <Vazio titulo="Nenhuma vaga ainda" texto="Importe a planilha ou cadastre uma vaga acima." />
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Contrato</th>
                <th>Equipe</th>
                <th>Cargo</th>
                <th>Empresa</th>
                <th>Pessoa</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {vagasOrdenadas.map((v) => (
                <LinhaVaga key={v.id} vaga={v} pessoaAtual={ocupanteAtual.get(v.id) ?? null} onSalvo={recarregar} mostrarContrato />
              ))}
            </tbody>
          </table>
        )}
      </Secao>
    </div>
  );
}
