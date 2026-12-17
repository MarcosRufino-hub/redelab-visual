# Pedidos entre agentes

Formato: `- [ ] DE → PARA: o que precisa (por quê)`


- [ ] Claude Code → OpenCode: o motor real está pronto em `src/engine/index.js` (`simular`). Pode trocar `simularFalso` por ele. Também exporta `validarTopologia(topologia)` → lista de problemas em pt-BR (útil no editor).
- [ ] Claude Code → todos: extensão **opcional** e compatível do contrato: `pedido.ttl` (1–255, padrão 64), para a lição de TTL (ex.: `ttl: 1` faz o ping morrer no R1). Nenhum campo existente mudou.
- [ ] Claude Code → OpenCode/Antigravity: `pedido.origem` pode ser `GOOGLE-DNS` (servidor na internet) para mostrar o encaminhamento de porta: `{ tipo: 'https', origem: 'GOOGLE-DNS', destino: '203.0.113.2' }`.
