import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarTopologia } from '../src/engine/topologia.js';

const carregar = () => JSON.parse(readFileSync(new URL('../topologias/escritorio.json', import.meta.url), 'utf8'));

test('a topologia do escritório é válida', () => {
  assert.deepEqual(validarTopologia(carregar()), []);
});

test('acusa estrutura ausente', () => {
  assert.equal(validarTopologia(null).length, 1);
  assert.match(validarTopologia({ links: [] })[0], /dispositivos/);
  assert.match(validarTopologia({ dispositivos: [] })[0], /links/);
});

test('acusa id, IP e MAC repetidos', () => {
  const t = carregar();
  const copia = structuredClone(t.dispositivos[0]);
  t.dispositivos.push(copia);
  const erros = validarTopologia(t).join('\n');
  assert.match(erros, /id "PC-ADM1" aparece duas vezes/);
  assert.match(erros, /MAC .* repetido/);
  assert.match(erros, /IP 192\.168\.10\.11 repetido/);
});

test('acusa IP inválido e tipo desconhecido', () => {
  const t = carregar();
  t.dispositivos[0].interfaces[0].ip = '192.168.10.300/24';
  t.dispositivos[2].tipo = 'torradeira';
  const erros = validarTopologia(t).join('\n');
  assert.match(erros, /IP "192\.168\.10\.300\/24" inválido/);
  assert.match(erros, /tipo "torradeira" desconhecido/);
});

test('acusa link para dispositivo, porta ou interface inexistente', () => {
  const t = carregar();
  t.links.push({ a: 'PC-XYZ:eth0', b: 'SW-ADM:3' });
  t.links.push({ a: 'PC-FIN1:eth9', b: 'SW-FIN:99' });
  const erros = validarTopologia(t).join('\n');
  assert.match(erros, /"PC-XYZ" não existe/);
  assert.match(erros, /PC-FIN1 não tem a interface eth9/);
  assert.match(erros, /SW-FIN não tem a porta 99/);
});

test('acusa porta com dois cabos', () => {
  const t = carregar();
  t.links.push({ a: 'PC-ADM1:eth0', b: 'SW-ADM:5' });
  assert.match(validarTopologia(t).join('\n'), /PC-ADM1:eth0 está em dois links/);
});

test('acusa rota e firewall mal escritos', () => {
  const t = carregar();
  const r1 = t.dispositivos.find((d) => d.id === 'R1');
  r1.rotas.push({ destino: '10.0.0.0', interface: 'eth7' });
  r1.firewall.regras.push({ acao: 'talvez' });
  const erros = validarTopologia(t).join('\n');
  assert.match(erros, /rota com destino "10\.0\.0\.0" inválido/);
  assert.match(erros, /interface eth7, que não existe/);
  assert.match(erros, /acao "talvez" inválida/);
});
