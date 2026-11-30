"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import ConsominasLogo from "@/components/ConsominasLogo";
import { IcEquipe, IcPainel, IcSair } from "@/components/efetivos/icones";

// Shell próprio do modelo simplificado (Pessoa/Vaga/VagaOcupacao): só as 2 telas pedidas, sem
// depender do DadosProvider do sistema antigo (que carrega Equipe/Campanha/Veículo).
const ITENS = [
  { href: "/visao", rotulo: "Visão geral", icone: IcPainel },
  { href: "/cadastro", rotulo: "Pessoas e vagas", icone: IcEquipe },
];

/** Cada pessoa troca a própria senha (precisa saber a atual): é o que permite entregar uma senha provisória. */
function TrocarSenha({ onFechar }: { onFechar: () => void }) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function salvar() {
    setErro(null);
    if (nova.length < 8) return setErro("A nova senha precisa ter pelo menos 8 caracteres.");
    if (nova !== confirmar) return setErro("A confirmação não bate com a nova senha.");
    setEnviando(true);
    try {
      const r = await fetch("/api/minha-senha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ atual, nova }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? "Não consegui trocar a senha");
      setFeito(true);
    } catch (e: any) {
      setErro(e?.message ?? "Não consegui trocar a senha");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="Trocar minha senha">
      <div className="card w-full max-w-sm p-5">
        <h2 className="font-display text-[16px] font-semibold text-ink">Trocar minha senha</h2>
        {feito ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-gray-600">Pronto, a senha foi trocada. Use a nova no próximo acesso.</p>
            <button className="btn-primary" onClick={onFechar}>
              Fechar
            </button>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="label">Senha atual (a provisória que você recebeu)</span>
              <input className="field" type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
            </label>
            <label className="block">
              <span className="label">Nova senha (mínimo 8 caracteres)</span>
              <input className="field" type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />
            </label>
            <label className="block">
              <span className="label">Repita a nova senha</span>
              <input className="field" type="password" autoComplete="new-password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
            </label>
            {erro && <div className="text-sm text-bad">{erro}</div>}
            <div className="flex items-center gap-2">
              <button className="btn-primary" disabled={enviando || !atual || !nova} onClick={salvar}>
                Trocar senha
              </button>
              <button className="btn-ghost" onClick={onFechar}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Layout2({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: sessao } = useSession();
  const nome = (sessao?.user as { name?: string } | undefined)?.name ?? "";
  const [trocandoSenha, setTrocandoSenha] = useState(false);

  return (
    <div className="min-h-screen">
      <header className="no-print sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex flex-wrap items-center gap-4">
            <ConsominasLogo size={28} />
            <nav className="flex items-center gap-1" aria-label="Principal">
              {ITENS.map((i) => {
                const ativo = pathname?.startsWith(i.href);
                const Icone = i.icone;
                return (
                  <Link key={i.href} href={i.href} className={`nav-item ${ativo ? "nav-item-active" : ""}`} aria-current={ativo ? "page" : undefined}>
                    <Icone tam={16} />
                    {i.rotulo}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[13px] text-gray-500">{nome}</span>
            <button onClick={() => setTrocandoSenha(true)} className="text-[12px] text-gray-400 hover:text-ink hover:underline">
              Trocar senha
            </button>
            <button onClick={() => signOut({ callbackUrl: "/login" })} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-ink" aria-label="Sair" title="Sair">
              <IcSair tam={16} />
            </button>
          </div>
        </div>
      </header>
      {trocandoSenha && <TrocarSenha onFechar={() => setTrocandoSenha(false)} />}
      <main className="mx-auto max-w-6xl px-6 py-6">{children}</main>
    </div>
  );
}
