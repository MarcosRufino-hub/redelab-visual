// Casos além dos cenários principais: encaminhamento de porta, TTL, porta fechada,
// maior prefixo, DHCP automático e entradas inválidas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simular } from '../src/engine/index.js';

const topo = () => JSON.parse(readFileSync(new URL('../topologias/escritorio.json', import.meta.url), 'utf8'));
const passosDe = (r, ev) => r.passos.filter((p) => p.evento === ev);
const tem = (r, ev) => r.passos.some((p) => p.evento === ev);

test('NAT: encaminhamento de porta leva HTTPS da internet ao servidor web', () => {
  const r = simular(topo(), { tipo: 'https', origem: 'GOOGLE-DNS', destino: '203.0.113.2' });
  assert.equal(r.ok, true);
  const enc = passosDe(r, 'nat-encaminha-porta');
  assert.equal(enc.length, 1);
  assert.equal(enc[0].pacote.dstIP, '192.168.30.10');
  assert.equal(enc[0].pacote.dstPorta, 443);
  // Regra 2 do firewall libera a entrada
  const fw = passosDe(r, 'firewall-permite')[0];
  assert.equal(fw.tabela.linhas.find((l) => l.casou).n, 2);
  assert.ok(passosDe(r, 'entregue').some((p) => p.dispositivo === 'SRV-WEB'));
  // Na volta, a origem vira o IP público de novo
  const saida = passosDe(r, 'nat-traduz-saida')[0];
  assert.equal(saida.pacote.srcIP, '203.0.113.2');
  assert.equal(saida.pacote.srcPorta, 443);
});

test('firewall: conexão nova vinda da internet em outra porta é bloqueada', () => {
  const r = simular(topo(), { tipo: 'ssh', origem: 'GOOGLE-DNS', destino: '203.0.113.2' });
  assert.equal(r.ok, false);
  const b = passosDe(r, 'firewall-bloqueia')[0];
  assert.equal(b.tabela.linhas.find((l) => l.casou).n, 3);
});

test('TTL: com ttl 1 o pacote morre no primeiro roteador', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-ADM1', destino: '192.168.20.11', ttl: 1 });
  assert.equal(r.ok, false);
  const exp = passosDe(r, 'ttl-expirou');
  assert.equal(exp.length, 1);
  assert.equal(exp[0].dispositivo, 'R1');
  assert.match(r.resumo, /TTL/);
  assert.ok(!r.passos.some((p) => p.dispositivo === 'PC-FIN1' && p.evento === 'entregue'));
});

test('TCP: porta sem serviço responde RST', () => {
  const r = simular(topo(), { tipo: 'http', origem: 'PC-FIN1', destino: '192.168.30.10' });
  assert.equal(r.ok, false);
  assert.ok(tem(r, 'tcp-rst'));
  assert.ok(!tem(r, 'tcp-syn-ack'));
  assert.equal(passosDe(r, 'tcp-syn')[0].pacote.dstPorta, 80);
});

test('porta personalizada no pedido', () => {
  const r = simular(topo(), { tipo: 'http', origem: 'PC-ADM1', destino: '192.168.30.10', porta: 443 });
  assert.equal(r.ok, true);
  assert.equal(passosDe(r, 'tcp-syn')[0].pacote.dstPorta, 443);
});

test('roteamento: vence a rota de maior prefixo', () => {
  const t = topo();
  const r1 = t.dispositivos.find((d) => d.id === 'R1');
  // Rota mais específica que a padrão, mas pelo mesmo provedor
  r1.rotas.push({ destino: '8.8.8.0/24', via: '203.0.113.1', interface: 'wan0' });
  const r = simular(t, { tipo: 'ping', origem: 'PC-ADM1', destino: '8.8.8.8' });
  assert.equal(r.ok, true);
  const linhas = passosDe(r, 'roteador-consulta-rota')[0].tabela.linhas;
  assert.equal(linhas.find((l) => l.escolhida).destino, '8.8.8.0/24');
  assert.equal(linhas.filter((l) => l.escolhida).length, 1);
});

test('roteamento: sem rota, o roteador descarta', () => {
  const t = topo();
  t.dispositivos.find((d) => d.id === 'R1').rotas = [];
  const r = simular(t, { tipo: 'ping', origem: 'PC-ADM1', destino: '8.8.8.8' });
  assert.equal(r.ok, false);
  assert.equal(passosDe(r, 'roteador-consulta-rota').at(-1).destaque, 'erro');
});

test('PC configurado por DHCP pede IP antes do ping', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-ADM2', destino: '192.168.10.11' });
  assert.equal(r.ok, true);
  const ev = r.passos.map((p) => p.evento);
  assert.ok(ev.indexOf('dhcp-ack') < ev.indexOf('icmp-echo-request'));
  assert.equal(passosDe(r, 'icmp-echo-request')[0].pacote.srcIP, '192.168.10.100');
});

test('DHCP pula IPs já usados', () => {
  const t = topo();
  t.dispositivos.find((d) => d.id === 'PC-ADM1').interfaces[0].ip = '192.168.10.100/24';
  const r = simular(t, { tipo: 'dhcp', origem: 'PC-ADM2' });
  assert.equal(passosDe(r, 'dhcp-ack').at(-1).tabela.linhas[0].ip, '192.168.10.101');
});

test('DHCP em PC com IP fixo não acontece', () => {
  const r = simular(topo(), { tipo: 'dhcp', origem: 'PC-ADM1' });
  assert.equal(r.ok, false);
});

test('ping para IP que não existe: ARP sem resposta', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.99' });
  assert.equal(r.ok, false);
  assert.equal(passosDe(r, 'arp-pergunta').at(-1).destaque, 'erro');
});

test('ping ao próprio roteador', () => {
  const r = simular(topo(), { tipo: 'ping', origem: 'PC-ADM1', destino: '192.168.10.1' });
  assert.equal(r.ok, true);
  assert.equal(passosDe(r, 'entregue')[0].dispositivo, 'R1');
});

test('DNS: nome que ninguém conhece', () => {
  const r = simular(topo(), { tipo: 'dns', origem: 'PC-ADM1', destino: 'nao-existe.exemplo' });
  assert.equal(r.ok, false);
  assert.ok(tem(r, 'dns-encaminha'));
});

test('cada simulação começa do zero (sem tabelas de antes)', () => {
  const t = topo();
  simular(t, { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.12' });
  const r = simular(t, { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.12' });
  assert.ok(tem(r, 'arp-pergunta'));
  assert.deepEqual(r, simular(t, { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.12' }));
});

test('topologia inválida devolve erro', () => {
  const t = topo();
  t.links.push({ a: 'PC-ADM1:eth0', b: 'NAO-EXISTE:1' });
  const r = simular(t, { tipo: 'ping', origem: 'PC-ADM1', destino: '8.8.8.8' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.passos, []);
  assert.match(r.erro, /NAO-EXISTE/);
});

test('pedido inválido: ok=false com explicação, sem erro de topologia', () => {
  for (const pedido of [
    null,
    { tipo: 'telnet', origem: 'PC-ADM1', destino: '8.8.8.8' },
    { tipo: 'ping', origem: 'PC-XYZ', destino: '8.8.8.8' },
    { tipo: 'ping', origem: 'SW-ADM', destino: '8.8.8.8' },
    { tipo: 'ping', origem: 'PC-ADM1' },
    { tipo: 'ping', origem: 'PC-ADM1', destino: '8.8.8.8', ttl: 0 },
  ]) {
    const r = simular(topo(), pedido);
    assert.equal(r.ok, false);
    assert.equal(r.erro, undefined);
    assert.ok(r.resumo.length > 0);
  }
});

test('cabo solto: PC sem link não consegue enviar', () => {
  const t = topo();
  t.links = t.links.filter((l) => l.a !== 'PC-FIN1:eth0');
  const r = simular(t, { tipo: 'ping', origem: 'PC-FIN1', destino: '192.168.20.12' });
  assert.equal(r.ok, false);
  assert.match(r.resumo, /cabo/);
});
