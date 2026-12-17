// Validação da topologia e um "índice" para o motor achar as coisas rápido.
// O formato é o de topologias/escritorio.json (não renomeie campos).

import { ehIp, lerCidr, lerFaixa } from './ip.js';

export const TIPOS = ['pc', 'servidor', 'servidor-internet', 'switch', 'roteador', 'nuvem'];
const MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

/** Devolve a lista de problemas (vazia = topologia válida). */
export function validarTopologia(topo) {
  const erros = [];
  if (!topo || typeof topo !== 'object') return ['A topologia precisa ser um objeto.'];
  if (!Array.isArray(topo.dispositivos)) return ['Falta a lista "dispositivos".'];
  if (!Array.isArray(topo.links)) return ['Falta a lista "links".'];

  const porId = new Map();
  const macs = new Map();
  const ips = new Map();

  for (const d of topo.dispositivos) {
    if (!d || typeof d.id !== 'string' || !d.id) { erros.push('Há um dispositivo sem "id".'); continue; }
    if (porId.has(d.id)) erros.push(`O id "${d.id}" aparece duas vezes.`);
    porId.set(d.id, d);
    if (!TIPOS.includes(d.tipo)) erros.push(`${d.id}: tipo "${d.tipo}" desconhecido (use ${TIPOS.join(', ')}).`);

    if (d.tipo === 'switch') {
      if (!Number.isInteger(d.portas) || d.portas < 1) erros.push(`${d.id}: switch precisa de "portas" (número inteiro > 0).`);
      continue;
    }

    const ifs = d.interfaces;
    if (!Array.isArray(ifs) || ifs.length === 0) { erros.push(`${d.id}: precisa de pelo menos uma interface.`); continue; }
    const nomes = new Set();
    for (const i of ifs) {
      if (!i || !i.nome) { erros.push(`${d.id}: interface sem "nome".`); continue; }
      if (nomes.has(i.nome)) erros.push(`${d.id}: interface "${i.nome}" repetida.`);
      nomes.add(i.nome);
      if (!MAC_RE.test(i.mac || '')) erros.push(`${d.id}:${i.nome}: MAC "${i.mac}" inválido.`);
      else {
        const m = i.mac.toLowerCase();
        if (macs.has(m)) erros.push(`MAC ${i.mac} repetido em ${macs.get(m)} e ${d.id}.`);
        macs.set(m, d.id);
      }
      if (i.ip === 'dhcp') {
        if (d.tipo !== 'pc' && d.tipo !== 'servidor') erros.push(`${d.id}:${i.nome}: só PCs e servidores usam DHCP.`);
      } else {
        const c = lerCidr(i.ip);
        if (!c || !String(i.ip).includes('/')) erros.push(`${d.id}:${i.nome}: IP "${i.ip}" inválido (use o formato 192.168.1.10/24 ou "dhcp").`);
        else {
          if (ips.has(c.ip)) erros.push(`IP ${c.ip} repetido em ${ips.get(c.ip)} e ${d.id}.`);
          ips.set(c.ip, d.id);
        }
      }
    }
    for (const campo of ['gateway', 'dns']) {
      const v = d[campo];
      if (v !== undefined && v !== 'dhcp' && !ehIp(v)) erros.push(`${d.id}: ${campo} "${v}" não é um IP.`);
    }
    if (d.dns_encaminhador !== undefined && !ehIp(d.dns_encaminhador)) erros.push(`${d.id}: dns_encaminhador "${d.dns_encaminhador}" não é um IP.`);
    if (d.dns_registros !== undefined) {
      for (const [nome, ip] of Object.entries(d.dns_registros || {})) {
        if (!ehIp(ip)) erros.push(`${d.id}: registro DNS "${nome}" aponta para "${ip}", que não é um IP.`);
      }
    }
    if (d.tipo === 'roteador') validarRoteador(d, nomes, erros);
  }

  const usadas = new Map();
  topo.links.forEach((l, idx) => {
    for (const lado of ['a', 'b']) {
      const ponta = l && l[lado];
      const r = lerPonta(ponta);
      if (!r) { erros.push(`Link ${idx + 1}: ponta "${ponta}" inválida (use "DISPOSITIVO:porta").`); continue; }
      const d = porId.get(r.dev);
      if (!d) { erros.push(`Link ${idx + 1}: dispositivo "${r.dev}" não existe.`); continue; }
      if (d.tipo === 'switch') {
        const p = Number(r.porta);
        if (!Number.isInteger(p) || p < 1 || p > d.portas) erros.push(`Link ${idx + 1}: ${d.id} não tem a porta ${r.porta}.`);
      } else if (!(d.interfaces || []).some((i) => i.nome === r.porta)) {
        erros.push(`Link ${idx + 1}: ${d.id} não tem a interface ${r.porta}.`);
      }
      // Cada porta aceita um cabo só; a nuvem (internet) é a exceção.
      if (d.tipo !== 'nuvem') {
        const chave = `${r.dev}:${r.porta}`;
        if (usadas.has(chave)) erros.push(`A porta ${chave} está em dois links (${usadas.get(chave)} e ${idx + 1}).`);
        usadas.set(chave, idx + 1);
      }
    }
  });
  return erros;
}

function validarRoteador(d, nomes, erros) {
  for (const r of d.rotas || []) {
    if (!lerCidr(r.destino) || !String(r.destino).includes('/')) erros.push(`${d.id}: rota com destino "${r.destino}" inválido.`);
    if (r.via !== undefined && !ehIp(r.via)) erros.push(`${d.id}: rota para ${r.destino} com "via" inválido.`);
    if (r.interface !== undefined && !nomes.has(r.interface)) erros.push(`${d.id}: rota para ${r.destino} usa a interface ${r.interface}, que não existe.`);
  }
  for (const s of d.dhcp || []) {
    if (!nomes.has(s.interface)) erros.push(`${d.id}: DHCP na interface ${s.interface}, que não existe.`);
    if (!lerFaixa(s.faixa)) erros.push(`${d.id}: faixa de DHCP "${s.faixa}" inválida.`);
  }
  if (d.nat) {
    for (const n of d.nat.internas || []) if (!nomes.has(n)) erros.push(`${d.id}: NAT usa a interface interna ${n}, que não existe.`);
    if (!nomes.has(d.nat.externa)) erros.push(`${d.id}: NAT usa a interface externa ${d.nat.externa}, que não existe.`);
    for (const e of d.nat.encaminhamentos || []) {
      const [ip, porta] = String(e.para || '').split(':');
      if (!ehIp(ip) || !Number.isInteger(Number(porta))) erros.push(`${d.id}: encaminhamento de porta para "${e.para}" inválido (use IP:porta).`);
    }
  }
  if (d.firewall) {
    const pol = d.firewall.politicaPadrao;
    if (pol !== undefined && pol !== 'permitir' && pol !== 'bloquear') erros.push(`${d.id}: politicaPadrao deve ser "permitir" ou "bloquear".`);
    for (const r of d.firewall.regras || []) {
      if (r.acao !== 'permitir' && r.acao !== 'bloquear') erros.push(`${d.id}: regra de firewall com acao "${r.acao}" inválida.`);
      for (const c of ['origem', 'destino']) if (r[c] !== undefined && !lerCidr(r[c])) erros.push(`${d.id}: regra de firewall com ${c} "${r[c]}" inválido.`);
    }
  }
}

export function lerPonta(texto) {
  if (typeof texto !== 'string') return null;
  const i = texto.lastIndexOf(':');
  if (i <= 0 || i === texto.length - 1) return null;
  return { dev: texto.slice(0, i), porta: texto.slice(i + 1) };
}

/** Índice para consultas rápidas durante a simulação. */
export class Rede {
  constructor(topo) {
    this.topo = topo;
    this.dev = new Map(topo.dispositivos.map((d) => [d.id, d]));
    // "DEV:porta" -> lista de "DEV:porta" na outra ponta
    this.vizinhos = new Map();
    for (const l of topo.links) {
      this.#ligar(l.a, l.b);
      this.#ligar(l.b, l.a);
    }
  }

  #ligar(de, para) {
    const a = lerPonta(de);
    const chave = `${a.dev}:${a.porta}`;
    if (!this.vizinhos.has(chave)) this.vizinhos.set(chave, []);
    this.vizinhos.get(chave).push(lerPonta(para));
  }

  /** Quem está na outra ponta do cabo de dev:porta (o primeiro, se houver vários). */
  vizinho(devId, porta) {
    const l = this.vizinhos.get(`${devId}:${porta}`);
    return l && l.length ? l[0] : null;
  }

  vizinhosDe(devId, porta) {
    return this.vizinhos.get(`${devId}:${porta}`) || [];
  }

  interface(devId, nome) {
    return (this.dev.get(devId)?.interfaces || []).find((i) => i.nome === nome) || null;
  }

  /** Portas de um switch que têm cabo. */
  portasLigadas(swId) {
    const sw = this.dev.get(swId);
    const r = [];
    for (let p = 1; p <= sw.portas; p++) if (this.vizinho(swId, String(p))) r.push(String(p));
    return r;
  }
}
