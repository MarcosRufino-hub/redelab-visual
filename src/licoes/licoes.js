/**
 * Lições guiadas do RedeLab Visual (pt-BR, para iniciantes).
 * Cada lição traz um cenário válido para simular(topologia, pedido)
 * usando os dispositivos de topologias/escritorio.json.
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
];
