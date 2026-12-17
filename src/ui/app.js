// RedeLab Visual - UI principal
// Ponto único de troca do motor de simulação.
import { simular, validarTopologia } from '../engine/index.js';
import { CAMADAS } from '../contrato/contrato.js';
import { iniciarLicoes } from './licoes.js';

const TOPO_URL = './topologias/escritorio.json';

const state = {
  topo: null,
  selectedId: null,
  resultado: null,
  passoIndex: -1,
  playing: false,
  timer: null,
  velocidade: 1000,
};

// ---------- util ----------
function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function tipoLabel(tipo) {
  const m = { pc: 'PC', servidor: 'Servidor', switch: 'Switch', roteador: 'Roteador', nuvem: 'Nuvem', 'servidor-internet': 'Servidor (internet)' };
  return m[tipo] || tipo;
}
function dispositivoPorId(id) {
  return state.topo.dispositivos.find(d => d.id === id);
}
function endpointParts(ep) {
  // "PC-ADM1:eth0" => { id: "PC-ADM1", porta: "eth0" }
  const i = ep.indexOf(':');
  return i === -1 ? { id: ep, porta: '' } : { id: ep.slice(0, i), porta: ep.slice(i + 1) };
}
function ipDeDispositivo(d) {
  if (!d || !d.interfaces) return '';
  const iface = d.interfaces[0];
  if (!iface) return '';
  return iface.ip || '';
}
function ipCurto(ip) {
  if (!ip) return '';
  return String(ip).replace(/\/\d+$/, '');
}
// ---------- carga ----------
async function carregarTopologia() {
  const resp = await fetch(TOPO_URL);
  if (!resp.ok) throw new Error('Não foi possível carregar a topologia.');
  const topo = await resp.json();
  const problemas = validarTopologia(topo);
  if (problemas.length) throw new Error('A topologia tem problemas: ' + problemas.join(' '));
  // garante pos
  topo.dispositivos.forEach((d, i) => {
    if (!d.pos) d.pos = { x: 120 + (i % 5) * 160, y: 100 + Math.floor(i / 5) * 140 };
  });
  return topo;
}

function popularOrigens() {
  const sel = $('origem');
  // PCs e servidores iniciam pedidos (o da internet serve para testar o encaminhamento de porta)
  const origens = state.topo.dispositivos.filter(d => ['pc', 'servidor', 'servidor-internet'].includes(d.tipo));
  sel.innerHTML = origens.map(d => `<option value="${esc(d.id)}">${esc(d.id)} — ${esc(d.rotulo || '')}</option>`).join('');
  // default útil
  const adm1 = origens.find(d => d.id === 'PC-ADM1');
  if (adm1) sel.value = 'PC-ADM1';
}

function aplicarCenarioInicial() {
  $('tipo').value = 'ping';
  $('destino').value = '8.8.8.8';
}
// ---------- geometria / SVG ----------
const NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs = {}, children = []) {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}

function tamanhoDispositivo(d) {
  switch (d.tipo) {
    case 'switch': return { w: 120, h: 44 };
    case 'roteador': return { w: 110, h: 70 };
    case 'nuvem': return { w: 150, h: 90 };
    case 'servidor':
    case 'servidor-internet': return { w: 110, h: 70 };
    case 'pc':
    default: return { w: 110, h: 70 };
  }
}

function centroDispositivo(d) {
  const { w, h } = tamanhoDispositivo(d);
  return { x: d.pos.x + w / 2, y: d.pos.y + h / 2 };
}

// ponto na borda do retângulo/elipse em direção a um alvo
function pontoBorda(d, alvo) {
  const { w, h } = tamanhoDispositivo(d);
  const cx = d.pos.x + w / 2;
  const cy = d.pos.y + h / 2;
  const dx = alvo.x - cx;
  const dy = alvo.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  if (d.tipo === 'roteador' || d.tipo === 'nuvem') {
    // elipse
    const rx = w / 2 + 6;
    const ry = h / 2 + 6;
    const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
    return { x: cx + dx * t, y: cy + dy * t };
  }
  // retângulo
  const hw = w / 2 + 6;
  const hh = h / 2 + 6;
  const sx = Math.abs(dx) / hw;
  const sy = Math.abs(dy) / hh;
  const s = Math.max(sx, sy) || 1;
  return { x: cx + dx / s, y: cy + dy / s };
}
// ---------- render mapa ----------
function renderMapa() {
  const svg = $('mapa');
  svg.innerHTML = '';

  const defs = svgEl('defs', {}, [
    svgEl('marker', { id: 'arrow', markerWidth: '8', markerHeight: '8', refX: '7', refY: '4', orient: 'auto' }, [
      svgEl('path', { d: 'M0,0 L8,4 L0,8 z', fill: '#e07a2f' })
    ]),
    svgEl('filter', { id: 'softShadow', x: '-10%', y: '-10%', width: '140%', height: '160%' }, [
      svgEl('feDropShadow', { dx: '0', dy: '2', stdDeviation: '2', 'flood-color': '#1e2a3a', 'flood-opacity': '0.12' })
    ]),
  ]);
  svg.appendChild(defs);

  // camada de links
  const gLinks = svgEl('g', { id: 'links' });
  for (const link of state.topo.links) {
    const a = endpointParts(link.a);
    const b = endpointParts(link.b);
    const da = dispositivoPorId(a.id);
    const db = dispositivoPorId(b.id);
    if (!da || !db) continue;
    const ca = centroDispositivo(da);
    const cb = centroDispositivo(db);
    const pa = pontoBorda(da, cb);
    const pb = pontoBorda(db, ca);
    const line = svgEl('line', {
      x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y,
      class: 'link-linha',
      'data-a': da.id, 'data-b': db.id,
    });
    gLinks.appendChild(line);
  }
  svg.appendChild(gLinks);

  // camada de nós
  const gNodes = svgEl('g', { id: 'nodes' });
  for (const d of state.topo.dispositivos) {
    gNodes.appendChild(renderNode(d));
  }
  svg.appendChild(gNodes);

  // camada de animação
  svg.appendChild(svgEl('g', { id: 'anim-layer' }));

  atualizarSelecao();
  atualizarAnimacaoNoMapa();
}

function renderNode(d) {
  const { w, h } = tamanhoDispositivo(d);
  const g = svgEl('g', {
    class: 'node',
    transform: `translate(${d.pos.x},${d.pos.y})`,
    'data-id': d.id,
  });

  let shape;
  const common = { class: 'node-shape', filter: 'url(#softShadow)' };
  if (d.tipo === 'roteador') {
    shape = svgEl('ellipse', { ...common, cx: w/2, cy: h/2, rx: w/2, ry: h/2, fill: '#e9f6f3', stroke: '#1f7a6a' });
    g.appendChild(shape);
    // losango interno
    g.appendChild(svgEl('polygon', {
      points: `${w/2},${h/2-16} ${w/2+18},${h/2} ${w/2},${h/2+16} ${w/2-18},${h/2}`,
      fill: '#1f7a6a', opacity: '0.18', stroke: '#1f7a6a', 'stroke-width': '1.2'
    }));
    g.appendChild(svgEl('path', { d: `M${w/2-8} ${h/2} h16 M${w/2} ${h/2-8} v16`, stroke: '#1f7a6a', 'stroke-width': '1.4', fill: 'none' }));
  } else if (d.tipo === 'nuvem') {
    shape = svgEl('ellipse', { ...common, cx: w/2, cy: h/2, rx: w/2, ry: h/2 - 6, fill: '#edf5fd', stroke: '#7aa7d9' });
    g.appendChild(shape);
    // detalhes nuvem
    g.appendChild(svgEl('path', {
      d: `M${w*0.28} ${h*0.58} C${w*0.18} ${h*0.58} ${w*0.18} ${h*0.40} ${w*0.32} ${h*0.40} C${w*0.36} ${h*0.26} ${w*0.56} ${h*0.26} ${w*0.60} ${h*0.40} C${w*0.76} ${h*0.36} ${w*0.80} ${h*0.58} ${w*0.68} ${h*0.58} Z`,
      fill: '#d9eaf8', stroke: '#8bb4de', 'stroke-width': '1.2'
    }));
  } else if (d.tipo === 'switch') {
    shape = svgEl('rect', { ...common, x: 0, y: 0, width: w, height: h, rx: 8, fill: '#f4f7fa', stroke: '#7a8a99' });
    g.appendChild(shape);
    // portas
    for (let i = 0; i < 5; i++) {
      const px = 18 + i * 18;
      g.appendChild(svgEl('rect', { x: px, y: h - 14, width: 10, height: 7, rx: 1.5, fill: '#cfd9e3', stroke: '#97a8b8', 'stroke-width': '0.8' }));
    }
    g.appendChild(svgEl('path', { d: `M20 ${16} L${w-28} 16 M${w-28} 16 l-5 -3 M${w-28} 16 l-5 3 M${w-20} 28 L28 28 M28 28 l5 -3 M28 28 l5 3`, stroke: '#7a8a99', 'stroke-width': '1.2', fill: 'none' }));
  } else if (d.tipo === 'servidor' || d.tipo === 'servidor-internet') {
    shape = svgEl('rect', { ...common, x: 0, y: 0, width: w, height: h, rx: 8, fill: '#eef1f8', stroke: '#6a7cc7' });
    g.appendChild(shape);
    g.appendChild(svgEl('line', { x1: 10, x2: w-10, y1: h/2, y2: h/2, stroke: '#c7d0e6', 'stroke-width': '1' }));
    g.appendChild(svgEl('circle', { cx: w-18, cy: 18, r: 3, fill: '#7ccf9a' }));
    g.appendChild(svgEl('circle', { cx: w-18, cy: h-18, r: 3, fill: '#7ccf9a' }));
    g.appendChild(svgEl('rect', { x: 14, y: 12, width: 28, height: 6, rx: 2, fill: '#cfd7ec' }));
    g.appendChild(svgEl('rect', { x: 14, y: h-18, width: 28, height: 6, rx: 2, fill: '#cfd7ec' }));
  } else {
    // PC
    shape = svgEl('rect', { ...common, x: 0, y: 0, width: w, height: h - 14, rx: 6, fill: '#eef5fd', stroke: '#4a90d9' });
    g.appendChild(shape);
    g.appendChild(svgEl('rect', { x: 8, y: 8, width: w - 16, height: h - 34, rx: 3, fill: '#dcebf9', stroke: '#9fc2e8', 'stroke-width': '1' }));
    g.appendChild(svgEl('rect', { x: w/2 - 18, y: h - 14, width: 36, height: 5, rx: 2, fill: '#8aa9c8' }));
    g.appendChild(svgEl('rect', { x: w/2 - 28, y: h - 9, width: 56, height: 4, rx: 2, fill: '#a9bfd5' }));
  }

  const label = svgEl('text', { class: 'node-label', x: w / 2, y: h + 16, 'text-anchor': 'middle' }, [d.id]);
  g.appendChild(label);

  const ip = ipCurto((d.interfaces && d.interfaces[0] && d.interfaces[0].ip) || (d.tipo === 'switch' ? 'camada 2' : ''));
  if (ip) {
    g.appendChild(svgEl('text', { class: 'node-sub', x: w / 2, y: h + 28, 'text-anchor': 'middle' }, [ip]));
  }

  anexarDrag(g, d);
  g.addEventListener('click', (e) => { e.stopPropagation(); selecionarDispositivo(d.id); abrirAba('dispositivo'); });
  return g;
}
// ---------- drag ----------
function anexarDrag(g, d) {
  let dragging = false;
  let offset = { x: 0, y: 0 };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    dragging = true;
    g.classList.add('dragging');
    const pt = pontoSvg(e.clientX, e.clientY);
    offset = { x: pt.x - d.pos.x, y: pt.y - d.pos.y };
    g.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e) => {
    if (!dragging) return;
    const pt = pontoSvg(e.clientX, e.clientY);
    d.pos.x = Math.max(10, Math.min(980, pt.x - offset.x));
    d.pos.y = Math.max(10, Math.min(560, pt.y - offset.y));
    g.setAttribute('transform', `translate(${d.pos.x},${d.pos.y})`);
    atualizarLinks();
    atualizarAnimacaoNoMapa();
  };
  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    g.classList.remove('dragging');
    try { g.releasePointerCapture(e.pointerId); } catch {}
  };

  g.addEventListener('pointerdown', onPointerDown);
  g.addEventListener('pointermove', onPointerMove);
  g.addEventListener('pointerup', onPointerUp);
  g.addEventListener('pointercancel', onPointerUp);
}

function pontoSvg(clientX, clientY) {
  const svg = $('mapa');
  const pt = svg.createSVGPoint();
  pt.x = clientX; pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: clientX, y: clientY };
  const p = pt.matrixTransform(ctm.inverse());
  return { x: p.x, y: p.y };
}

function atualizarLinks() {
  const svg = $('mapa');
  const lines = svg.querySelectorAll('.link-linha');
  for (const line of lines) {
    const da = dispositivoPorId(line.getAttribute('data-a'));
    const db = dispositivoPorId(line.getAttribute('data-b'));
    if (!da || !db) continue;
    const ca = centroDispositivo(da);
    const cb = centroDispositivo(db);
    const pa = pontoBorda(da, cb);
    const pb = pontoBorda(db, ca);
    line.setAttribute('x1', pa.x);
    line.setAttribute('y1', pa.y);
    line.setAttribute('x2', pb.x);
    line.setAttribute('y2', pb.y);
  }
}
// ---------- seleção e detalhes ----------
function selecionarDispositivo(id) {
  state.selectedId = id;
  atualizarSelecao();
  renderDetalhes();
}

function atualizarSelecao() {
  const svg = $('mapa');
  svg.querySelectorAll('.node').forEach(n => {
    n.classList.toggle('selecionado', n.getAttribute('data-id') === state.selectedId);
  });
}

function renderDetalhes() {
  const box = $('detalhes');
  const d = dispositivoPorId(state.selectedId);
  if (!d) { box.innerHTML = '<p class="vazio">Nenhum dispositivo selecionado.</p>'; return; }

  const ifaces = (d.interfaces || []).map((it, idx) => {
    return `<tr>
      <td>${esc(it.nome || `if${idx}`)}</td>
      <td>${esc(it.ip || '-')}</td>
      <td>${esc(it.mac || '-')}</td>
    </tr>`;
  }).join('');

  const rotas = (d.rotas || []).map(r => `<tr><td>${esc(r.destino)}</td><td>${esc(r.via || '-')}</td><td>${esc(r.interface || '-')}</td></tr>`).join('');
  const servicos = (d.servicos || []).map(s => `<tr><td>${esc(s.nome || '-')}</td><td>${esc(s.protocolo || '-')}</td><td>${esc(s.porta ?? '-')}</td></tr>`).join('');
  const dhcp = (d.dhcp || []).map(h => `<tr><td>${esc(h.interface)}</td><td>${esc(h.faixa)}</td><td>${esc(h.gateway)}</td><td>${esc(h.dns)}</td></tr>`).join('');
  const fw = (d.firewall && d.firewall.regras || []).map(r => `<tr><td>${esc(r.acao)}</td><td>${esc(r.origem || '-')}</td><td>${esc(r.destino || '-')}</td><td>${esc(r.protocolo || 'qualquer')}</td><td>${esc(r.porta ?? '-')}</td><td>${esc(r.motivo || '')}</td></tr>`).join('');
  const dnsReg = d.dns_registros ? Object.entries(d.dns_registros).map(([n,v]) => `<tr><td>${esc(n)}</td><td>${esc(v)}</td></tr>`).join('') : '';
  const extras = [];
  if (d.gateway) extras.push(`<div class="k">Gateway</div><div class="v">${esc(d.gateway)}</div>`);
  if (d.dns) extras.push(`<div class="k">DNS</div><div class="v">${esc(d.dns)}</div>`);
  if (d.portas) extras.push(`<div class="k">Portas</div><div class="v">${esc(d.portas)}</div>`);
  if (d.dns_encaminhador) extras.push(`<div class="k">Encaminhar para</div><div class="v">${esc(d.dns_encaminhador)}</div>`);

  box.innerHTML = `
    <div class="det-nome">${esc(d.rotulo || d.id)}</div>
    <div class="det-tipo">${esc(tipoLabel(d.tipo))} · ${esc(d.id)}</div>

    ${extras.length ? `<div class="det-bloco"><h3>Configuração</h3><div class="kv">${extras.join('')}</div></div>` : ''}

    ${ifaces ? `<div class="det-bloco"><h3>Interfaces (IP / MAC)</h3>
      <table class="mini-tabela"><thead><tr><th>Nome</th><th>IP</th><th>MAC</th></tr></thead><tbody>${ifaces}</tbody></table>
    </div>` : ''}

    ${rotas ? `<div class="det-bloco"><h3>Tabela de rotas</h3>
      <table class="mini-tabela"><thead><tr><th>Destino</th><th>Via</th><th>Interface</th></tr></thead><tbody>${rotas}</tbody></table>
    </div>` : ''}

    ${dhcp ? `<div class="det-bloco"><h3>DHCP (faixas)</h3>
      <table class="mini-tabela"><thead><tr><th>Interface</th><th>Faixa</th><th>Gateway</th><th>DNS</th></tr></thead><tbody>${dhcp}</tbody></table>
    </div>` : ''}

    ${fw ? `<div class="det-bloco"><h3>Firewall (regras)</h3>
      <table class="mini-tabela"><thead><tr><th>Ação</th><th>Origem</th><th>Destino</th><th>Proto</th><th>Porta</th><th>Motivo</th></tr></thead><tbody>${fw}</tbody></table>
    </div>` : ''}

    ${servicos ? `<div class="det-bloco"><h3>Serviços</h3>
      <table class="mini-tabela"><thead><tr><th>Nome</th><th>Proto</th><th>Porta</th></tr></thead><tbody>${servicos}</tbody></table>
    </div>` : ''}

    ${dnsReg ? `<div class="det-bloco"><h3>Registros DNS</h3>
      <table class="mini-tabela"><thead><tr><th>Nome</th><th>Resposta</th></tr></thead><tbody>${dnsReg}</tbody></table>
    </div>` : ''}

    ${d.nat ? `<div class="det-bloco"><h3>NAT</h3>
      <div class="kv">
        <div class="k">Internas</div><div class="v">${esc((d.nat.internas||[]).join(', '))}</div>
        <div class="k">Externa</div><div class="v">${esc(d.nat.externa || '-')}</div>
      </div>
      ${(d.nat.encaminhamentos||[]).length ? `<table class="mini-tabela" style="margin-top:8px"><thead><tr><th>Proto</th><th>Porta ext.</th><th>Para</th></tr></thead><tbody>${d.nat.encaminhamentos.map(e=>`<tr><td>${esc(e.protocolo)}</td><td>${esc(e.portaExterna)}</td><td>${esc(e.para)}</td></tr>`).join('')}</tbody></table>` : ''}
    </div>` : ''}
  `;
}
// ---------- abas da lateral ----------
function abrirAba(nome) {
  for (const aba of ['dispositivo', 'licoes']) {
    const ativa = aba === nome;
    $(`aba-${aba}`).setAttribute('aria-selected', String(ativa));
    $(`painel-${aba}`).hidden = !ativa;
  }
}
// ---------- simulação ----------
function lerPedido() {
  const pedido = {
    tipo: $('tipo').value,
    origem: $('origem').value,
    destino: $('destino').value.trim(),
  };
  const ttl = $('ttl').value.trim();
  if (ttl && pedido.tipo !== 'dhcp') pedido.ttl = Number(ttl); // vazio = padrão do motor (64)
  return pedido;
}

/** Coloca o pedido no formulário, para a pessoa ver e poder mexer nele. */
function preencherFormulario(pedido) {
  $('tipo').value = pedido.tipo;
  $('origem').value = pedido.origem;
  $('destino').value = pedido.destino || '';
  $('ttl').value = pedido.ttl ?? '';
  toggleDestino();
}

function rodarPedido(pedido) {
  executarSimulacao(pedido);
  state.passoIndex = -1; // tocar() avança um: assim começa no passo 1
  tocar();
}

function executarSimulacao(pedido) {
  pararAnimacao();
  let resultado;
  try {
    resultado = simular(state.topo, pedido);
  } catch (err) {
    resultado = { ok: false, resumo: 'Erro ao simular: ' + (err && err.message ? err.message : String(err)), passos: [] };
  }
  state.resultado = resultado;
  state.passoIndex = resultado.passos && resultado.passos.length ? 0 : -1;
  renderResumo();
  renderTimeline();
  renderPassoAtual();
  atualizarAnimacaoNoMapa();
}

function renderResumo() {
  const el = $('resumo');
  const r = state.resultado;
  if (!r) { el.textContent = ''; el.className = 'resumo'; return; }
  el.textContent = [r.resumo || (r.ok ? 'Concluído.' : 'Falhou.'), r.erro].filter(Boolean).join(' ');
  el.className = 'resumo ' + (r.ok ? 'ok' : 'err');
}

function toggleDestino() {
  const isDhcp = $('tipo').value === 'dhcp';
  const dest = $('destino');
  dest.disabled = isDhcp;
  $('ttl').disabled = isDhcp;
  dest.placeholder = isDhcp ? '(DHCP não precisa de destino)' : 'ex.: 192.168.20.11';
  if (isDhcp) dest.value = '';
  else if (!dest.value) dest.value = '8.8.8.8';
}
// ---------- timeline ----------
function renderTimeline() {
  const ol = $('timeline');
  const passos = (state.resultado && state.resultado.passos) || [];
  if (!passos.length) {
    ol.innerHTML = '<li class="tl-item"><div class="tl-texto">Nenhum passo ainda.</div></li>';
    $('passo-total').textContent = '0';
    return;
  }
  $('passo-total').textContent = String(passos.length);
  ol.innerHTML = passos.map((p, idx) => {
    const ativo = idx === state.passoIndex ? 'ativo' : '';
    const passou = idx < state.passoIndex ? 'passou' : '';
    const dest = p.destaque ? `destaque-${esc(p.destaque)}` : '';
    const camadaNome = CAMADAS[p.camada] ? `L${p.camada} ${CAMADAS[p.camada]}` : `L${p.camada || '?'}`;
    return `<li class="tl-item ${ativo} ${passou} ${dest}" data-idx="${idx}">
      <div class="tl-top">
        <span class="tl-num">${p.n ?? (idx + 1)}</span>
        <span class="tl-dispositivo">${esc(p.dispositivo || '?')}</span>
        <span class="tl-camada">${esc(camadaNome)}</span>
      </div>
      <div class="tl-evento">${esc(p.evento || '')}</div>
      <div class="tl-texto">${esc(p.explicacao || '')}</div>
    </li>`;
  }).join('');

  ol.querySelectorAll('.tl-item[data-idx]').forEach(li => {
    li.addEventListener('click', () => {
      const idx = Number(li.getAttribute('data-idx'));
      irParaPasso(idx);
    });
  });
}

function atualizarTimelineAtiva() {
  const ol = $('timeline');
  ol.querySelectorAll('.tl-item[data-idx]').forEach(li => {
    const idx = Number(li.getAttribute('data-idx'));
    li.classList.toggle('ativo', idx === state.passoIndex);
    li.classList.toggle('passou', idx < state.passoIndex);
  });
  const ativo = ol.querySelector('.tl-item.ativo');
  if (ativo) {
    // rola só a lista; scrollIntoView rolaria a página e tiraria o mapa da tela
    const a = ativo.getBoundingClientRect();
    const l = ol.getBoundingClientRect();
    if (a.top < l.top) ol.scrollTop -= l.top - a.top;
    else if (a.bottom > l.bottom) ol.scrollTop += a.bottom - l.bottom;
  }
}

function renderPassoAtual() {
  const passos = (state.resultado && state.resultado.passos) || [];
  const el = $('passo-texto');
  const num = $('passo-num');
  const legenda = $('mapa-passo');
  if (!passos.length || state.passoIndex < 0) {
    num.textContent = '0';
    el.textContent = 'Rode uma simulação para ver os passos.';
    legenda.textContent = (state.resultado && state.resultado.resumo) || el.textContent;
    return;
  }
  const p = passos[state.passoIndex];
  num.textContent = String(state.passoIndex + 1);
  const camadaNome = CAMADAS[p.camada] || `Camada ${p.camada || '?'}`;
  const destinos = destinosDoPasso(p);
  const rota = destinos.length ? ` · ${p.de} → ${destinos.join(', ')}` : '';
  el.innerHTML = `<span class="passo-meta">[${esc(p.dispositivo || '?')}] ${esc(camadaNome)} · ${esc(p.evento || '')}${esc(rota)}</span>${esc(p.explicacao || '')}`;
  legenda.innerHTML = `<b>${state.passoIndex + 1}/${passos.length} · ${esc(p.dispositivo || '?')}</b> ${esc(p.explicacao || '')}`;
}
// ---------- animação no mapa ----------
function atualizarAnimacaoNoMapa() {
  const svg = $('mapa');
  if (!svg) return;
  const passos = (state.resultado && state.resultado.passos) || [];
  const p = (state.passoIndex >= 0 && passos[state.passoIndex]) ? passos[state.passoIndex] : null;

  // limpa estados
  svg.querySelectorAll('.node').forEach(n => n.classList.remove('ativo'));
  svg.querySelectorAll('.link-linha').forEach(l => l.classList.remove('ativo'));
  const animLayer = svg.querySelector('#anim-layer');
  if (animLayer) animLayer.innerHTML = '';
  if (!p) return;

  // destaca dispositivo
  const node = svg.querySelector(`.node[data-id="${CSS.escape(p.dispositivo)}"]`);
  if (node) node.classList.add('ativo');

  // destaca link de/para
  for (const para of destinosDoPasso(p)) {
    svg.querySelectorAll('.link-linha').forEach(l => {
      const a = l.getAttribute('data-a');
      const b = l.getAttribute('data-b');
      if ((a === p.de && b === para) || (a === para && b === p.de)) l.classList.add('ativo');
    });
    desenharPacote(p.de, para);
  }
}

/** Para onde o pacote anda neste passo. Quando o switch inunda, sai uma cópia por porta, menos a de entrada. */
function destinosDoPasso(p) {
  if (!p.de) return [];
  if (p.evento !== 'switch-inunda') return p.para ? [p.para] : [];
  // o switch acabou de anotar a porta de entrada: é a do MAC de origem
  const linha = ((p.tabela && p.tabela.linhas) || []).find(l => p.pacote && l.mac === p.pacote.srcMAC);
  const entrada = linha ? String(linha.porta) : '';
  return state.topo.links.flatMap(link => {
    const a = endpointParts(link.a);
    const b = endpointParts(link.b);
    if (a.id === p.de && a.porta !== entrada) return [b.id];
    if (b.id === p.de && b.porta !== entrada) return [a.id];
    return [];
  });
}

function desenharPacote(deId, paraId) {
  const da = dispositivoPorId(deId);
  const db = dispositivoPorId(paraId);
  if (!da || !db) return;
  const ca = centroDispositivo(da);
  const cb = centroDispositivo(db);
  const pa = pontoBorda(da, cb);
  const pb = pontoBorda(db, ca);
  const animLayer = $('mapa').querySelector('#anim-layer');

  // trilha
  animLayer.appendChild(svgEl('line', {
    x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y,
    stroke: '#f2b07a', 'stroke-width': '3', 'stroke-dasharray': '6 6', opacity: '0.9'
  }));

  // pacote
  const g = svgEl('g', { class: 'pacote' });
  g.appendChild(svgEl('circle', { r: '11', fill: '#fff7ef', stroke: '#e07a2f', 'stroke-width': '2.2' }));
  g.appendChild(svgEl('path', { d: 'M-5 -2 h10 v6 h-10 z M-5 -2 l5 4 l5 -4', fill: 'none', stroke: '#e07a2f', 'stroke-width': '1.3' }));
  animLayer.appendChild(g);

  // animação manual com requestAnimationFrame
  const dur = Math.max(250, state.velocidade * 0.7);
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / dur);
    const ease = t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2) / 2;
    const x = pa.x + (pb.x - pa.x) * ease;
    const y = pa.y + (pb.y - pa.y) * ease;
    g.setAttribute('transform', `translate(${x},${y})`);
    if (t < 1 && animLayer.isConnected) requestAnimationFrame(tick);
  }
  // posiciona no início
  g.setAttribute('transform', `translate(${pa.x},${pa.y})`);
  requestAnimationFrame(tick);
}
// ---------- controles de reprodução ----------
function irParaPasso(idx) {
  const passos = (state.resultado && state.resultado.passos) || [];
  if (!passos.length) return;
  state.passoIndex = Math.max(0, Math.min(passos.length - 1, idx));
  renderPassoAtual();
  atualizarTimelineAtiva();
  atualizarAnimacaoNoMapa();
}

function proximoPasso() {
  const passos = (state.resultado && state.resultado.passos) || [];
  if (!passos.length) return;
  if (state.passoIndex < passos.length - 1) {
    irParaPasso(state.passoIndex + 1);
  } else {
    pararAnimacao();
  }
}

function passoAnterior() {
  const passos = (state.resultado && state.resultado.passos) || [];
  if (!passos.length) return;
  irParaPasso(state.passoIndex - 1);
}

function tocar() {
  const passos = (state.resultado && state.resultado.passos) || [];
  if (!passos.length) return;
  if (state.passoIndex >= passos.length - 1) state.passoIndex = -1;
  state.playing = true;
  $('btn-play').textContent = '⏸ Pausar';
  avancarAuto();
}

function avancarAuto() {
  if (!state.playing) return;
  proximoPasso();
  const passos = (state.resultado && state.resultado.passos) || [];
  if (state.passoIndex >= passos.length - 1) {
    pararAnimacao();
    return;
  }
  state.timer = setTimeout(avancarAuto, state.velocidade);
}

function pararAnimacao() {
  state.playing = false;
  if (state.timer) { clearTimeout(state.timer); state.timer = null; }
  const btn = $('btn-play');
  if (btn) btn.textContent = '▶ Tocar';
}

function togglePlay() {
  if (state.playing) pararAnimacao();
  else tocar();
}
// ---------- wiring ----------
function bindEventos() {
  $('form-sim').addEventListener('submit', (e) => {
    e.preventDefault();
    rodarPedido(lerPedido());
  });
  $('aba-dispositivo').addEventListener('click', () => abrirAba('dispositivo'));
  $('aba-licoes').addEventListener('click', () => abrirAba('licoes'));
  $('btn-play').addEventListener('click', togglePlay);
  $('btn-next').addEventListener('click', () => { pararAnimacao(); proximoPasso(); });
  $('btn-prev').addEventListener('click', () => { pararAnimacao(); passoAnterior(); });
  $('velocidade').addEventListener('change', (e) => {
    state.velocidade = Number(e.target.value);
    if (state.playing) { pararAnimacao(); tocar(); }
  });
  $('tipo').addEventListener('change', toggleDestino);

  // clique fora limpa seleção? não — melhor manter.
  $('mapa').addEventListener('click', (e) => {
    if (e.target === $('mapa')) {
      // clique no fundo
    }
  });
}

async function init() {
  bindEventos();
  try {
    state.topo = await carregarTopologia();
  } catch (err) {
    $('nome-topologia').textContent = 'Erro ao carregar';
    $('resumo').textContent = `Não consegui carregar topologias/escritorio.json. ${err.message} Abra com um servidor local (python3 -m http.server 8000).`;
    $('resumo').className = 'resumo err';
    console.error(err);
    return;
  }

  $('nome-topologia').textContent = state.topo.nome || 'Topologia';
  popularOrigens();
  aplicarCenarioInicial();
  toggleDestino();
  renderMapa();

  // seleciona um dispositivo inicial
  selecionarDispositivo('R1');

  iniciarLicoes($('licoes'), (pedido) => {
    preencherFormulario(pedido);
    rodarPedido(pedido);
  });

  // simulação inicial para a UI já mostrar algo
  executarSimulacao(lerPedido());
}

init();
