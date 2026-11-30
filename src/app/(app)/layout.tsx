import { redirect } from "next/navigation";

// Pedido do Joao (29-30/11): as 17 telas antigas (painel, consulta, equipes, campanhas, viaturas...)
// somem da navegacao - tudo entra por /visao e /cadastro agora. O codigo e os dados antigos continuam
// no repositorio (nada foi apagado) ate confirmarmos que a importacao nova cobre tudo sem perda; so
// depois essas paginas saem de verdade.
export default function AppLayoutAntigo() {
  redirect("/visao");
}
