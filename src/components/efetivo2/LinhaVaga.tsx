"use client";

import { useState } from "react";
import type { Vaga2 } from "./dados2";

const CHIP_DO_STATUS: Record<string, string> = {
  Vigente: "chip-ok",
  Afastado: "chip-bad",
  "Em contratação": "chip-info",
  Desmobilizado: "chip-mute",
};

/** Uma vaga com a pessoa atual (ou "Vago"), editável na hora: trocar, adicionar ou retirar.
 *  `mostrarContrato` acrescenta a 1a coluna com o contrato (tabelas que juntam vários contratos). */
export function LinhaVaga({ vaga, pessoaAtual, onSalvo, mostrarContrato }: { vaga: Vaga2; pessoaAtual: string | null; onSalvo: () => void; mostrarContrato?: boolean }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(pessoaAtual ?? "");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    setSalvando(true);
    setErro(null);
    try {
      const r = await fetch(`/api/efetivo2/vagas/${vaga.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pessoaNome: valor.trim() || null }),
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

  function cancelar() {
    setEditando(false);
    setValor(pessoaAtual ?? "");
    setErro(null);
  }

  return (
    <tr>
      {mostrarContrato && <td className="whitespace-nowrap font-medium">{vaga.contrato}</td>}
      <td className="whitespace-nowrap">{vaga.equipe}</td>
      <td className="whitespace-nowrap text-gray-500">{vaga.cargo}</td>
      <td className="whitespace-nowrap text-gray-500">{vaga.empresa}</td>
      <td className={!pessoaAtual && !editando ? "listrado" : undefined}>
        {editando ? (
          <div className="flex items-center gap-1.5">
            <input autoFocus className="field !mt-0 !w-48 !py-1" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Nome (vazio = vaga aberta)" />
            <button className="btn-primary btn-sm" disabled={salvando} onClick={salvar}>
              Salvar
            </button>
            <button className="btn-ghost btn-sm" disabled={salvando} onClick={cancelar}>
              Cancelar
            </button>
          </div>
        ) : (
          <button className="text-left hover:underline" onClick={() => setEditando(true)} title="Trocar, adicionar ou retirar a pessoa desta vaga">
            {pessoaAtual ?? <span className="font-medium text-gray-400">Vago</span>}
          </button>
        )}
        {erro && <div className="mt-1 text-xs text-bad">{erro}</div>}
      </td>
      <td>
        <span className={CHIP_DO_STATUS[vaga.status] ?? "chip-mute"}>{vaga.status}</span>
      </td>
    </tr>
  );
}
