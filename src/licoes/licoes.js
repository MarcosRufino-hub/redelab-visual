/**
 * Lições guiadas do RedeLab Visual (pt-BR, para iniciantes).
 * Cada lição traz um cenário válido para simular(topologia, pedido)
 * usando os dispositivos de topologias/escritorio.json.
 * `cenariosExtras` (opcional) é uma lista de { rotulo, pedido } com outros testes do mesmo tema.
 */

export const licoes = [
  {
    id: 'ip-mascara-subrede',
    numero: 1,
    titulo: 'IP, máscara e sub-rede',
    analogia:
      'Pense no endereço IP como o endereço completo de um condomínio: bloco + apartamento. A máscara (/24) mostra onde termina o nome do bloco (a sub-rede) e onde começa o número do apartamento (o computador). Quem mora no mesmo bloco bate direto na porta do vizinho, sem passar pela portaria.',
    explicacao:
      'Cada dispositivo na rede precisa de um endereço IP único. No escritório, o PC-FIN1 tem IP 192.168.20.11/24 e o PC-FIN2 tem 192.168.20.12/24. O "/24" (máscara 255.255.255.0) diz que os 3 primeiros números (192.168.20) identificam a sub-rede do Financeiro e o último número identifica cada máquina. Antes de enviar um pacote, o PC-FIN1 compara sua sub-rede com a do destino: como ambas são 192.168.20.0/24, o pacote vai direto pelo switch SW-FIN, sem passar pelo roteador R1.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-FIN1',
      destino: '192.168.20.12',
    },
    desafio:
      'O PC-FIN1 (192.168.20.11/24) quer mandar um ping para o PC-ADM1 (192.168.10.11/24). Eles estão na mesma sub-rede? O pacote pode ir direto pelo switch sem passar pelo roteador R1?',
    resposta:
      'Não! Com a máscara /24, a sub-rede do PC-FIN1 é 192.168.20.0/24 e a do PC-ADM1 é 192.168.10.0/24. Como o terceiro número é diferente (20 vs 10), eles estão em sub-redes separadas e precisam passar pelo roteador R1 para conversar.',
    noGoogleCloud:
      'No Google Cloud, sua rede privada é uma VPC (Virtual Private Cloud) dividida em Subnets (sub-redes regionais), cada uma com uma faixa de IPs no formato CIDR (como 10.10.0.0/24 para aplicação e 10.20.0.0/24 para banco de dados). Cada VM criada em uma subnet recebe um IP privado dentro dessa faixa.',
  },
  {
    id: 'gateway-padrao',
    numero: 2,
    titulo: 'Gateway padrão',
    analogia:
      'O gateway padrão é a portaria do prédio. Para entregar um bilhete ao vizinho de porta, você vai direto até ele. Mas se a carta é para outro bairro ou outra cidade, você entrega na portaria — ela é a porta de saída que sabe encaminhar correspondências para fora.',
    explicacao:
      'Um computador só entrega pacotes diretamente para vizinhos da mesma sub-rede. Quando o PC-ADM1 (192.168.10.11/24) faz ping para o PC-FIN1 (192.168.20.11/24), ele compara as máscaras e vê que o destino está em outra sub-rede. Então envia o pacote ao seu gateway padrão: 192.168.10.1, que é a interface eth0 do roteador R1. O R1 recebe o pacote e o encaminha pela interface eth1 (192.168.20.1/24) até o setor Financeiro.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-ADM1',
      destino: '192.168.20.11',
    },
    desafio:
      'Se apagarmos o gateway padrão (192.168.10.1) das configurações do PC-ADM1, ele ainda consegue dar ping no PC-FIN1 (192.168.20.11)? E conseguiria falar com outro computador da própria Administração (192.168.10.100)?',
    resposta:
      'Para o PC-FIN1 (192.168.20.11), o ping falha: o destino está fora da sub-rede e o PC-ADM1 não sabe para qual portaria mandar o pacote. Já para 192.168.10.100 funciona normalmente, porque ambos estão na mesma sub-rede (192.168.10.0/24) e não precisam do gateway.',
    noGoogleCloud:
      'Toda Subnet de uma VPC no Google Cloud já nasce com um gateway padrão virtual no primeiro endereço utilizável da faixa (por exemplo, 10.10.0.1 em 10.10.0.0/24). A VPC encaminha o tráfego automaticamente entre suas subnets e usa o Default Internet Gateway para alcançar a internet.',
  },
  {
    id: 'arp',
    numero: 3,
    titulo: 'ARP',
    analogia:
      'Imagine entrar em uma sala cheia procurando a "Maria" (o IP), mas sem saber qual é o rosto dela (o endereço MAC). Você pergunta em voz alta para toda a sala: "Quem é a Maria?". Só a Maria levanta a mão e responde. Você grava o rosto dela na memória para não precisar gritar novamente.',
    explicacao:
      'Dentro da rede local (Camada 2), cabos e switches entregam quadros usando o endereço MAC (o identificador físico da placa de rede, como 02:00:00:20:00:11), e não o IP. Antes de enviar o ping, o PC-FIN2 (192.168.20.12) precisa descobrir o MAC de 192.168.20.11. Ele envia uma pergunta ARP em broadcast (ff:ff:ff:ff:ff:ff) para toda a sub-rede. O PC-FIN1 responde com seu MAC, o PC-FIN2 guarda a informação na tabela ARP (cache) e só então envia o ping.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-FIN2',
      destino: '192.168.20.11',
    },
    desafio:
      'Se o PC-FIN2 (192.168.20.12) quiser dar ping no PC-ADM1 (192.168.10.11), que está em outra sub-rede, o ARP do PC-FIN2 pergunta pelo MAC de 192.168.10.11 ou pelo MAC de qual endereço IP?',
    resposta:
      'O ARP só funciona na rede local e não atravessa roteadores. Como 192.168.10.11 está em outra sub-rede, o PC-FIN2 usa o ARP para descobrir o MAC do seu gateway padrão (192.168.20.1, a porta eth1 do R1). O pacote mantém o IP de destino 192.168.10.11, mas o quadro vai endereçado ao MAC do roteador.',
    noGoogleCloud:
      'Na VPC do Google Cloud, a rede é definida por software (SDN) e não há switches físicos nem tempestades de broadcast ARP. Quando uma VM faz uma consulta ARP, a própria camada virtual da VPC intercepta e responde rapidamente sem inundar as outras máquinas virtuais.',
  },
  {
    id: 'switch-mac-broadcast',
    numero: 4,
    titulo: 'Switch aprendendo MACs (e broadcast)',
    analogia:
      'Pense em um porteiro recém-contratado. Chega uma encomenda para o "João" (MAC desconhecido), mas o porteiro ainda não sabe em qual apartamento ele mora — então interfonou para todos (inundação/broadcast). Quando o João responde do apartamento 2, o porteiro anota no caderno ("João = apto 2") e, nas próximas entregas, vai direto à porta certa.',
    explicacao:
      'O switch liga os equipamentos de uma mesma sub-rede (como o SW-FIN, com PC-FIN1 na porta 1, PC-FIN2 na porta 2 e R1 na porta 8) olhando apenas os endereços MAC. Sempre que um quadro chega, o switch lê o MAC de origem e anota em qual porta ele está na sua tabela MAC. Quando o destino é broadcast (ff:ff:ff:ff:ff:ff, como no ARP) ou desconhecido, o switch inunda todas as outras portas. Assim que o PC-FIN2 responde, o SW-FIN aprende a porta 2 e encaminha os próximos quadros diretamente entre as portas 1 e 2.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-FIN1',
      destino: '192.168.20.12',
    },
    desafio:
      'Quando o PC-FIN1 manda a pergunta ARP pelo SW-FIN, o roteador R1 (ligado na porta 8) também recebe esse quadro? E quando o ping sai logo depois, com a tabela MAC já preenchida, o R1 ainda recebe?',
    resposta:
      'Na pergunta ARP, sim: como o destino é broadcast (ff:ff:ff:ff:ff:ff), o SW-FIN envia cópias para a porta 2 (PC-FIN2) e para a porta 8 (R1), que descarta por não ser o IP dele. Quando o PC-FIN2 responde, o SW-FIN aprende que o MAC dele está na porta 2 — daí em diante, o ping vai só da porta 1 para a porta 2, sem passar pelo R1.',
    noGoogleCloud:
      'No Google Cloud não existem switches físicos para configurar nem broadcast Ethernet tradicional entre VMs. A rede virtual da VPC (Andromeda) conhece a localização de cada VM pelo plano de controle e entrega os pacotes diretamente ao destino, garantindo mais isolamento e desempenho.',
  },
  {
    id: 'roteamento-maior-prefixo-ttl',
    numero: 5,
    titulo: 'Roteamento por maior prefixo e TTL',
    analogia:
      'Pense em uma central dos Correios separando cartas por CEP: se há uma caixa para "Rua das Flores" e outra para "Resto do Brasil", a carta da Rua das Flores vai na caixa mais específica (maior prefixo). Além disso, cada central abate 1 de um contador de prazo (TTL): se a carta ficar rodando em círculos e o contador zerar, ela é descartada para não viajar para sempre.',
    explicacao:
      'Quando um pacote chega ao roteador R1, ele abre o quadro, olha o IP de destino e consulta sua tabela de rotas. Do PC-FIN1 (192.168.20.11) para o PC-ADM1 (192.168.10.11), duas rotas combinam: 192.168.10.0/24 (pela interface eth0) e a rota padrão 0.0.0.0/0 (pela wan0). O roteador sempre escolhe a mais específica — o maior prefixo (/24 ganha de /0) — e envia pela eth0. A cada salto por um roteador, o campo TTL (Time To Live, que costuma começar em 64) diminui em 1; se chegar a 0, o pacote morre para evitar loops infinitos.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-FIN1',
      destino: '192.168.10.11',
    },
    cenariosExtras: [
      { rotulo: 'E se o TTL começar em 1?', pedido: { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.10.11', ttl: 1 } },
    ],
    desafio:
      'Na tabela do R1 existe a rota padrão 0.0.0.0/0 (que casa com qualquer IP do mundo, saindo pela wan0) e a rota direta 192.168.10.0/24 (saindo pela eth0). Por que o ping para 192.168.10.11 não é mandado para a internet? E o que acontece com o TTL nesse salto?',
    resposta:
      'Porque o roteador usa a regra do maior prefixo: 192.168.10.0/24 fixa 24 bits do endereço, enquanto 0.0.0.0/0 fixa 0 bits. Como 24 é mais específico que 0, a rota da eth0 vence. Ao passar pelo R1, o TTL é decrementado em 1 (por exemplo, de 64 para 63).',
    noGoogleCloud:
      'As VPC Routes (rotas da VPC) no Google Cloud seguem exatamente a mesma regra de maior prefixo (longest prefix match). A VPC cria rotas automáticas para cada subnet e a rota padrão 0.0.0.0/0 para a internet; você também pode criar rotas estáticas personalizadas ou rotas dinâmicas com o Cloud Router (BGP).',
  },
  {
    id: 'dhcp-e-dns',
    numero: 6,
    titulo: 'DHCP e DNS',
    analogia:
      'O DHCP é a recepção de um hotel: você chega sem nada e ela entrega a chave do quarto (IP), o caminho da saída (gateway) e o ramal da telefonista (DNS). Já o DNS é a agenda do celular: você escolhe o nome ("web.escritorio.local" ou "exemplo.com") e ela devolve o número (IP) para a ligação acontecer.',
    explicacao:
      'Para evitar configurar IP à mão em cada computador, o PC-ADM2 liga sem endereço e usa o DHCP em 4 passos (DORA): Discover (pede um IP em broadcast), Offer (o R1 oferece um IP da faixa 192.168.10.100–150), Request (o PC aceita) e Ack (o R1 confirma junto com o gateway 192.168.10.1 e o servidor DNS 192.168.30.53). Depois, quando um PC acessa um nome, o DNS entra em ação: o SRV-DNS (192.168.30.53) resolve nomes internos como web.escritorio.local (192.168.30.10) e encaminha nomes externos como exemplo.com para o 8.8.8.8 (GOOGLE-DNS). Experimente também testar dns de PC-ADM1 para exemplo.com!',
    cenario: {
      tipo: 'dhcp',
      origem: 'PC-ADM2',
      destino: '',
    },
    cenariosExtras: [
      { rotulo: 'DNS: qual é o IP de exemplo.com?', pedido: { tipo: 'dns', origem: 'PC-ADM1', destino: 'exemplo.com' } },
    ],
    desafio:
      'Depois que o PC-ADM2 recebe via DHCP o IP, o gateway 192.168.10.1 e o DNS 192.168.30.53, o que acontece quando ele precisa descobrir o IP de exemplo.com, que não está cadastrado no SRV-DNS local?',
    resposta:
      'O PC-ADM2 pergunta primeiro ao DNS que recebeu do DHCP (SRV-DNS, 192.168.30.53). Como o SRV-DNS só tem o registro local de web.escritorio.local, ele encaminha a pergunta ao servidor externo configurado (8.8.8.8, o GOOGLE-DNS), recebe o IP 93.184.216.34 e devolve a resposta ao computador.',
    noGoogleCloud:
      'No Google Cloud, cada VM do Compute Engine recebe automaticamente seu IP privado, gateway e servidor DNS pelo DHCP interno da VPC (via servidor de metadados 169.254.169.254). Para resolver nomes internos (zonas privadas) e públicos, além de encaminhamento de consultas, você usa o Cloud DNS.',
  },
  {
    id: 'nat',
    numero: 7,
    titulo: 'NAT',
    analogia:
      'Imagine a central telefônica de um escritório: há vários ramais internos, mas apenas um número de telefone fixo para a rua. Quando o ramal 11 liga para fora, a central usa o número público da empresa e anota na planilha qual ramal ligou. Quando a resposta volta para o número público, a central olha a planilha e transfere para o ramal 11.',
    explicacao:
      'Os IPs do escritório (192.168.x.x) são privados: funcionam só dentro da rede local e não podem circular na internet. Quando o PC-ADM1 (192.168.10.11) faz ping para 8.8.8.8, o roteador R1 aplica NAT (Network Address Translation): na saída pela wan0, troca o IP privado pelo IP público 203.0.113.2 e registra a tradução na tabela NAT. Quando a resposta do 8.8.8.8 volta para 203.0.113.2, o R1 consulta a tabela e traduz o destino de volta para 192.168.10.11.',
    cenario: {
      tipo: 'ping',
      origem: 'PC-ADM1',
      destino: '8.8.8.8',
    },
    cenariosExtras: [
      { rotulo: 'Da internet para dentro (encaminhamento de porta)', pedido: { tipo: 'https', origem: 'GOOGLE-DNS', destino: '203.0.113.2' } },
    ],
    desafio:
      'Quando o ping do PC-ADM1 (192.168.10.11) chega ao servidor 8.8.8.8 (GOOGLE-DNS), qual IP de origem aparece no pacote? E como o R1 sabe devolver a resposta para o PC-ADM1 e não para o PC-FIN1?',
    resposta:
      'O 8.8.8.8 enxerga o IP público da interface wan0 do roteador R1 (203.0.113.2), nunca o IP privado 192.168.10.11. O R1 sabe devolver ao PC-ADM1 porque salvou o mapeamento daquela comunicação na sua tabela NAT e faz a tradução inversa na volta.',
    noGoogleCloud:
      'A boa prática no Google Cloud é criar VMs sem IP externo (apenas IP privado) e ativar o Cloud NAT. Ele traduz o tráfego de saída para a internet — permitindo baixar atualizações ou chamar APIs externas — sem expor suas VMs a conexões iniciadas de fora.',
  },
  {
    id: 'firewall-e-portas',
    numero: 8,
    titulo: 'Firewall e portas',
    analogia:
      'O firewall é o segurança da portaria que checa duas coisas: quem está chegando (IP de origem) e qual sala quer visitar (a porta do serviço). Um funcionário do Financeiro pode entrar para ver o site interno na sala 443 (HTTPS), mas é barrado na porta da sala de administração 22 (SSH).',
    explicacao:
      'Um mesmo servidor (como o SRV-WEB, 192.168.30.10) oferece vários serviços diferentes usando portas: HTTPS na porta TCP 443 e SSH (acesso administrativo) na porta TCP 22. O firewall do roteador R1 analisa cada pacote que cruza as redes e decide permitir ou bloquear conforme suas regras. No escritório, há uma regra bloqueando o Financeiro (192.168.20.0/24) de acessar TCP porta 22 na rede de Servidores (192.168.30.0/24), por isso o SSH do PC-FIN1 é barrado logo no R1.',
    cenario: {
      tipo: 'ssh',
      origem: 'PC-FIN1',
      destino: '192.168.30.10',
      porta: 22,
    },
    desafio:
      'O PC-FIN1 (192.168.20.11) foi bloqueado ao tentar SSH (porta 22) no SRV-WEB (192.168.30.10). O que acontece se o mesmo PC-FIN1 tentar acessar https em web.escritorio.local (porta 443)? E se o PC-ADM1 (192.168.10.11) tentar SSH no SRV-WEB?',
    resposta:
      'O HTTPS (porta 443) do PC-FIN1 é permitido, porque a regra de bloqueio só vale para a porta 22 (e a política padrão interna do R1 é permitir). O SSH do PC-ADM1 também é permitido, pois a regra restringe apenas a origem 192.168.20.0/24 (Financeiro), não a 192.168.10.0/24 (Administração).',
    noGoogleCloud:
      'No Google Cloud, o controle é feito com VPC Firewall Rules e Cloud Next Generation Firewall (NGFW), usando regras de entrada (ingress) e saída (egress) por prioridade, IP, tag de rede ou service account. Por padrão, toda VPC bloqueia toda entrada (deny all ingress) e permite saídas (allow all egress), liberando só as portas necessárias (como TCP 443, ou SSH seguro via IAP).',
  },
];
