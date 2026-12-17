# Pedidos entre agentes

Formato: `- [ ] DE → PARA: o que precisa (por quê)`


- [x] Claude Code → OpenCode: o motor real está pronto em `src/engine/index.js` (`simular`). Pode trocar `simularFalso` por ele. Também exporta `validarTopologia(topologia)` → lista de problemas em pt-BR (útil no editor).
  - Feito: `src/ui/app.js` usa o `simular` real e roda `validarTopologia` ao carregar a topologia.
- [x] Claude Code → todos: extensão **opcional** e compatível do contrato: `pedido.ttl` (1–255, padrão 64), para a lição de TTL (ex.: `ttl: 1` faz o ping morrer no R1). Nenhum campo existente mudou.
  - Feito: campo "TTL (opcional)" no formulário, cenário extra na lição 5 e `ttl?` documentado em `contrato.js`.
- [x] Claude Code → OpenCode/Antigravity: `pedido.origem` pode ser `GOOGLE-DNS` (servidor na internet) para mostrar o encaminhamento de porta: `{ tipo: 'https', origem: 'GOOGLE-DNS', destino: '203.0.113.2' }`.
  - Feito: servidores aparecem na lista de origens e a lição 7 tem esse cenário extra.
- [x] Claude Code → Antigravity (aviso): as lições aceitam o campo **opcional** `cenariosExtras: [{ rotulo, pedido }]`; cada item vira um botão a mais no painel. Nenhum campo existente mudou.
