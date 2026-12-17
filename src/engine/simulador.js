// O simulador: anda com o pacote pela topologia e anota cada passo.
// Cada simular() cria um Simulador novo, com tabelas ARP, MAC e NAT vazias.

import { ehIp, lerCidr, naRede, lerFaixa, numParaIp } from './ip.js';
import { Rede } from './topologia.js';

const BROADCAST = 'ff:ff:ff:ff:ff:ff';
const CAMPOS_PACOTE = ['srcMAC', 'dstMAC', 'srcIP', 'dstIP', 'protocolo', 'srcPorta', 'dstPorta', 'ttl'];
export const PORTAS_PADRAO = { https: 443, http: 80, ssh: 22, dns: 53 };
export const TIPOS_PEDIDO = ['ping', 'http', 'https', 'ssh', 'dns', 'dhcp'];

export class Simulador {
  constructor(topo) {
    this.rede = new Rede(topo);
    this.passos = [];
    this.arp = new Map();      // devId -> Map(ip -> mac)
    this.macs = new Map();     // swId  -> Map(mac -> porta)
    this.nat = new Map();      // roteadorId -> [entradas]
    this.conexoes = new Set(); // conexões liberadas pelo firewall (firewall com estado)
    this.concessoes = new Map(); // "dev:iface" -> { ip, prefixo, gateway, dns, servidor }
    this.efemera = 49152;
    this.proxIcmpId = 1;
    this.falha = null;
  }

  // ---------- utilidades ----------

  d(id) { return this.rede.dev.get(id); }

  passo(p) {
    const limpo = {};
    for (const [k, v] of Object.entries(p)) if (v !== undefined) limpo[k] = v;
    if (p.pacote) limpo.pacote = foto(p.pacote);
    this.passos.push(limpo);
  }

  /** Registra um passo de erro e guarda o motivo para o resumo. */
  erro(p, motivo) {
    this.passo({ ...p, destaque: 'erro' });
    if (!this.falha) this.falha = { motivo, texto: p.explicacao, dispositivo: p.dispositivo };
    return null;
  }

  /** Interfaces com o IP já resolvido (inclui IP vindo de DHCP). */
  ifaces(devId) {
    return (this.d(devId).interfaces || []).map((i) => {
      if (i.ip === 'dhcp') {
        const c = this.concessoes.get(`${devId}:${i.nome}`);
        return { nome: i.nome, mac: i.mac.toLowerCase(), cidr: c ? lerCidr(`${c.ip}/${c.prefixo}`) : null, dhcp: true };
      }
      return { nome: i.nome, mac: i.mac.toLowerCase(), cidr: lerCidr(i.ip), dhcp: false };
    });
  }

  iface(devId, nome) { return this.ifaces(devId).find((i) => i.nome === nome) || null; }

  ipDaPorta(devId, porta) {
    if (this.d(devId).tipo === 'switch') return null;
    return this.iface(devId, porta)?.cidr?.ip ?? null;
  }

  macDaPorta(devId, porta) {
    if (this.d(devId).tipo === 'switch') return null;
    return this.iface(devId, porta)?.mac ?? null;
  }

  ehMeuIp(devId, ip) { return this.ifaces(devId).some((i) => i.cidr && i.cidr.ip === ip); }

  /** IP, rede, gateway e DNS de um PC/servidor. */
  config(devId) {
    const d = this.d(devId);
    const i = this.ifaces(devId).find((x) => x.cidr);
    if (!i) return null;
    const c = this.concessoes.get(`${devId}:${i.nome}`);
    return {
      iface: i.nome, mac: i.mac, ip: i.cidr.ip, cidr: i.cidr,
      gateway: d.gateway === 'dhcp' ? c?.gateway : d.gateway,
      dns: d.dns === 'dhcp' ? c?.dns : d.dns,
    };
  }

  efemeraNova() { return this.efemera++; }

  tabelaArp(devId) {
    const t = this.arp.get(devId) || new Map();
    return { nome: `Tabela ARP do ${devId}`, linhas: [...t].map(([ip, mac]) => ({ ip, mac })) };
  }

  tabelaMac(swId) {
    const t = this.macs.get(swId) || new Map();
    return { nome: `Tabela MAC do ${swId}`, linhas: [...t].map(([mac, porta]) => ({ mac, porta: Number(porta) })) };
  }

  tabelaNat(rId) {
    return {
      nome: `Tabela NAT do ${rId}`,
      linhas: (this.nat.get(rId) || []).map((e) => ({
        tipo: e.tipo, protocolo: e.protocolo,
        interno: `${e.ipInterno}:${e.portaInterna}`,
        externo: `${e.ipExterno}:${e.portaExterna}`,
        remoto: `${e.remoto}:${e.portaRemota}`,
      })),
    };
  }

  // ---------- camada 2: cabos, switches e ARP ----------

  /**
   * Um PC/roteador põe um quadro no cabo de devId:porta.
   * `aceita(dev, porta)` diz quem é o destinatário. Devolve { dev, iface } de quem recebeu.
   */
  enviarQuadro(devId, porta, pac, aceita, explicacao, textoFalha) {
    const viz = this.rede.vizinho(devId, porta);
    if (!viz) {
      return this.erro({ dispositivo: devId, camada: 1, evento: 'enviar-quadro',
        explicacao: `A interface ${porta} do ${devId} não tem cabo ligado. O quadro não tem por onde sair.` }, 'sem-cabo');
    }
    this.passo({ dispositivo: devId, de: devId, para: viz.dev, camada: 2, evento: 'enviar-quadro', explicacao, pacote: pac });
    const r = this.chegarQuadro(viz.dev, viz.porta, pac, aceita, new Set());
    if (!r && textoFalha) return this.erro({ dispositivo: devId, camada: 2, evento: 'enviar-quadro', explicacao: textoFalha }, 'perdido');
    return r;
  }

  chegarQuadro(devId, porta, pac, aceita, visitados) {
    const d = this.d(devId);
    if (d.tipo === 'switch') return this.switchRecebe(devId, porta, pac, aceita, visitados);
    return aceita(devId, porta) ? { dev: devId, iface: porta } : null;
  }

  switchRecebe(swId, entrada, pac, aceita, visitados) {
    if (visitados.has(swId)) return null; // evita voltas infinitas
    visitados.add(swId);
    if (!this.macs.has(swId)) this.macs.set(swId, new Map());
    const tab = this.macs.get(swId);

    if (tab.get(pac.srcMAC) !== entrada) {
      tab.set(pac.srcMAC, entrada);
      this.passo({ dispositivo: swId, camada: 2, evento: 'switch-aprende-mac', pacote: pac, tabela: this.tabelaMac(swId),
        explicacao: `O switch anota: o MAC ${pac.srcMAC} está na porta ${entrada}. Assim ele aprende onde mora cada um, como o carteiro que decora os endereços.` });
    }

    const conhecida = pac.dstMAC !== BROADCAST ? tab.get(pac.dstMAC) : undefined;
    if (conhecida !== undefined) {
      if (conhecida === entrada) return null; // destino está do mesmo lado: o switch descarta
      const viz = this.rede.vizinho(swId, conhecida);
      this.passo({ dispositivo: swId, de: swId, para: viz.dev, camada: 2, evento: 'switch-encaminha', pacote: pac, tabela: this.tabelaMac(swId),
        explicacao: `O switch já sabe que ${pac.dstMAC} está na porta ${conhecida}: manda o quadro só para lá.` });
      return this.chegarQuadro(viz.dev, viz.porta, pac, aceita, visitados);
    }

    const saidas = this.rede.portasLigadas(swId).filter((p) => p !== entrada);
    const motivo = pac.dstMAC === BROADCAST
      ? `É um broadcast (${BROADCAST}), um recado "para todos"`
      : `O switch ainda não sabe em que porta está o MAC ${pac.dstMAC}`;
    const passo = { dispositivo: swId, de: swId, camada: 2, evento: 'switch-inunda', pacote: pac, tabela: this.tabelaMac(swId),
      explicacao: `${motivo}: ele copia o quadro para todas as outras portas (${saidas.join(', ')}). Como um aviso no alto-falante do prédio.` };
    this.passo(passo);
    const guardado = this.passos[this.passos.length - 1];
    for (const p of saidas) {
      const viz = this.rede.vizinho(swId, p);
      const marca = this.passos.length;
      const r = this.chegarQuadro(viz.dev, viz.porta, pac, aceita, visitados);
      if (r) { guardado.para = viz.dev; return r; }
      this.passos.length = marca; // ramo sem o destinatário: descarta os passos dele
    }
    return null;
  }

  /** Descobre o MAC de `ip` na rede da interface `porta` (ARP). */
  resolverMac(devId, porta, ip) {
    if (!this.arp.has(devId)) this.arp.set(devId, new Map());
    const cache = this.arp.get(devId);
    if (cache.has(ip)) {
      this.passo({ dispositivo: devId, camada: 2, evento: 'arp-cache', tabela: this.tabelaArp(devId),
        explicacao: `O ${devId} já tem o MAC de ${ip} anotado na tabela ARP (${cache.get(ip)}). Não precisa perguntar de novo.` });
      return cache.get(ip);
    }
    const meu = this.iface(devId, porta);
    const pergunta = { srcMAC: meu.mac, dstMAC: BROADCAST, srcIP: meu.cidr?.ip ?? '0.0.0.0', dstIP: ip, protocolo: 'arp' };
    this.passo({ dispositivo: devId, camada: 2, evento: 'arp-pergunta', pacote: pergunta,
      explicacao: `Para mandar o quadro, o ${devId} precisa do MAC de ${ip}. Ele grita para toda a rede local (broadcast): "Quem tem o IP ${ip}? Avise ${meu.mac}".` });
    const quem = this.enviarQuadro(devId, porta, pergunta,
      (dv, pt) => this.ipDaPorta(dv, pt) === ip, `A pergunta ARP sai para todos da rede local.`);
    if (!quem) {
      return this.erro({ dispositivo: devId, camada: 2, evento: 'arp-pergunta',
        explicacao: `Ninguém respondeu ao ARP: não há ninguém com o IP ${ip} nesta rede local. O pacote não pode ser enviado.` }, 'arp-sem-resposta');
    }
    // Quem responde aproveita e anota o MAC de quem perguntou.
    if (!this.arp.has(quem.dev)) this.arp.set(quem.dev, new Map());
    if (meu.cidr) this.arp.get(quem.dev).set(meu.cidr.ip, meu.mac);
    const macResp = this.macDaPorta(quem.dev, quem.iface);
    const resposta = { srcMAC: macResp, dstMAC: meu.mac, srcIP: ip, dstIP: pergunta.srcIP, protocolo: 'arp' };
    const volta = this.enviarQuadro(quem.dev, quem.iface, resposta, (dv, pt) => dv === devId && pt === porta,
      `O ${quem.dev} responde só para quem perguntou: "${ip} sou eu, meu MAC é ${macResp}".`,
      `A resposta ARP não chegou de volta ao ${devId}.`);
    if (!volta) return null;
    cache.set(ip, macResp);
    this.passo({ dispositivo: devId, camada: 2, evento: 'arp-resposta', pacote: resposta, tabela: this.tabelaArp(devId),
      explicacao: `Resposta ARP recebida: ${ip} está no MAC ${macResp}. O ${devId} anota na tabela ARP, como numa agenda.` });
    return macResp;
  }

  // ---------- camada 3: um salto, nuvem, roteador ----------

  /** Manda o pacote IP de devId:porta até o próximo salto (proxIP). */
  salto(devId, porta, proxIP, pac) {
    const viz = this.rede.vizinho(devId, porta);
    if (!viz) {
      return this.erro({ dispositivo: devId, camada: 1, evento: 'enviar-quadro',
        explicacao: `A interface ${porta} do ${devId} não tem cabo ligado.` }, 'sem-cabo');
    }
    pac.srcMAC = this.macDaPorta(devId, porta);
    const resumo = `pacote ${pac.srcIP} → ${pac.dstIP}`;
    if (this.d(viz.dev).tipo === 'nuvem') {
      pac.dstMAC = this.macDaPorta(viz.dev, viz.porta);
      this.passo({ dispositivo: devId, de: devId, para: viz.dev, camada: 2, evento: 'enviar-quadro', pacote: pac,
        explicacao: `Este cabo vai direto ao provedor de internet: o ${devId} entrega o ${resumo} para ele.` });
      return { dev: viz.dev, iface: viz.porta };
    }
    const mac = this.resolverMac(devId, porta, proxIP);
    if (!mac) return null;
    pac.dstMAC = mac;
    return this.enviarQuadro(devId, porta, pac, (dv, pt) => this.macDaPorta(dv, pt) === mac,
      `O quadro sai do ${devId} para o MAC ${mac}. É um envelope (MAC) com uma carta dentro (${resumo}).`,
      `Ninguém aceitou o quadro para ${mac}. Ele se perdeu na rede.`);
  }

  /** PC/servidor decide: entrega direta (mesma sub-rede) ou manda para o gateway. */
  decidir(devId, pac) {
    const cfg = this.config(devId);
    if (!cfg) {
      return this.erro({ dispositivo: devId, camada: 3, evento: 'decide-local-ou-gateway',
        explicacao: `O ${devId} não tem endereço IP. Sem IP, não dá para mandar pacotes.` }, 'sem-ip');
    }
    const viz = this.rede.vizinho(devId, cfg.iface);
    if (viz && this.d(viz.dev).tipo === 'nuvem') {
      this.passo({ dispositivo: devId, camada: 3, evento: 'decide-local-ou-gateway', pacote: pac,
        explicacao: `O ${devId} está na internet: manda tudo para o provedor, que sabe chegar em ${pac.dstIP}.` });
      return { iface: cfg.iface, proxIP: pac.dstIP };
    }
    const tabela = { nome: `Configuração de rede do ${devId}`,
      linhas: [{ ip: cfg.ip, mascara: cfg.cidr.mascara, rede: cfg.cidr.cidrRede, gateway: cfg.gateway ?? '—' }] };
    if (naRede(pac.dstIP, cfg.cidr)) {
      this.passo({ dispositivo: devId, camada: 3, evento: 'decide-local-ou-gateway', pacote: pac, tabela,
        explicacao: `${pac.dstIP} está na mesma sub-rede (${cfg.cidr.cidrRede}): entrega direta, sem passar pelo roteador. Como levar uma carta ao vizinho do mesmo andar.` });
      return { iface: cfg.iface, proxIP: pac.dstIP };
    }
    if (!cfg.gateway) {
      return this.erro({ dispositivo: devId, camada: 3, evento: 'decide-local-ou-gateway', tabela,
        explicacao: `${pac.dstIP} não está em ${cfg.cidr.cidrRede} e o ${devId} não tem gateway configurado. Não sabe para quem mandar.` }, 'sem-gateway');
    }
    this.passo({ dispositivo: devId, camada: 3, evento: 'decide-local-ou-gateway', pacote: pac, tabela,
      explicacao: `${pac.dstIP} não está em ${cfg.cidr.cidrRede}, então o ${devId} manda para o gateway ${cfg.gateway}, a "portaria" que leva para outras redes.` });
    return { iface: cfg.iface, proxIP: cfg.gateway };
  }

  /** A nuvem representa todos os roteadores da internet. */
  nuvem(nuvemId, pac) {
    pac.ttl -= 1;
    if (pac.ttl <= 0) {
      return this.erro({ dispositivo: nuvemId, camada: 3, evento: 'ttl-expirou', pacote: pac,
        explicacao: `O TTL chegou a zero dentro da internet: o pacote é descartado para não rodar para sempre.` }, 'ttl');
    }
    // Quem, ligado à nuvem, tem o IP de destino (a rede mais específica ganha)?
    let melhor = null;
    for (const i of this.d(nuvemId).interfaces) {
      for (const viz of this.rede.vizinhosDe(nuvemId, i.nome)) {
        const ifc = this.iface(viz.dev, viz.porta);
        if (ifc?.cidr && naRede(pac.dstIP, ifc.cidr) && (!melhor || ifc.cidr.prefixo > melhor.prefixo)) {
          melhor = { dev: viz.dev, iface: viz.porta, prefixo: ifc.cidr.prefixo, nuvemIface: i.nome };
        }
      }
    }
    if (!melhor) {
      return this.erro({ dispositivo: nuvemId, camada: 3, evento: 'roteador-consulta-rota', pacote: pac,
        explicacao: `Ninguém nesta simulação tem o IP ${pac.dstIP}. A internet não sabe para onde levar o pacote.` }, 'sem-rota');
    }
    this.passo({ dispositivo: nuvemId, camada: 3, evento: 'ttl-decrementa', pacote: pac,
      explicacao: `A internet é uma rede enorme de roteadores. Eles levam o pacote até ${pac.dstIP} (o TTL cai a cada roteador; aqui resumimos como 1).` });
    pac.srcMAC = this.macDaPorta(nuvemId, melhor.nuvemIface);
    pac.dstMAC = this.macDaPorta(melhor.dev, melhor.iface);
    this.passo({ dispositivo: nuvemId, de: nuvemId, para: melhor.dev, camada: 2, evento: 'enviar-quadro', pacote: pac,
      explicacao: `O último roteador da internet entrega o pacote ao ${melhor.dev}.` });
    return { dev: melhor.dev, iface: melhor.iface };
  }

  rotasDe(rId) {
    const linhas = [];
    for (const i of this.ifaces(rId)) {
      if (i.cidr) linhas.push({ destino: i.cidr.cidrRede, via: 'direto', interface: i.nome });
    }
    for (const r of this.d(rId).rotas || []) {
      let iface = r.interface;
      if (!iface && r.via) iface = this.ifaces(rId).find((i) => i.cidr && naRede(r.via, i.cidr))?.nome;
      linhas.push({ destino: r.destino, via: r.via ?? 'direto', interface: iface ?? '?' });
    }
    return linhas;
  }

  /** Maior prefixo: entre as rotas que servem, vale a mais específica. */
  consultarRota(rId, pac) {
    const linhas = this.rotasDe(rId);
    let escolhida = null;
    for (const l of linhas) {
      const c = lerCidr(l.destino);
      if (naRede(pac.dstIP, c) && (!escolhida || c.prefixo > lerCidr(escolhida.destino).prefixo)) escolhida = l;
    }
    const tabela = { nome: `Tabela de rotas do ${rId}`, linhas: linhas.map((l) => ({ ...l, escolhida: l === escolhida })) };
    if (!escolhida || escolhida.interface === '?') {
      return this.erro({ dispositivo: rId, camada: 3, evento: 'roteador-consulta-rota', pacote: pac, tabela,
        explicacao: `Nenhuma rota serve para ${pac.dstIP}. Sem caminho, o roteador descarta o pacote.` }, 'sem-rota');
    }
    const ehPadrao = lerCidr(escolhida.destino).prefixo === 0;
    const como = escolhida.via === 'direto'
      ? `é uma rede ligada direto nele: sai pela ${escolhida.interface} e entrega ao próprio ${pac.dstIP}`
      : `sai pela ${escolhida.interface} rumo ao próximo roteador ${escolhida.via}`;
    const explicacao = ehPadrao
      ? `Nenhuma rota mais específica serve para ${pac.dstIP}; vale a rota padrão 0.0.0.0/0 (o "resto do mundo"): ${como}.`
      : `Na tabela de rotas, a rota mais específica (maior prefixo) para ${pac.dstIP} é ${escolhida.destino}: ${como}.`;
    this.passo({ dispositivo: rId, camada: 3, evento: 'roteador-consulta-rota', pacote: pac, tabela, explicacao });
    return { iface: escolhida.interface, proxIP: escolhida.via === 'direto' ? pac.dstIP : escolhida.via };
  }

  /** Roteador recebeu o quadro em `entrada`. Devolve { entregue } | { iface, proxIP } | null. */
  roteador(rId, entrada, pac) {
    const r = this.d(rId);
    this.passo({ dispositivo: rId, camada: 3, evento: 'roteador-recebe', pacote: pac,
      explicacao: `O ${rId} recebe o quadro pela ${entrada}, abre o envelope (MAC) e lê o IP de destino: ${pac.dstIP}.` });

    const nat = r.nat;
    if (nat && entrada === nat.externa && pac.dstIP === this.iface(rId, nat.externa)?.cidr?.ip) {
      this.natEntrada(rId, pac);
    }

    if (this.ehMeuIp(rId, pac.dstIP)) {
      if (!this.firewall(rId, entrada, pac)) return null;
      return { entregue: true };
    }

    pac.ttl -= 1;
    if (pac.ttl <= 0) {
      return this.erro({ dispositivo: rId, camada: 3, evento: 'ttl-expirou', pacote: pac,
        explicacao: `O TTL chegou a zero no ${rId}: o pacote é descartado. O TTL é um "prazo de validade" que evita pacotes dando voltas para sempre.` }, 'ttl');
    }
    this.passo({ dispositivo: rId, camada: 3, evento: 'ttl-decrementa', pacote: pac,
      explicacao: `Cada roteador tira 1 do TTL. Agora o TTL é ${pac.ttl}.` });

    if (!this.firewall(rId, entrada, pac)) return null;
    const rota = this.consultarRota(rId, pac);
    if (!rota) return null;
    if (nat && rota.iface === nat.externa && (nat.internas || []).includes(entrada)) this.natSaida(rId, pac);
    return rota;
  }

  // ---------- firewall ----------

  firewall(rId, entrada, pac) {
    const fw = this.d(rId).firewall;
    if (!fw) return true;
    const [sp, dp] = portasDe(pac);
    const chave = (s, spp, dd, dpp) => `${rId}|${pac.protocolo}|${s}|${spp}|${dd}|${dpp}`;
    if (this.conexoes.has(chave(pac.dstIP, dp, pac.srcIP, sp))) {
      this.passo({ dispositivo: rId, camada: 4, evento: 'firewall-permite', pacote: pac, destaque: 'ok',
        explicacao: `É a resposta de uma conversa que o firewall já liberou na ida. Ele lembra e deixa passar (firewall "com estado").` });
      return true;
    }
    const regras = fw.regras || [];
    const regra = regras.find((rg) => casaRegra(rg, entrada, pac, dp));
    const acao = regra ? regra.acao : (fw.politicaPadrao || 'permitir');
    const tabela = {
      nome: `Regras do firewall do ${rId}`,
      linhas: [
        ...regras.map((rg, i) => ({
          n: i + 1, acao: rg.acao, origem: rg.origem ?? 'qualquer', destino: rg.destino ?? 'qualquer',
          protocolo: rg.protocolo ?? 'qualquer', porta: rg.porta ?? 'qualquer', entrada: rg.entrada ?? 'qualquer',
          casou: rg === regra,
        })),
        { n: 'padrão', acao: fw.politicaPadrao || 'permitir', origem: 'qualquer', destino: 'qualquer',
          protocolo: 'qualquer', porta: 'qualquer', entrada: 'qualquer', casou: !regra },
      ],
    };
    const qual = regra ? `a regra ${regras.indexOf(regra) + 1}${regra.motivo ? ` ("${regra.motivo}")` : ''}` : `a política padrão (${acao})`;
    const desc = `${pac.protocolo.toUpperCase()} ${pac.srcIP} → ${pac.dstIP}${dp !== undefined && pac.protocolo !== 'icmp' ? ` porta ${dp}` : ''}`;
    if (acao === 'bloquear') {
      return this.erro({ dispositivo: rId, camada: 4, evento: 'firewall-bloqueia', pacote: pac, tabela,
        explicacao: `Bloqueado! O firewall confere a lista de regras de cima para baixo; para ${desc} vale ${qual}. Como o porteiro que não deixa entrar quem não está na lista.` }, 'firewall') ?? false;
    }
    this.conexoes.add(chave(pac.srcIP, sp, pac.dstIP, dp));
    this.passo({ dispositivo: rId, camada: 4, evento: 'firewall-permite', pacote: pac, tabela, destaque: 'ok',
      explicacao: `O firewall confere as regras de cima para baixo; para ${desc} vale ${qual}: pode passar.` });
    return true;
  }

  // ---------- NAT ----------

  natDe(rId) {
    if (!this.nat.has(rId)) this.nat.set(rId, []);
    return this.nat.get(rId);
  }

  /** Pacote chegou da internet para o IP público: resposta (volta) ou encaminhamento de porta. */
  natEntrada(rId, pac) {
    const nat = this.d(rId).nat;
    const publico = pac.dstIP;
    const [sp, dp] = portasDe(pac);
    const tab = this.natDe(rId);
    const ent = tab.find((e) => e.tipo === 'saida' && e.protocolo === pac.protocolo && e.portaExterna === dp && e.remoto === pac.srcIP);
    if (ent) {
      pac.dstIP = ent.ipInterno;
      mudarPortaDestino(pac, ent.portaInterna);
      this.passo({ dispositivo: rId, camada: 3, evento: 'nat-traduz-volta', pacote: pac, tabela: this.tabelaNat(rId), destaque: 'aviso',
        explicacao: `Chegou uma resposta para o IP público ${publico}. Pela tabela NAT, ela é do ${ent.ipInterno}: o roteador troca o destino de volta. Como a portaria que sabe em qual sala entregar a encomenda.` });
      return;
    }
    const enc = (nat.encaminhamentos || []).find((e) => e.protocolo === pac.protocolo && e.portaExterna === dp);
    if (enc) {
      const [ip, porta] = enc.para.split(':');
      tab.push({ tipo: 'encaminhamento', protocolo: pac.protocolo, ipInterno: ip, portaInterna: Number(porta),
        ipExterno: publico, portaExterna: dp, remoto: pac.srcIP, portaRemota: sp });
      pac.dstIP = ip;
      mudarPortaDestino(pac, Number(porta));
      this.passo({ dispositivo: rId, camada: 3, evento: 'nat-encaminha-porta', pacote: pac, tabela: this.tabelaNat(rId), destaque: 'aviso',
        explicacao: `Encaminhamento de porta: o que chega da internet na porta ${dp} do IP público vai para ${enc.para}. Como a portaria que manda toda entrega "para a loja" direto à sala certa.` });
    }
  }

  /** Pacote da rede interna saindo para a internet: troca a origem pelo IP público. */
  natSaida(rId, pac) {
    const nat = this.d(rId).nat;
    const publico = this.iface(rId, nat.externa).cidr.ip;
    const [sp, dp] = portasDe(pac);
    const tab = this.natDe(rId);
    const privado = pac.srcIP;

    const enc = tab.find((e) => e.tipo === 'encaminhamento' && e.protocolo === pac.protocolo && e.ipInterno === pac.srcIP
      && e.portaInterna === sp && e.remoto === pac.dstIP && e.portaRemota === dp);
    if (enc) {
      pac.srcIP = publico;
      mudarPortaOrigem(pac, enc.portaExterna);
      this.passo({ dispositivo: rId, camada: 3, evento: 'nat-traduz-saida', pacote: pac, tabela: this.tabelaNat(rId), destaque: 'aviso',
        explicacao: `É a resposta do servidor interno ${privado}. O roteador desfaz o encaminhamento: a origem vira o IP público ${publico}, que é quem a internet conhece.` });
      return;
    }

    let ent = tab.find((e) => e.tipo === 'saida' && e.protocolo === pac.protocolo && e.ipInterno === pac.srcIP
      && e.portaInterna === sp && e.remoto === pac.dstIP);
    if (!ent) {
      let porta = sp;
      while (tab.some((e) => e.protocolo === pac.protocolo && e.portaExterna === porta)) porta++;
      ent = { tipo: 'saida', protocolo: pac.protocolo, ipInterno: pac.srcIP, portaInterna: sp,
        ipExterno: publico, portaExterna: porta, remoto: pac.dstIP, portaRemota: dp };
      tab.push(ent);
    }
    pac.srcIP = publico;
    mudarPortaOrigem(pac, ent.portaExterna);
    this.passo({ dispositivo: rId, camada: 3, evento: 'nat-traduz-saida', pacote: pac, tabela: this.tabelaNat(rId), destaque: 'aviso',
      explicacao: `O IP ${privado} é privado e não anda na internet. O roteador troca a origem pelo IP público ${publico} e anota na tabela NAT, para saber a quem devolver a resposta. Como a portaria que põe o endereço do prédio no envelope.` });
  }

  // ---------- caminho completo de um pacote ----------

  /** Leva o pacote de origemId até quem tem o IP de destino. Devolve { dev } ou null. */
  enviar(origemId, pac, rotulo) {
    const tipo = this.d(origemId).tipo;
    const prox = tipo === 'roteador' ? this.consultarRota(origemId, pac) : this.decidir(origemId, pac);
    if (!prox) return null;
    let chegada = this.salto(origemId, prox.iface, prox.proxIP, pac);
    for (let guarda = 0; guarda < 64 && chegada; guarda++) {
      const dv = this.d(chegada.dev);
      if (dv.tipo === 'nuvem') { chegada = this.nuvem(chegada.dev, pac); continue; }
      if (dv.tipo === 'roteador') {
        const r = this.roteador(chegada.dev, chegada.iface, pac);
        if (!r) return null;
        if (r.entregue) return this.entregue(chegada.dev, pac, rotulo);
        chegada = this.salto(chegada.dev, r.iface, r.proxIP, pac);
        continue;
      }
      if (this.ehMeuIp(chegada.dev, pac.dstIP)) return this.entregue(chegada.dev, pac, rotulo);
      return this.erro({ dispositivo: chegada.dev, camada: 3, evento: 'entregue',
        explicacao: `O pacote para ${pac.dstIP} chegou ao ${chegada.dev}, que não é o destino e não repassa pacotes. Descartado.` }, 'perdido');
    }
    return null;
  }

  entregue(devId, pac, rotulo) {
    this.passo({ dispositivo: devId, camada: 3, evento: 'entregue', pacote: pac, destaque: 'ok',
      explicacao: `${rotulo} chegou ao ${devId} (${pac.dstIP}).` });
    return { dev: devId };
  }

  // ---------- serviços: DNS, ping, TCP, DHCP ----------

  resolver(origemId, destino) {
    if (ehIp(destino)) return destino;
    return this.dns(origemId, destino);
  }

  dns(origemId, nome) {
    const cfg = this.config(origemId);
    if (!cfg?.dns) {
      return this.erro({ dispositivo: origemId, camada: 7, evento: 'dns-pergunta',
        explicacao: `O ${origemId} não tem servidor DNS configurado, então não consegue descobrir o IP de ${nome}.` }, 'sem-dns');
    }
    const pac = { srcIP: cfg.ip, dstIP: cfg.dns, protocolo: 'udp', srcPorta: this.efemeraNova(), dstPorta: 53, ttl: 64 };
    this.passo({ dispositivo: origemId, camada: 7, evento: 'dns-pergunta', pacote: pac,
      explicacao: `Para achar o IP de ${nome}, o ${origemId} pergunta ao servidor DNS ${cfg.dns}. O DNS é a "lista telefônica" da rede: troca nomes por IPs.` });
    const r = this.enviar(origemId, pac, 'A pergunta DNS');
    if (!r) return null;
    const ip = this.responderDns(r.dev, nome);
    if (!ip) return null;
    const resp = inverter(pac);
    this.passo({ dispositivo: r.dev, camada: 7, evento: 'resposta-volta', pacote: resp,
      explicacao: `O ${r.dev} manda a resposta de volta ao ${resp.dstIP}.` });
    if (!this.enviar(r.dev, resp, 'A resposta DNS')) return null;
    this.passo({ dispositivo: origemId, camada: 7, evento: 'dns-resposta', pacote: resp, destaque: 'ok',
      explicacao: `Resposta recebida: ${nome} = ${ip}. Agora o ${origemId} sabe para onde mandar.` });
    return ip;
  }

  /** O servidor DNS servId responde: pelos registros locais ou perguntando ao encaminhador. */
  responderDns(servId, nome) {
    const s = this.d(servId);
    const registros = s.dns_registros || {};
    const ehDns = s.dns_registros || s.dns_encaminhador || (s.servicos || []).some((x) => x.protocolo === 'udp' && x.porta === 53);
    if (!ehDns) {
      return this.erro({ dispositivo: servId, camada: 7, evento: 'dns-resposta',
        explicacao: `O ${servId} não é um servidor DNS. Ninguém responde à pergunta.` }, 'sem-dns');
    }
    const tabela = { nome: `Registros DNS do ${servId}`, linhas: Object.entries(registros).map(([n, ip]) => ({ nome: n, ip })) };
    if (registros[nome]) {
      this.passo({ dispositivo: servId, camada: 7, evento: 'dns-resposta', tabela,
        explicacao: `O ${servId} conhece esse nome: ${nome} = ${registros[nome]}.` });
      return registros[nome];
    }
    if (!s.dns_encaminhador) {
      return this.erro({ dispositivo: servId, camada: 7, evento: 'dns-resposta', tabela,
        explicacao: `O ${servId} não conhece ${nome} e não tem a quem perguntar. O nome não existe para esta rede.` }, 'nome-inexistente');
    }
    const meuIp = this.config(servId).ip;
    const pac = { srcIP: meuIp, dstIP: s.dns_encaminhador, protocolo: 'udp', srcPorta: this.efemeraNova(), dstPorta: 53, ttl: 64 };
    this.passo({ dispositivo: servId, camada: 7, evento: 'dns-encaminha', pacote: pac, tabela,
      explicacao: `O ${servId} não conhece ${nome}. Ele encaminha a pergunta ao DNS de fora (${s.dns_encaminhador}), como a recepcionista que liga para o auxílio à lista.` });
    const r = this.enviar(servId, pac, 'A pergunta DNS encaminhada');
    if (!r) return null;
    const ip = this.responderDns(r.dev, nome);
    if (!ip) return null;
    const resp = inverter(pac);
    this.passo({ dispositivo: r.dev, camada: 7, evento: 'resposta-volta', pacote: resp,
      explicacao: `O ${r.dev} manda a resposta (${nome} = ${ip}) de volta para ${resp.dstIP}.` });
    if (!this.enviar(r.dev, resp, 'A resposta DNS')) return null;
    return ip;
  }

  ping(origemId, ip, ttl) {
    const cfg = this.config(origemId);
    const pac = { srcIP: cfg.ip, dstIP: ip, protocolo: 'icmp', ttl, icmpId: this.proxIcmpId++ };
    this.passo({ dispositivo: origemId, camada: 3, evento: 'icmp-echo-request', pacote: pac,
      explicacao: `O ${origemId} monta um ping (ICMP echo request) para ${ip}: "Você está aí?". O TTL começa em ${ttl}.` });
    const r = this.enviar(origemId, pac, 'O ping');
    if (!r) return false;
    const resp = inverter(pac);
    const obs = resp.dstIP !== cfg.ip ? ` (é o IP público do escritório; o ${r.dev} não conhece o IP privado)` : '';
    this.passo({ dispositivo: r.dev, camada: 3, evento: 'icmp-echo-reply', pacote: resp,
      explicacao: `O ${r.dev} responde "Estou aqui!" (ICMP echo reply) para ${resp.dstIP}${obs}.` });
    this.passo({ dispositivo: r.dev, camada: 3, evento: 'resposta-volta', pacote: resp,
      explicacao: `Começa o caminho de volta.` });
    return !!this.enviar(r.dev, resp, 'A resposta do ping');
  }

  tcp(origemId, ip, porta, tipo, ttl) {
    const cfg = this.config(origemId);
    const pac = { srcIP: cfg.ip, dstIP: ip, protocolo: 'tcp', srcPorta: this.efemeraNova(), dstPorta: porta, ttl };
    this.passo({ dispositivo: origemId, camada: 4, evento: 'tcp-syn', pacote: pac,
      explicacao: `Para abrir uma conexão ${tipo.toUpperCase()} (porta ${porta}), o ${origemId} manda um SYN: "Posso falar com você?". É o 1º dos 3 passos do aperto de mão do TCP.` });
    const r = this.enviar(origemId, pac, 'O pedido de conexão (SYN)');
    if (!r) return false;
    const aberto = (this.d(r.dev).servicos || []).some((s) => s.protocolo === 'tcp' && s.porta === pac.dstPorta);
    const resp = inverter(pac);
    if (!aberto) {
      this.erro({ dispositivo: r.dev, camada: 4, evento: 'tcp-rst', pacote: resp,
        explicacao: `Ninguém atende na porta ${pac.dstPorta} do ${r.dev}. Ele responde RST: "não tem ninguém aqui". Como ligar para um ramal que não existe.` }, 'porta-fechada');
      this.enviar(r.dev, resp, 'O RST');
      return false;
    }
    this.passo({ dispositivo: r.dev, camada: 4, evento: 'tcp-syn-ack', pacote: resp,
      explicacao: `O ${r.dev} tem o serviço na porta ${pac.dstPorta} e aceita: responde SYN-ACK ("Pode, sim!"). 2º passo do aperto de mão.` });
    this.passo({ dispositivo: r.dev, camada: 3, evento: 'resposta-volta', pacote: resp, explicacao: `Começa o caminho de volta.` });
    if (!this.enviar(r.dev, resp, 'O SYN-ACK')) return false;
    const ack = inverter(resp);
    ack.srcIP = cfg.ip; ack.srcPorta = pac.srcPorta; ack.dstIP = ip; ack.dstPorta = porta;
    this.passo({ dispositivo: origemId, camada: 4, evento: 'tcp-ack', pacote: ack, destaque: 'ok',
      explicacao: `O ${origemId} confirma com ACK. Aperto de mão completo: a conexão ${tipo.toUpperCase()} está aberta e os dados podem passar.` });
    return true;
  }

  dhcp(origemId) {
    const i = this.ifaces(origemId).find((x) => x.dhcp);
    if (!i) {
      const cfg = this.config(origemId);
      return this.erro({ dispositivo: origemId, camada: 7, evento: 'dhcp-discover',
        explicacao: `O ${origemId} tem IP fixo (${cfg?.ip ?? 'nenhum'}), não usa DHCP.` }, 'sem-dhcp');
    }
    const descobre = { srcMAC: i.mac, dstMAC: BROADCAST, srcIP: '0.0.0.0', dstIP: '255.255.255.255', protocolo: 'udp', srcPorta: 68, dstPorta: 67, ttl: 64 };
    this.passo({ dispositivo: origemId, camada: 7, evento: 'dhcp-discover', pacote: descobre,
      explicacao: `O ${origemId} ainda não tem IP. Ele grita para todos (broadcast): "Tem um servidor DHCP aí? Preciso de um endereço!". Como o morador novo que pergunta na portaria qual é o seu apartamento.` });
    const srv = this.enviarQuadro(origemId, i.nome, descobre, (dv, pt) => !!this.servidorDhcp(dv, pt), 'O DHCP Discover sai para toda a rede local.');
    if (!srv) {
      return this.erro({ dispositivo: origemId, camada: 7, evento: 'dhcp-discover',
        explicacao: `Nenhum servidor DHCP respondeu nesta rede local. O ${origemId} fica sem IP.` }, 'sem-dhcp');
    }
    const conf = this.servidorDhcp(srv.dev, srv.iface);
    const ipSrv = this.ipDaPorta(srv.dev, srv.iface);
    const prefixo = this.iface(srv.dev, srv.iface).cidr.prefixo;
    const ip = this.ipLivre(conf);
    if (!ip) {
      return this.erro({ dispositivo: srv.dev, camada: 7, evento: 'dhcp-offer',
        explicacao: `A faixa do DHCP (${conf.faixa}) acabou: não sobrou IP livre.` }, 'dhcp-esgotado');
    }
    const macSrv = this.macDaPorta(srv.dev, srv.iface);
    const oferta = { srcMAC: macSrv, dstMAC: i.mac, srcIP: ipSrv, dstIP: '255.255.255.255', protocolo: 'udp', srcPorta: 67, dstPorta: 68, ttl: 64 };
    const detalhes = { nome: 'Oferta DHCP', linhas: [{ ip, mascara: lerCidr(`${ip}/${prefixo}`).mascara, gateway: conf.gateway ?? '—', dns: conf.dns ?? '—' }] };
    this.passo({ dispositivo: srv.dev, camada: 7, evento: 'dhcp-offer', pacote: oferta, tabela: detalhes,
      explicacao: `O DHCP do ${srv.dev} oferece: "Pode usar o ${ip}" (da faixa ${conf.faixa}), com gateway ${conf.gateway} e DNS ${conf.dns}.` });
    if (!this.enviarQuadro(srv.dev, srv.iface, oferta, (dv, pt) => dv === origemId && pt === i.nome, 'A oferta vai até o PC.', 'A mensagem DHCP não chegou ao destino.')) return null;
    const pedido = { ...descobre };
    this.passo({ dispositivo: origemId, camada: 7, evento: 'dhcp-request', pacote: pedido,
      explicacao: `O ${origemId} aceita: "Quero o ${ip}!". Manda em broadcast para todos saberem qual oferta ele escolheu.` });
    if (!this.enviarQuadro(origemId, i.nome, pedido, (dv, pt) => dv === srv.dev && pt === srv.iface, 'O DHCP Request sai para toda a rede local.', 'A mensagem DHCP não chegou ao destino.')) return null;
    this.concessoes.set(`${origemId}:${i.nome}`, { ip, prefixo, gateway: conf.gateway, dns: conf.dns, servidor: srv.dev, mac: i.mac });
    const conc = { nome: `Concessões DHCP do ${srv.dev}`,
      linhas: [...this.concessoes].filter(([, c]) => c.servidor === srv.dev).map(([k, c]) => ({ ip: c.ip, mac: c.mac, dispositivo: k.split(':')[0] })) };
    const ack = { ...oferta };
    this.passo({ dispositivo: srv.dev, camada: 7, evento: 'dhcp-ack', pacote: ack, tabela: conc,
      explicacao: `O ${srv.dev} confirma (ACK) e anota: o ${ip} agora é do MAC ${i.mac}.` });
    if (!this.enviarQuadro(srv.dev, srv.iface, ack, (dv, pt) => dv === origemId && pt === i.nome, 'A confirmação vai até o PC.', 'A mensagem DHCP não chegou ao destino.')) return null;
    const cfg = this.config(origemId);
    this.passo({ dispositivo: origemId, camada: 7, evento: 'dhcp-ack', destaque: 'ok',
      tabela: { nome: `Configuração de rede do ${origemId}`, linhas: [{ ip: cfg.ip, mascara: cfg.cidr.mascara, gateway: cfg.gateway ?? '—', dns: cfg.dns ?? '—' }] },
      explicacao: `O ${origemId} se configura: IP ${cfg.ip}, máscara ${cfg.cidr.mascara}, gateway ${cfg.gateway}, DNS ${cfg.dns}. Pronto para usar a rede!` });
    return cfg.ip;
  }

  servidorDhcp(devId, porta) {
    const d = this.d(devId);
    return (d.dhcp || []).find((s) => s.interface === porta) || null;
  }

  ipLivre(conf) {
    const faixa = lerFaixa(conf.faixa);
    const usados = new Set();
    for (const d of this.rede.topo.dispositivos) for (const i of this.ifaces(d.id)) if (i.cidr) usados.add(i.cidr.ip);
    for (let n = faixa.inicio; n <= faixa.fim; n++) {
      const ip = numParaIp(n);
      if (!usados.has(ip)) return ip;
    }
    return null;
  }
}

// ---------- funções auxiliares ----------

function foto(pac) {
  const r = {};
  for (const k of CAMPOS_PACOTE) if (pac[k] !== undefined) r[k] = pac[k];
  return r;
}

/** Portas "de verdade" para NAT/firewall. No ICMP, o identificador do ping faz o papel de porta. */
function portasDe(pac) {
  if (pac.protocolo === 'icmp') return [pac.icmpId, pac.icmpId];
  return [pac.srcPorta, pac.dstPorta];
}

function mudarPortaOrigem(pac, p) {
  if (pac.protocolo === 'icmp') pac.icmpId = p; else pac.srcPorta = p;
}

function mudarPortaDestino(pac, p) {
  if (pac.protocolo === 'icmp') pac.icmpId = p; else pac.dstPorta = p;
}

function inverter(pac) {
  const r = { srcIP: pac.dstIP, dstIP: pac.srcIP, protocolo: pac.protocolo, ttl: 64 };
  if (pac.protocolo === 'icmp') r.icmpId = pac.icmpId;
  else { r.srcPorta = pac.dstPorta; r.dstPorta = pac.srcPorta; }
  return r;
}

function casaRegra(rg, entrada, pac, dp) {
  if (rg.protocolo && rg.protocolo !== pac.protocolo) return false;
  if (rg.porta !== undefined && (pac.protocolo === 'icmp' || rg.porta !== dp)) return false;
  if (rg.entrada && rg.entrada !== entrada) return false;
  if (rg.origem && !naRede(pac.srcIP, rg.origem)) return false;
  if (rg.destino && !naRede(pac.dstIP, rg.destino)) return false;
  // "novaConexao": só vale para conexões novas. Respostas já passaram antes (firewall com estado).
  return true;
}

export { BROADCAST };
