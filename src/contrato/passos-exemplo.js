// Resultado FALSO de simular(), só para a UI trabalhar antes do motor ficar pronto.
// Cenário: PC-ADM1 faz ping em 8.8.8.8 (caminho de ida resumido).
// A UI troca este import pelo motor real quando src/engine/index.js existir.

export function simularFalso(_topologia, pedido) {
  return {
    ok: true,
    resumo: `Ping de ${pedido.origem} para ${pedido.destino} chegou (resultado de exemplo).`,
    passos: [
      { n: 1, dispositivo: 'PC-ADM1', camada: 3, evento: 'decide-local-ou-gateway',
        explicacao: '8.8.8.8 não está em 192.168.10.0/24, então o PC manda para o gateway 192.168.10.1.' },
      { n: 2, dispositivo: 'PC-ADM1', de: 'PC-ADM1', para: 'SW-ADM', camada: 2, evento: 'arp-pergunta',
        explicacao: 'Quem tem 192.168.10.1? O PC grita para todo mundo (broadcast) para descobrir o MAC do gateway.',
        pacote: { srcMAC: '02:00:00:10:00:11', dstMAC: 'ff:ff:ff:ff:ff:ff' } },
      { n: 3, dispositivo: 'SW-ADM', camada: 2, evento: 'switch-aprende-mac',
        explicacao: 'O switch anota: o MAC 02:00:00:10:00:11 está na porta 1.',
        tabela: { nome: 'Tabela MAC do SW-ADM', linhas: [{ mac: '02:00:00:10:00:11', porta: 1 }] } },
      { n: 4, dispositivo: 'R1', de: 'SW-ADM', para: 'R1', camada: 3, evento: 'roteador-consulta-rota',
        explicacao: 'Nenhuma rota mais específica serve; vale a rota padrão 0.0.0.0/0 pela wan0.',
        pacote: { srcIP: '192.168.10.11', dstIP: '8.8.8.8', protocolo: 'icmp', ttl: 63 } },
      { n: 5, dispositivo: 'R1', camada: 3, evento: 'nat-traduz-saida', destaque: 'aviso',
        explicacao: 'O IP privado 192.168.10.11 não anda na internet: o roteador troca pelo IP público 203.0.113.2.',
        pacote: { srcIP: '203.0.113.2', dstIP: '8.8.8.8', protocolo: 'icmp', ttl: 63 } },
      { n: 6, dispositivo: 'GOOGLE-DNS', de: 'ISP', para: 'GOOGLE-DNS', camada: 3, evento: 'entregue', destaque: 'ok',
        explicacao: 'O ping chegou ao 8.8.8.8, que responde com um echo reply.' },
    ],
  };
}
