// As lições precisam rodar no motor real, com o resultado que o texto promete.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simular } from '../src/engine/index.js';
import { licoes } from '../src/licoes/licoes.js';

const topo = JSON.parse(readFileSync(new URL('../topologias/escritorio.json', import.meta.url), 'utf8'));
const extra = (id, i = 0) => licoes.find((l) => l.id === id).cenariosExtras[i].pedido;

test('são 8 lições, com todos os campos de texto preenchidos', () => {
  assert.deepEqual(licoes.map((l) => l.numero), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const l of licoes) {
    for (const c of ['id', 'titulo', 'analogia', 'explicacao', 'desafio', 'resposta', 'noGoogleCloud']) {
      assert.ok(typeof l[c] === 'string' && l[c].trim(), `lição ${l.numero}: falta ${c}`);
    }
  }
});

for (const l of licoes) {
  test(`cenário da lição ${l.numero} (${l.titulo})`, () => {
    const r = simular(topo, l.cenario);
    assert.equal(r.ok, l.id !== 'firewall-e-portas', r.resumo); // só a do firewall termina bloqueada
    assert.ok(r.passos.length > 1);
  });
}

test('cenário extra de TTL: o pacote morre no R1', () => {
  const r = simular(topo, extra('roteamento-maior-prefixo-ttl'));
  assert.equal(r.ok, false);
  assert.equal(r.passos.find((p) => p.evento === 'ttl-expirou')?.dispositivo, 'R1');
});

test('cenário extra de DNS: o DNS local encaminha a pergunta', () => {
  const r = simular(topo, extra('dhcp-e-dns'));
  assert.ok(r.ok && r.passos.some((p) => p.evento === 'dns-encaminha'));
});

test('cenário extra de NAT: encaminhamento de porta leva ao SRV-WEB', () => {
  const r = simular(topo, extra('nat'));
  assert.ok(r.ok && r.passos.some((p) => p.evento === 'nat-encaminha-porta'));
  assert.ok(r.passos.some((p) => p.evento === 'entregue' && p.dispositivo === 'SRV-WEB'));
});
