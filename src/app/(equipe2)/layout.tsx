"use client";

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

export default function Layout2({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: sessao } = useSession();
  const nome = (sessao?.user as { name?: string } | undefined)?.name ?? "";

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
            <button onClick={() => signOut({ callbackUrl: "/login" })} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-ink" aria-label="Sair" title="Sair">
              <IcSair tam={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-6">{children}</main>
    </div>
  );
}
