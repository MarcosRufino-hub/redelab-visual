// Contas de IP: texto <-> número, máscara, "este IP está nesta rede?".
// Tudo em números de 32 bits sem sinal (>>> 0).

/** '192.168.10.11' -> número, ou null se não for um IPv4 válido. */
export function ipParaNum(texto) {
  if (typeof texto !== 'string') return null;
  const partes = texto.trim().split('.');
  if (partes.length !== 4) return null;
  let n = 0;
  for (const p of partes) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = (n * 256) + v;
  }
  return n >>> 0;
}

export function numParaIp(n) {
  n >>>= 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function ehIp(texto) {
  return ipParaNum(texto) !== null;
}

export function mascaraNum(prefixo) {
  return prefixo === 0 ? 0 : (0xffffffff << (32 - prefixo)) >>> 0;
}

export function mascaraTexto(prefixo) {
  return numParaIp(mascaraNum(prefixo));
}

/**
 * '192.168.10.11/24' -> { ip, prefixo, mascara, rede, cidrRede }
 * ou null se inválido. IP sem '/' vale como /32.
 */
export function lerCidr(texto) {
  if (typeof texto !== 'string') return null;
  const [ipTxt, prefTxt, ...resto] = texto.trim().split('/');
  if (resto.length) return null;
  const ipN = ipParaNum(ipTxt);
  if (ipN === null) return null;
  let prefixo = 32;
  if (prefTxt !== undefined) {
    if (!/^\d{1,2}$/.test(prefTxt)) return null;
    prefixo = Number(prefTxt);
    if (prefixo > 32) return null;
  }
  const mascara = mascaraNum(prefixo);
  const redeN = (ipN & mascara) >>> 0;
  return {
    ip: numParaIp(ipN),
    ipNum: ipN,
    prefixo,
    mascara: numParaIp(mascara),
    rede: numParaIp(redeN),
    redeNum: redeN,
    cidrRede: `${numParaIp(redeN)}/${prefixo}`,
  };
}

/** O IP está dentro da rede (CIDR)? */
export function naRede(ip, cidr) {
  const ipN = typeof ip === 'number' ? ip : ipParaNum(ip);
  const c = typeof cidr === 'string' ? lerCidr(cidr) : cidr;
  if (ipN === null || !c) return false;
  return ((ipN & mascaraNum(c.prefixo)) >>> 0) === c.redeNum;
}

/** '192.168.10.100-192.168.10.150' -> [números], ou null. */
export function lerFaixa(texto) {
  if (typeof texto !== 'string') return null;
  const [a, b] = texto.split('-').map((s) => ipParaNum(s));
  if (a === null || b === null || a === undefined || b === undefined || a > b) return null;
  return { inicio: a, fim: b };
}
