"use client";

import { useState } from "react";
import type { Vaga2 } from "./dados2";

const CHIP_DO_STATUS: Record<string, string> = {
  Vigente: "chip-ok",
  Afastado: "chip-bad",
  "Em contratação": "chip-info",
  Desmobilizado: "chip-mute",
};

const STATUS_OPCOES = ["Vigente", "Férias", "Afastado", "Em contratação", "Apto com restrição", "Desmobilizado"];

/** Uma vaga com a pessoa atual (ou "Vago"), editável na hora: trocar/adicionar/retirar a pessoa,
 *  marcar férias ou outro status, e o local de trabalho — tudo num clique só.
 *  `mostrarContrato` acrescenta a 1a coluna com o contrato (tabelas que juntam vários contratos). */
export function LinhaVaga({ vaga, pessoaAtual, onSalvo, mostrarContrato }: { vaga: Vaga2; pessoaAtual: string | null; onSalvo: () => void; mostrarContrato?: boolean }) {
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(pessoaAtual ?? "");
  const [status, setStatus] = useState(vaga.status);
  const [local, setLocal] = useState(vaga.local ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function abrir() {
    setNome(pessoaAtual ?? "");
    setStatus(vaga.status);
    setLocal(vaga.local ?? "");
    setErro(null);
    setEditando(true);
  }

  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch(`/api/efetivo2/vagas/${vaga.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pessoaNome: nome.trim() || null, status, local: local.trim() || null }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "Não consegui salvar");
      setEditando(false);
      onSalvo();
    } catch (e: any) {
      setErro(e?.message ?? "Não consegui salvar");
    } finally {
      setSalvando(false);
    }
  }

  if (editando) {
    return (
      <tr className="bg-brand-soft/30">
        {mostrarContrato && <td className="whitespace-nowrap font-medium">{vaga.contrato}</td>}
        <td className="whitespace-nowrap">{vaga.equipe}</td>
        <td className="whitespace-nowrap text-gray-500">{vaga.cargo}</td>
        <td className="whitespace-nowrap text-gray-500">{vaga.empresa}</td>
        <td colSpan={2}>
          <div className="flex flex-wrap items-center gap-1.5">
            <input autoFocus className="field !mt-0 !w-40 !py-1" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (vazio = vaga aberta)" />
            <select className="field !mt-0 !w-36 !py-1" value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUS_OPCOES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input className="field !mt-0 !w-32 !py-1" value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Local (opcional)" />
            <button className="btn-primary btn-sm" disabled={salvando} onClick={salvar}>
              Salvar
            </button>
            <button className="btn-ghost btn-sm" disabled={salvando} onClick={() => setEditando(false)}>
              Cancelar
            </button>
          </div>
          {erro && <div className="mt-1 text-xs text-bad">{erro}</div>}
        </td>
      </tr>
    );
  }

  return (
    <tr>
      {mostrarContrato && <td className="whitespace-nowrap font-medium">{vaga.contrato}</td>}
      <td className="whitespace-nowrap">{vaga.equipe}</td>
      <td className="whitespace-nowrap text-gray-500">{vaga.cargo}</td>
      <td className="whitespace-nowrap text-gray-500">{vaga.empresa}</td>
      <td className={!pessoaAtual ? "listrado" : undefined}>
        <button className="text-left hover:underline" onClick={abrir} title="Trocar, adicionar ou retirar a pessoa; marcar férias/status; definir o local">
          {pessoaAtual ?? <span className="font-medium text-gray-400">Vago</span>}
        </button>
        {vaga.local && <div className="text-[11px] text-gray-400">{vaga.local}</div>}
      </td>
      <td>
        <button onClick={abrir} title="Mudar status (ex.: marcar férias)">
          <span className={CHIP_DO_STATUS[vaga.status] ?? "chip-mute"}>{vaga.status}</span>
        </button>
      </td>
    </tr>
  );
}
