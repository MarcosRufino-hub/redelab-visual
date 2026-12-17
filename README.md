# RedeLab Visual

Laboratório de redes visual e interativo: monte a rede de um escritório, mande um
ping e veja o pacote andar pelo desenho, com a explicação de cada etapa (ARP, switch,
roteador, NAT, firewall, DNS, DHCP). Inclui lições guiadas com ligação ao Google Cloud.

Feito por três agentes (Claude Code, OpenCode e Antigravity) trabalhando em paralelo
no Orca. Regras de trabalho em [AGENTS.md](AGENTS.md).

## Rodar
```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

## Testes do motor
```bash
node --test tests/
```

## Estrutura
```
topologias/     redes de exemplo (JSON, mesmo formato do RedeLab em Python)
src/contrato/   formato combinado entre motor, interface e lições
src/engine/     motor de simulação
src/ui/         interface (SVG + animação + painel de lições)
src/licoes/     lições guiadas
tests/          testes do motor e dos cenários das lições (node --test)
```
