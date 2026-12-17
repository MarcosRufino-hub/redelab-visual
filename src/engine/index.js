// Motor do RedeLab Visual. Contrato em src/contrato/contrato.js.
//
//   simular(topologia, pedido) -> { ok, resumo, passos, erro? }
//
// Cada chamada começa do zero: tabelas ARP, MAC, NAT e concessões DHCP vazias.

import { validarTopologia } from './topologia.js';
import { Simulador, PORTAS_PADRAO, TIPOS_PEDIDO } from './simulador.js';

export { validarTopologia };

const NOMES = {
  ping: 'ping', http: 'acesso HTTP', https: 'acesso HTTPS', ssh: 'acesso SSH', dns: 'consulta DNS', dhcp: 'pedido de IP por DHCP',
};
const COM_ARTIGO = {
  ping: 'um ping', http: 'um acesso HTTP', https: 'um acesso HTTPS', ssh: 'um acesso SSH', dns: 'uma consulta DNS', dhcp: 'um pedido de IP por DHCP',
};

export function simular(topologia, pedido) {
  const erros = validarTopologia(topologia);
  if (erros.length) {
    return { ok: false, resumo: 'A topologia tem problemas e não dá para simular.', passos: [], erro: erros.join(' ') };
  }
  const problema = validarPedido(topologia, pedido);
  if (problema) return { ok: false, resumo: problema, passos: [] };

  const sim = new Simulador(topologia);
  const ok = executar(sim, pedido);
  const resumo = resumir(sim, pedido, ok);
  sim.passo({ dispositivo: pedido.origem, camada: 7, evento: 'fim', destaque: ok ? 'ok' : 'erro', explicacao: resumo });
  return { ok, resumo, passos: sim.passos.map((p, i) => ({ n: i + 1, ...p })) };
}

function validarPedido(topo, pedido) {
  if (!pedido || typeof pedido !== 'object') return 'Pedido vazio: diga o tipo, a origem e o destino.';
  if (!TIPOS_PEDIDO.includes(pedido.tipo)) return `Tipo de pedido "${pedido.tipo}" desconhecido. Use: ${TIPOS_PEDIDO.join(', ')}.`;
  const origem = topo.dispositivos.find((d) => d.id === pedido.origem);
  if (!origem) return `O dispositivo de origem "${pedido.origem}" não existe na topologia.`;
  if (origem.tipo === 'switch' || origem.tipo === 'nuvem') return `O ${origem.id} (${origem.tipo}) não inicia pedidos; escolha um PC ou servidor.`;
  if (pedido.tipo !== 'dhcp' && (typeof pedido.destino !== 'string' || !pedido.destino.trim())) return 'Falta o destino (um IP ou um nome).';
  if (pedido.porta !== undefined && !(Number.isInteger(pedido.porta) && pedido.porta > 0 && pedido.porta < 65536)) return `Porta "${pedido.porta}" inválida.`;
  if (pedido.ttl !== undefined && !(Number.isInteger(pedido.ttl) && pedido.ttl > 0 && pedido.ttl < 256)) return `TTL "${pedido.ttl}" inválido (use de 1 a 255).`;
  return null;
}

function executar(sim, pedido) {
  const { tipo, origem } = pedido;
  const destino = pedido.destino?.trim();
  const ttl = pedido.ttl ?? 64;
  const alvo = tipo === 'dhcp' ? '' : ` para ${destino}`;
  sim.passo({ dispositivo: origem, camada: 7, evento: 'inicio',
    explicacao: `O ${origem} vai fazer ${COM_ARTIGO[tipo]}${alvo}.` });

  if (tipo === 'dhcp') return !!sim.dhcp(origem);

  // PC configurado por DHCP e ainda sem IP: primeiro pede um endereço.
  if (!sim.config(origem) && sim.ifaces(origem).some((i) => i.dhcp)) {
    if (!sim.dhcp(origem)) return false;
  }
  if (!sim.config(origem)) {
    sim.erro({ dispositivo: origem, camada: 3, evento: 'inicio', explicacao: `O ${origem} não tem endereço IP.` }, 'sem-ip');
    return false;
  }

  const ip = sim.resolver(origem, destino);
  if (!ip) return false;
  sim.ipResolvido = ip;
  if (tipo === 'dns') return true;
  if (tipo === 'ping') return sim.ping(origem, ip, ttl);
  return sim.tcp(origem, ip, pedido.porta ?? PORTAS_PADRAO[tipo], tipo, ttl);
}

function resumir(sim, pedido, ok) {
  const { tipo, origem, destino } = pedido;
  const passos = sim.passos;
  const tem = (ev) => passos.some((p) => p.evento === ev);
  const quemRecebeu = passos.find((p) => p.evento === 'entregue')?.dispositivo;
  const roteadores = [...new Set(passos
    .filter((p) => p.evento === 'roteador-recebe' && p.dispositivo !== quemRecebeu)
    .map((p) => p.dispositivo))];

  if (!ok) {
    const f = sim.falha || { texto: 'O pedido não foi concluído.' };
    if (f.motivo === 'firewall') return `Bloqueado pelo firewall do ${f.dispositivo}: ${tipo === 'dns' ? 'a' : 'o'} ${NOMES[tipo]} de ${origem} para ${destino} não passou.`;
    if (f.motivo === 'porta-fechada') return `O ${NOMES[tipo]} chegou ao destino, mas não há serviço na porta pedida (resposta RST).`;
    if (f.motivo === 'ttl') return `O TTL acabou no ${f.dispositivo} antes de o pacote chegar a ${destino}.`;
    return `Não deu certo: ${f.texto}`;
  }

  if (tipo === 'dhcp') {
    const conc = [...sim.concessoes.values()].at(-1);
    return `O ${origem} ganhou o IP ${conc.ip} do servidor DHCP do ${conc.servidor}, com gateway ${conc.gateway} e DNS ${conc.dns}.`;
  }
  if (tipo === 'dns') {
    const ip = sim.ipResolvido;
    const via = tem('dns-encaminha') ? ', com o DNS local perguntando ao DNS de fora' : '';
    return `${destino} = ${ip}. O ${origem} descobriu o IP pelo DNS${via}.`;
  }
  let caminho;
  if (roteadores.length) caminho = `, passando por ${roteadores.join(', ')}`;
  else if (sim.d(quemRecebeu)?.tipo === 'roteador') caminho = ` (quem respondeu foi o próprio ${quemRecebeu})`;
  else caminho = ', direto pela rede local (mesma sub-rede, sem roteador)';
  let nat = '';
  if (tem('nat-encaminha-porta')) nat = '; o encaminhamento de porta do NAT levou o pedido do IP público até o servidor interno';
  else if (tem('nat-traduz-saida')) nat = '; o NAT trocou o IP privado pelo público na ida e desfez a troca na volta';
  const dnsTxt = tem('dns-pergunta') ? ' (o nome foi traduzido pelo DNS antes)' : '';
  if (tipo === 'ping') return `O ping de ${origem} para ${destino} foi e voltou${caminho}${nat}.${dnsTxt}`;
  return `Conexão ${tipo.toUpperCase()} de ${origem} para ${destino} aberta${caminho}${nat}.${dnsTxt}`;
}
