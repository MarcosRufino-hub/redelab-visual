/**
 * CONTRATO entre motor (src/engine), interface (src/ui) e lições (src/licoes).
 * Não mude sem registrar em PEDIDOS.md.
 *
 * O motor exporta, em src/engine/index.js:
 *
 *   simular(topologia, pedido) -> Resultado
 *
 * pedido = {
 *   tipo:    'ping' | 'http' | 'https' | 'ssh' | 'dns' | 'dhcp',
 *   origem:  id do dispositivo, ex.: 'PC-FIN1'
 *   destino: IP ou nome, ex.: '192.168.30.10', 'web.escritorio.local', '8.8.8.8'
 *            (ignorado em 'dhcp')
 *   porta?:  número (padrão: 443 https, 80 http, 22 ssh, 53 dns)
 *   ttl?:    1 a 255 (padrão: 64); com 1, o pacote morre no primeiro roteador
 * }
 *
 * Resultado = {
 *   ok:      boolean            // o pedido chegou e voltou?
 *   resumo:  string             // uma frase para iniciante
 *   passos:  Passo[]
 *   erro?:   string             // só se a topologia for inválida
 * }
 *
 * Passo = {
 *   n:           número do passo (1, 2, 3…)
 *   dispositivo: id de quem está agindo neste passo
 *   de?, para?:  ids das pontas do link por onde o pacote anda (a UI anima de → para)
 *   camada:      1 | 2 | 3 | 4 | 7
 *   evento:      um dos EVENTOS abaixo
 *   explicacao:  texto curto em pt-BR para iniciante
 *   pacote?:     { srcMAC, dstMAC, srcIP, dstIP, protocolo, srcPorta, dstPorta, ttl }
 *   tabela?:     { nome, linhas: [...] }   // ex.: tabela MAC do switch, ARP, rotas, NAT
 *   destaque?:   'ok' | 'aviso' | 'erro'
 * }
 */

export const EVENTOS = [
  'inicio',                // pedido criado no dispositivo de origem
  'decide-local-ou-gateway', // compara a sub-rede de destino com a própria
  'arp-pergunta',          // broadcast "quem tem o IP x?"
  'arp-resposta',          // "x está no MAC y"
  'arp-cache',             // já sabia o MAC, sem ARP
  'enviar-quadro',         // quadro sai pela interface (anima de → para)
  'switch-aprende-mac',    // switch anota MAC de origem na porta
  'switch-encaminha',      // switch sabe a porta do MAC de destino
  'switch-inunda',         // switch não sabe: manda para todas as portas
  'roteador-recebe',       // roteador tira o quadro e olha o IP
  'roteador-consulta-rota',// maior prefixo na tabela de rotas
  'ttl-decrementa',
  'ttl-expirou',
  'firewall-permite',
  'firewall-bloqueia',
  'nat-traduz-saida',      // IP privado -> IP público
  'nat-traduz-volta',      // IP público -> IP privado
  'nat-encaminha-porta',   // port forwarding de entrada
  'dns-pergunta',
  'dns-resposta',
  'dns-encaminha',         // DNS local pergunta ao 8.8.8.8
  'dhcp-discover', 'dhcp-offer', 'dhcp-request', 'dhcp-ack',
  'tcp-syn', 'tcp-syn-ack', 'tcp-ack', 'tcp-rst',
  'icmp-echo-request', 'icmp-echo-reply',
  'entregue',              // chegou ao destino
  'resposta-volta',        // início do caminho de volta
  'fim',
];

export const CAMADAS = {
  1: 'Física', 2: 'Enlace (MAC)', 3: 'Rede (IP)', 4: 'Transporte (TCP/UDP)', 7: 'Aplicação',
};
