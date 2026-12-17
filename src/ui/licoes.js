// Painel de Lições: mostra src/licoes/licoes.js e roda os cenários na animação.
import { licoes } from '../licoes/licoes.js';

/** Cria um elemento com classe e texto (textContent: sem risco de HTML no conteúdo). */
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function bloco(titulo, texto, classe = '') {
  const s = el('section', `licao-bloco ${classe}`);
  s.append(el('h3', '', titulo), el('p', '', texto));
  return s;
}

function descreverPedido({ tipo, origem, destino, ttl }) {
  return `${tipo} · ${origem}${destino ? ` → ${destino}` : ''}${ttl ? ` · TTL ${ttl}` : ''}`;
}

/** Botão que mostra/esconde um bloco. */
function revelar(rotulo, alvo, id) {
  const b = el('button', 'btn');
  b.type = 'button';
  alvo.id = id;
  alvo.hidden = true;
  b.setAttribute('aria-controls', id);
  const pintar = () => {
    b.textContent = `${alvo.hidden ? 'Ver' : 'Esconder'} ${rotulo}`;
    b.setAttribute('aria-expanded', String(!alvo.hidden));
  };
  b.addEventListener('click', () => { alvo.hidden = !alvo.hidden; pintar(); });
  pintar();
  return b;
}

/**
 * @param {HTMLElement} raiz  onde desenhar o painel
 * @param {(pedido: object) => void} rodar  executa o pedido e toca a animação
 */
export function iniciarLicoes(raiz, rodar) {
  let atual = 0;

  const nav = el('div', 'licao-nav');
  const anterior = el('button', 'btn', '◀');
  const proxima = el('button', 'btn', '▶');
  anterior.type = proxima.type = 'button';
  anterior.title = 'Lição anterior';
  proxima.title = 'Próxima lição';
  anterior.setAttribute('aria-label', anterior.title);
  proxima.setAttribute('aria-label', proxima.title);
  const seletor = el('select');
  seletor.id = 'licao-seletor';
  seletor.setAttribute('aria-label', 'Escolha a lição');
  licoes.forEach((l, i) => seletor.add(new Option(`${l.numero}. ${l.titulo}`, String(i))));
  nav.append(anterior, seletor, proxima);

  const corpo = el('article', 'licao');
  raiz.replaceChildren(nav, corpo);

  function botaoCenario(rotulo, pedido, classe) {
    const b = el('button', `btn ${classe}`, rotulo);
    b.type = 'button';
    b.title = descreverPedido(pedido);
    b.addEventListener('click', () => rodar(pedido));
    return b;
  }

  function mostrar(i) {
    atual = i;
    const l = licoes[i];
    seletor.value = String(i);
    anterior.disabled = i === 0;
    proxima.disabled = i === licoes.length - 1;

    const cenario = el('section', 'licao-bloco licao-cenario');
    cenario.append(
      el('h3', '', 'Veja na rede'),
      el('p', 'licao-pedido', descreverPedido(l.cenario)),
      botaoCenario('▶ Rodar cenário', l.cenario, 'primario'),
      ...(l.cenariosExtras || []).map((c) => botaoCenario(`▶ ${c.rotulo}`, c.pedido, 'extra')),
    );

    const resposta = bloco('Resposta', l.resposta, 'licao-resposta');
    const nuvem = bloco('No Google Cloud', l.noGoogleCloud, 'licao-nuvem');
    corpo.replaceChildren(
      el('h2', 'licao-titulo', `${l.numero}. ${l.titulo}`),
      bloco('Analogia', l.analogia, 'licao-analogia'),
      bloco('Explicação', l.explicacao),
      cenario,
      bloco('Desafio', l.desafio),
      revelar('resposta', resposta, 'licao-resposta'),
      resposta,
      revelar('“No Google Cloud”', nuvem, 'licao-nuvem'),
      nuvem,
    );
  }

  function trocar(i) {
    mostrar(i);
    raiz.parentElement.scrollTop = 0; // a lição nova começa do título
  }

  seletor.addEventListener('change', () => trocar(Number(seletor.value)));
  anterior.addEventListener('click', () => trocar(atual - 1));
  proxima.addEventListener('click', () => trocar(atual + 1));
  mostrar(0);
}
