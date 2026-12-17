import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipParaNum, numParaIp, lerCidr, naRede, mascaraTexto, lerFaixa } from '../src/engine/ip.js';

test('converte IP em número e volta', () => {
  assert.equal(ipParaNum('192.168.10.11'), 0xc0a80a0b);
  assert.equal(numParaIp(0xc0a80a0b), '192.168.10.11');
  assert.equal(ipParaNum('255.255.255.255'), 0xffffffff);
  assert.equal(ipParaNum('256.1.1.1'), null);
  assert.equal(ipParaNum('1.2.3'), null);
  assert.equal(ipParaNum('a.b.c.d'), null);
});

test('lê CIDR e calcula a rede', () => {
  const c = lerCidr('192.168.10.11/24');
  assert.equal(c.ip, '192.168.10.11');
  assert.equal(c.prefixo, 24);
  assert.equal(c.mascara, '255.255.255.0');
  assert.equal(c.cidrRede, '192.168.10.0/24');
  assert.equal(lerCidr('8.8.8.8').prefixo, 32);
  assert.equal(lerCidr('0.0.0.0/0').mascara, '0.0.0.0');
  assert.equal(lerCidr('10.0.0.0/33'), null);
  assert.equal(mascaraTexto(30), '255.255.255.252');
});

test('verifica se o IP está na rede', () => {
  assert.ok(naRede('192.168.20.12', '192.168.20.0/24'));
  assert.ok(!naRede('192.168.30.10', '192.168.20.0/24'));
  assert.ok(naRede('8.8.8.8', '0.0.0.0/0'));
  assert.ok(naRede('203.0.113.1', '203.0.113.2/30'));
  assert.ok(!naRede('203.0.113.5', '203.0.113.2/30'));
});

test('lê faixa de DHCP', () => {
  const f = lerFaixa('192.168.10.100-192.168.10.150');
  assert.equal(numParaIp(f.inicio), '192.168.10.100');
  assert.equal(f.fim - f.inicio, 50);
  assert.equal(lerFaixa('x-y'), null);
});
