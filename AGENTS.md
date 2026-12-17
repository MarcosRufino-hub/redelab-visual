# AGENTS.md — RedeLab Visual

Projeto: laboratório de redes **visual e interativo**, para estudo. O usuário monta ou
carrega a rede de um escritório, pede "ping de A para B" e vê o pacote andar pelo
desenho, passo a passo, com a explicação de cada etapa. Também tem lições guiadas.

Três agentes trabalham ao mesmo tempo, cada um na sua branch/worktree:

| Agente | Pasta que é sua | Entrega |
|---|---|---|
| Claude Code | `src/engine/`, `tests/` | motor de simulação + testes |
| OpenCode | `src/ui/`, `index.html`, `src/ui/*.css` | desenho, editor e animação |
| Antigravity | `src/licoes/`, `BUGS.md` | 8 lições + teste no navegador |

## Regras
- **Só mexa na sua pasta.** Precisa de algo de outra pasta? Escreva em `PEDIDOS.md`
  (quem pede, para quem, o quê) e siga com um substituto provisório.
- **Sem dependências e sem build.** HTML + CSS + JavaScript com módulos ES + SVG.
  Roda com `python3 -m http.server 8000` na raiz e abre http://localhost:8000.
- **Contrato:** leia `src/contrato/contrato.js`. O motor exporta
  `simular(topologia, pedido)` em `src/engine/index.js` e devolve `{ ok, resumo, passos }`.
  Não mude o formato sem avisar em `PEDIDOS.md`.
- **Topologia:** o formato é o de `topologias/escritorio.json`. Não renomeie campos.
- Até o motor existir, a UI usa `simularFalso` de `src/contrato/passos-exemplo.js`.
- Textos para o usuário em **português do Brasil**, curtos, para quem está começando
  em redes. Use analogias simples (correio, prédio, portaria).
- Commits pequenos e descritivos **na sua branch**. Não faça merge na `main`.
- Não instale nada globalmente nem acesse a internet para rodar o projeto.

## Lições (Antigravity)
1. IP, máscara e sub-rede
2. Gateway padrão
3. ARP
4. Switch aprendendo MACs (e broadcast)
5. Roteamento por maior prefixo e TTL
6. DHCP e DNS
7. NAT
8. Firewall e portas

Cada lição: `titulo`, `analogia`, `explicacao`, `cenario` (um `pedido` para `simular`),
`desafio` (pergunta), `resposta` comentada e `noGoogleCloud` (VPC, rotas, firewall rules,
Cloud NAT, Cloud DNS…). Formato: um módulo JS que exporta `export const licoes = [...]`
em `src/licoes/licoes.js`.

## Cenários que precisam funcionar no fim
- `ping` PC-ADM1 → PC-ADM1 vizinho? Não: PC-ADM1 → 192.168.10.12 (mesma sub-rede, sem roteador)
- `ping` PC-ADM1 → 192.168.20.11 (outra sub-rede, passa pelo R1)
- `ssh` PC-FIN1 → 192.168.30.10 (**bloqueado** pelo firewall)
- `https` PC-FIN1 → web.escritorio.local (DNS local + roteamento, permitido)
- `ping` PC-ADM1 → 8.8.8.8 (NAT na saída e na volta)
- `dns` PC-ADM1 → exemplo.com (DNS local encaminha ao 8.8.8.8)
- `dhcp` PC-ADM2 (ganha IP da faixa 192.168.10.100–150)
