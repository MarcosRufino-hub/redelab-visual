// Cenários do fim do AGENTS.md, rodando a topologia do escritório.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simular } from '../src/engine/index.js';
import { EVENTOS } from '../src/contrato/contrato.js';

const topo = () => JSON.parse(readFileSync(new URL('../topologias/escritorio.json', import.meta.url), 'utf8'));
const eventos = (r) => r.passos.map((p) => p.evento);
const passosDe = (r, ev) => r.passos.filter((p) => p.evento === ev);
const tem = (r, ev) => r.passos.some((p) => p.evento === ev);

/** Confere o formato do contrato em todos os passos. */
function conferirContrato(r) {
  assert.equal(typeof r.ok, 'boolean');
  assert.equal(typeof r.resumo, 'string');
  assert.ok(r.resumo.length > 0);
  assert.ok(Array.isArray(r.passos) && r.passos.length > 0);
  const ids = new Set(topo().dispositivos.map((d) => d.id));
  r.passos.forEach((p, i) => {
    assert.equal(p.n, i + 1, 'passos numerados 1, 2, 3…');
    assert.ok(ids.has(p.dispositivo), `dispositivo ${p.dispositivo} existe`);
    assert.ok([1, 2, 3, 4, 7].includes(p.camada), `camada ${p.camada}`);
    assert.ok(EVENTOS.includes(p.evento), `evento ${p.evento} está no contrato`);
    assert.equal(typeof p.explicacao, 'string');
    assert.ok(p.explicacao.length > 0);
    if (p.de || p.para) {
      assert.ok(ids.has(p.de) && ids.has(p.para), `de/para válidos no passo ${p.n}`);
    }
    if (p.destaque) assert.ok(['ok', 'aviso', 'erro'].includes(p.destaque));
    if (p.tabela) assert.ok(typeof p.tabela.nome === 'string' && Array.isArray(p.tabela.linhas));
    if (p.pacote) {
      for (const k of Object.keys(p.pacote)) {
        assert.ok(['srcMAC', 'dstMAC', 'srcIP', 'dstIP', 'protocolo', 'srcPorta', 'dstPorta', 'ttl'].includes(k), `campo ${k}`);
      }
    }
  });
  assert.equal(r.passos[0].evento, 'inicio');
  assert.equal(r.passos.at(-1).evento, 'fim');
}

test('ping PC-FIN1 → 192.168.20.12: mesma sub-rede, não passa pelo roteador', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.12' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  assert.ok(!r.passos.some((p) => p.dispositivo === 'R1' || p.para === 'R1'), 'nenhum passo no R1');
  assert.ok(!tem(r, 'roteador-recebe'));
  assert.match(passosDe(r, 'decide-local-ou-gateway')[0].explicacao, /mesma sub-rede/);
  // ARP: broadcast, o switch inunda, PC-FIN2 responde
  assert.ok(tem(r, 'arp-pergunta') && tem(r, 'arp-resposta') && tem(r, 'switch-inunda'));
  const arpPerg = passosDe(r, 'arp-pergunta')[0];
  assert.equal(arpPerg.pacote.dstMAC, 'ff:ff:ff:ff:ff:ff');
  // Switch aprende os dois MACs nas portas certas
  const tabMac = passosDe(r, 'switch-aprende-mac').at(-1).tabela.linhas;
  assert.deepEqual(tabMac, [{ mac: '02:00:00:20:00:11', porta: 1 }, { mac: '02:00:00:20:00:12', porta: 2 }]);
  // Na volta o PC-FIN2 já sabe o MAC (aprendeu com a pergunta ARP)
  const cache = passosDe(r, 'arp-cache');
  assert.equal(cache.length, 1);
  assert.equal(cache[0].dispositivo, 'PC-FIN2');
  const entregues = passosDe(r, 'entregue').map((p) => p.dispositivo);
  assert.deepEqual(entregues, ['PC-FIN2', 'PC-FIN1']);
  // Depois de aprender, o switch encaminha (não inunda) o ping
  const pingQuadro = r.passos.findIndex((p) => p.evento === 'enviar-quadro' && p.pacote?.protocolo === 'icmp');
  assert.equal(r.passos[pingQuadro + 1].evento, 'switch-encaminha');
  // Sem roteador, o TTL não muda
  assert.equal(passosDe(r, 'entregue')[0].pacote.ttl, 64);
});

test('ping PC-ADM1 → 192.168.20.11: outra sub-rede, passa pelo R1', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-ADM1', destino: '192.168.20.11' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  assert.match(passosDe(r, 'decide-local-ou-gateway')[0].explicacao, /gateway 192\.168\.10\.1/);
  // O PC pergunta o MAC do gateway, não do destino
  assert.equal(passosDe(r, 'arp-pergunta')[0].pacote.dstIP, '192.168.10.1');
  assert.ok(passosDe(r, 'roteador-recebe').every((p) => p.dispositivo === 'R1'));
  assert.equal(passosDe(r, 'roteador-recebe').length, 2, 'ida e volta');
  // Rota escolhida: rede conectada 192.168.20.0/24
  const rota = passosDe(r, 'roteador-consulta-rota')[0];
  const escolhida = rota.tabela.linhas.find((l) => l.escolhida);
  assert.equal(escolhida.destino, '192.168.20.0/24');
  assert.equal(escolhida.interface, 'eth1');
  // TTL: 64 → 63 ao passar pelo R1
  const entregue = passosDe(r, 'entregue')[0];
  assert.equal(entregue.dispositivo, 'PC-FIN1');
  assert.equal(entregue.pacote.ttl, 63);
  assert.ok(tem(r, 'ttl-decrementa'));
  // O quadro chega ao destino com o MAC de origem do roteador (MAC muda a cada salto, IP não)
  assert.equal(entregue.pacote.srcMAC, '02:00:00:20:00:01');
  assert.equal(entregue.pacote.srcIP, '192.168.10.11');
  assert.ok(!tem(r, 'nat-traduz-saida'), 'sem NAT entre redes internas');
});

test('ssh PC-FIN1 → 192.168.30.10: bloqueado pelo firewall', () => {
  const r = simular(topo(), { tipo: 'ssh', origem: 'PC-FIN1', destino: '192.168.30.10' });
  conferirContrato(r);
  assert.equal(r.ok, false);
  assert.equal(r.erro, undefined, 'erro só para topologia inválida');
  const bloq = passosDe(r, 'firewall-bloqueia');
  assert.equal(bloq.length, 1);
  assert.equal(bloq[0].dispositivo, 'R1');
  assert.equal(bloq[0].destaque, 'erro');
  assert.match(bloq[0].explicacao, /Financeiro não acessa SSH/);
  assert.equal(bloq[0].pacote.dstPorta, 22);
  assert.ok(bloq[0].tabela.linhas.find((l) => l.casou).n === 1);
  assert.ok(!r.passos.some((p) => p.dispositivo === 'SRV-WEB'), 'o SYN nunca chega ao servidor');
  assert.match(r.resumo, /firewall/);
});

test('https PC-FIN1 → web.escritorio.local: DNS local + roteamento, permitido', () => {
  const r = simular(topo(), { tipo: 'https', origem: 'PC-FIN1', destino: 'web.escritorio.local' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  const ev = eventos(r);
  // Primeiro o DNS, depois o TCP
  assert.ok(ev.indexOf('dns-pergunta') < ev.indexOf('tcp-syn'));
  const respDns = passosDe(r, 'dns-resposta');
  assert.equal(respDns[0].dispositivo, 'SRV-DNS');
  assert.match(respDns.at(-1).explicacao, /192\.168\.30\.10/);
  assert.ok(!tem(r, 'dns-encaminha'), 'nome local: não pergunta ao 8.8.8.8');
  // Aperto de mão completo na porta 443
  const syn = passosDe(r, 'tcp-syn')[0];
  assert.equal(syn.pacote.dstIP, '192.168.30.10');
  assert.equal(syn.pacote.dstPorta, 443);
  assert.ok(tem(r, 'tcp-syn-ack') && tem(r, 'tcp-ack'));
  assert.ok(!tem(r, 'firewall-bloqueia'));
  assert.ok(passosDe(r, 'firewall-permite').length >= 2);
  assert.ok(passosDe(r, 'entregue').some((p) => p.dispositivo === 'SRV-WEB'));
  assert.ok(tem(r, 'roteador-recebe'));
});

test('ping PC-ADM1 → 8.8.8.8: NAT na saída e na volta', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-ADM1', destino: '8.8.8.8' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  const rota = passosDe(r, 'roteador-consulta-rota')[0];
  assert.equal(rota.tabela.linhas.find((l) => l.escolhida).destino, '0.0.0.0/0');
  const saida = passosDe(r, 'nat-traduz-saida');
  assert.equal(saida.length, 1);
  assert.equal(saida[0].pacote.srcIP, '203.0.113.2');
  assert.equal(saida[0].tabela.linhas[0].interno.split(':')[0], '192.168.10.11');
  // O 8.8.8.8 só vê o IP público
  const chegou = passosDe(r, 'entregue')[0];
  assert.equal(chegou.dispositivo, 'GOOGLE-DNS');
  assert.equal(chegou.pacote.srcIP, '203.0.113.2');
  // Volta: o roteador desfaz a troca
  const volta = passosDe(r, 'nat-traduz-volta');
  assert.equal(volta.length, 1);
  assert.equal(volta[0].pacote.dstIP, '192.168.10.11');
  // Firewall com estado: a resposta da internet entra porque é de uma conversa já aberta
  const ev = eventos(r);
  assert.ok(ev.indexOf('nat-traduz-volta') < ev.lastIndexOf('firewall-permite'));
  assert.ok(!tem(r, 'firewall-bloqueia'));
  const fim = passosDe(r, 'entregue').at(-1);
  assert.equal(fim.dispositivo, 'PC-ADM1');
  assert.equal(fim.pacote.srcIP, '8.8.8.8');
});

test('dns PC-ADM1 → exemplo.com: DNS local encaminha ao 8.8.8.8', () => {
  const r = simular(topo(), { tipo: 'dns', origem: 'PC-ADM1', destino: 'exemplo.com' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  const enc = passosDe(r, 'dns-encaminha');
  assert.equal(enc.length, 1);
  assert.equal(enc[0].dispositivo, 'SRV-DNS');
  assert.equal(enc[0].pacote.dstIP, '8.8.8.8');
  assert.equal(enc[0].pacote.dstPorta, 53);
  assert.ok(passosDe(r, 'dns-resposta').some((p) => p.dispositivo === 'GOOGLE-DNS'));
  // A pergunta encaminhada sai com NAT e volta com NAT
  assert.equal(passosDe(r, 'nat-traduz-saida')[0].tabela.linhas[0].interno.split(':')[0], '192.168.30.53');
  assert.ok(tem(r, 'nat-traduz-volta'));
  const ultima = passosDe(r, 'dns-resposta').at(-1);
  assert.equal(ultima.dispositivo, 'PC-ADM1');
  assert.match(ultima.explicacao, /93\.184\.216\.34/);
  assert.match(r.resumo, /93\.184\.216\.34/);
  assert.ok(!tem(r, 'tcp-syn') && !tem(r, 'icmp-echo-request'), 'só a consulta');
});

test('dhcp PC-ADM2: ganha IP da faixa 192.168.10.100–150', () => {
  const r = simular(topo(), { tipo: 'dhcp', origem: 'PC-ADM2' });
  conferirContrato(r);
  assert.equal(r.ok, true);
  assert.deepEqual(eventos(r).filter((e) => e.startsWith('dhcp-')),
    ['dhcp-discover', 'dhcp-offer', 'dhcp-request', 'dhcp-ack', 'dhcp-ack']);
  assert.equal(passosDe(r, 'dhcp-discover')[0].pacote.dstMAC, 'ff:ff:ff:ff:ff:ff');
  assert.equal(passosDe(r, 'dhcp-offer')[0].dispositivo, 'R1');
  const conf = passosDe(r, 'dhcp-ack').at(-1).tabela.linhas[0];
  const ultimo = Number(conf.ip.split('.')[3]);
  assert.ok(conf.ip.startsWith('192.168.10.') && ultimo >= 100 && ultimo <= 150, `IP ${conf.ip} na faixa`);
  assert.equal(conf.gateway, '192.168.10.1');
  assert.equal(conf.dns, '192.168.30.53');
  assert.equal(conf.mascara, '255.255.255.0');
  assert.match(r.resumo, /192\.168\.10\.1\d\d/);
});
