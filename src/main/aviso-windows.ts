import { randomBytes } from 'crypto'
import { deflateSync } from 'zlib'

// Notificações nativas do Windows 11 (ToastGeneric): avatar circular PNG 96x96,
// rodapé de atribuição e botões de ação que voltam ao app por protocolo
// infinity://aviso/<id>?f=<ficha>, funcionando mesmo com a janela na bandeja.

export type CategoriaDeAviso = 'email' | 'chat' | 'fila'

export interface AvatarDeAviso {
  initials?: string
  category?: CategoriaDeAviso
}

export interface AcaoDeAviso {
  id: string
  label: string
  bringToFront: boolean
}

export interface OpcoesDeAvisoBrutas {
  silent?: boolean
  tag?: string
  attribution?: string
  avatar?: { initials?: string; category?: CategoriaDeAviso }
  actions?: Array<{ id: string; label: string; bringToFront?: boolean }>
}

export interface OpcoesDeAvisoNormalizadas {
  title: string
  body: string
  silent: boolean
  tag?: string
  attribution?: string
  avatar?: AvatarDeAviso
  actions: AcaoDeAviso[]
}

const LIMITE_TITULO = 200
const LIMITE_CORPO = 500
const LIMITE_CURTO = 120
const LIMITE_BOTAO = 60
const MAX_ACOES = 5
const CATEGORIAS: readonly CategoriaDeAviso[] = ['email', 'chat', 'fila']
const ID_ACAO_VALIDO = /^[a-z0-9_-]{1,32}$/

function limparTexto(valor: unknown, limite: number): string {
  return typeof valor === 'string' ? valor.trim().slice(0, limite) : ''
}

function normalizarIniciais(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined
  const limpo = valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 2)
  return limpo || undefined
}

export function normalizarOpcoesDeAviso(
  title: unknown,
  body: unknown,
  bruto?: unknown,
): OpcoesDeAvisoNormalizadas {
  const op = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>
  const tag = limparTexto(op.tag, LIMITE_CURTO) || undefined
  const attribution = limparTexto(op.attribution, LIMITE_CURTO) || undefined

  let avatar: AvatarDeAviso | undefined
  if (op.avatar && typeof op.avatar === 'object') {
    const a = op.avatar as Record<string, unknown>
    const category = CATEGORIAS.includes(a.category as CategoriaDeAviso)
      ? (a.category as CategoriaDeAviso)
      : undefined
    const initials = normalizarIniciais(a.initials)
    if (category || initials) {
      avatar = { ...(initials ? { initials } : {}), ...(category ? { category } : {}) }
    }
  }

  const actions: AcaoDeAviso[] = []
  if (Array.isArray(op.actions)) {
    const vistos = new Set<string>()
    for (const item of op.actions) {
      if (actions.length >= MAX_ACOES) break
      if (!item || typeof item !== 'object') continue
      const a = item as Record<string, unknown>
      const id = typeof a.id === 'string' ? a.id.trim() : ''
      const label = limparTexto(a.label, LIMITE_BOTAO)
      if (!ID_ACAO_VALIDO.test(id) || id === 'abrir' || !label || vistos.has(id)) continue
      vistos.add(id)
      actions.push({ id, label, bringToFront: a.bringToFront !== false })
    }
  }

  return {
    title: limparTexto(title, LIMITE_TITULO) || 'Infinity',
    body: limparTexto(body, LIMITE_CORPO),
    silent: op.silent === true,
    ...(tag ? { tag } : {}),
    ...(attribution ? { attribution } : {}),
    ...(avatar ? { avatar } : {}),
    actions,
  }
}

export function deveUsarToastNativo(
  opcoes: OpcoesDeAvisoNormalizadas,
  plataforma: NodeJS.Platform = process.platform,
): boolean {
  if (plataforma !== 'win32') return false
  return Boolean(opcoes.attribution || opcoes.avatar || opcoes.actions.length > 0)
}

function xml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function montarToastDeAviso(
  opcoes: OpcoesDeAvisoNormalizadas,
  ficha: string,
  caminhoAvatar?: string,
): string {
  const linkPara = (acao: string) => `infinity://aviso/${acao}?f=${encodeURIComponent(ficha)}`
  const partes: string[] = [
    `<toast launch="${xml(linkPara('abrir'))}" activationType="protocol">`,
    '<visual><binding template="ToastGeneric">',
  ]

  if (caminhoAvatar) {
    partes.push(
      `<image placement="appLogoOverride" hint-crop="circle" src="${xml(caminhoAvatar)}"/>`,
    )
  }

  partes.push(`<text>${xml(opcoes.title)}</text>`)
  if (opcoes.body) {
    partes.push(`<text>${xml(opcoes.body)}</text>`)
  }
  if (opcoes.attribution) {
    partes.push(`<text placement="attribution">${xml(opcoes.attribution)}</text>`)
  }
  partes.push('</binding></visual>')

  if (opcoes.actions.length > 0) {
    partes.push('<actions>')
    for (const acao of opcoes.actions) {
      partes.push(
        `<action content="${xml(acao.label)}" arguments="${xml(linkPara(acao.id))}" activationType="protocol"/>`,
      )
    }
    partes.push('</actions>')
  }

  if (opcoes.silent) {
    partes.push('<audio silent="true"/>')
  }

  partes.push('</toast>')
  return partes.join('')
}

export interface EntradaDeFicha {
  tag?: string
  actions: ReadonlyArray<Pick<AcaoDeAviso, 'id' | 'bringToFront'>>
  expiraEm: number
}

export type ResultadoConsumoFicha =
  | { tipo: 'abrir'; tag?: string; bringToFront: true }
  | { tipo: 'acao'; tag?: string; action: string; bringToFront: boolean }

const TTL_PADRAO_MS = 10 * 60 * 1000
const MAX_FICHAS_PADRAO = 50

export class RegistroDeFichasDeAviso {
  private readonly fichas = new Map<string, EntradaDeFicha>()
  private readonly ttlMs: number
  private readonly max: number
  private readonly agora: () => number

  constructor(opcoes?: { ttlMs?: number; max?: number; agora?: () => number }) {
    this.ttlMs = opcoes?.ttlMs ?? TTL_PADRAO_MS
    this.max = opcoes?.max ?? MAX_FICHAS_PADRAO
    this.agora = opcoes?.agora ?? Date.now
  }

  private limparExpiradas(agoraMs: number): void {
    for (const [chave, entrada] of this.fichas) {
      if (agoraMs > entrada.expiraEm) this.fichas.delete(chave)
    }
  }

  registrar(
    dados: { tag?: string; actions: ReadonlyArray<Pick<AcaoDeAviso, 'id' | 'bringToFront'>> },
    fichaFixa?: string,
  ): string {
    const agoraMs = this.agora()
    this.limparExpiradas(agoraMs)

    while (this.fichas.size >= this.max) {
      const maisAntiga = this.fichas.keys().next().value
      if (!maisAntiga) break
      this.fichas.delete(maisAntiga)
    }

    const ficha = fichaFixa || randomBytes(16).toString('hex')
    this.fichas.set(ficha, {
      tag: dados.tag,
      actions: dados.actions.map((a) => ({ id: a.id, bringToFront: a.bringToFront })),
      expiraEm: agoraMs + this.ttlMs,
    })
    return ficha
  }

  consumir(ficha: string | undefined, acao: string): ResultadoConsumoFicha | null {
    if (!ficha) return null
    const entrada = this.fichas.get(ficha)
    if (!entrada) return null

    if (this.agora() > entrada.expiraEm) {
      this.fichas.delete(ficha)
      return null
    }

    if (acao === 'abrir') {
      this.fichas.delete(ficha)
      return { tipo: 'abrir', tag: entrada.tag, bringToFront: true }
    }

    const declarada = entrada.actions.find((a) => a.id === acao)
    if (!declarada) return null

    this.fichas.delete(ficha)
    return {
      tipo: 'acao',
      tag: entrada.tag,
      action: declarada.id,
      bringToFront: declarada.bringToFront,
    }
  }

  get tamanho(): number {
    return this.fichas.size
  }
}

// --- Geração de PNG 96x96 puro em Node (zlib) para o avatar do toast ---

const TAMANHO_AVATAR = 96

const CORES_CATEGORIA: Record<CategoriaDeAviso, readonly [number, number, number]> = {
  email: [0x1f, 0x7d, 0x5e], // #1f7d5e
  chat: [0x15, 0x80, 0x3d], // #15803d
  fila: [0xbd, 0x67, 0x05], // #bd6705
}

// Fonte bitmap 5x7 para iniciais (A-Z e 0-9).
const GLIFOS_5X7: Record<string, readonly string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
}

// Ícones 9x9 para quando não há iniciais (envelope, balão de chat, sino de fila).
const ICONES_CATEGORIA: Record<CategoriaDeAviso, readonly string[]> = {
  email: [
    '000000000',
    '111111111',
    '110000011',
    '101000101',
    '100101001',
    '100010001',
    '100000001',
    '111111111',
    '000000000',
  ],
  chat: [
    '011111110',
    '111111111',
    '111111111',
    '111111111',
    '111111111',
    '011111110',
    '001100000',
    '011000000',
    '000000000',
  ],
  fila: [
    '000010000',
    '000111000',
    '001111100',
    '001111100',
    '001111100',
    '011111110',
    '111111111',
    '000111000',
    '000010000',
  ],
}

const TABELA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = TABELA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function blocoPng(tipo: string, dados: Buffer): Buffer {
  const tipoBuf = Buffer.from(tipo, 'ascii')
  const tamanho = Buffer.alloc(4)
  tamanho.writeUInt32BE(dados.length, 0)
  const corpo = Buffer.concat([tipoBuf, dados])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(corpo), 0)
  return Buffer.concat([tamanho, corpo, crc])
}

function pintarMatriz(
  pixels: Uint8Array,
  matriz: readonly string[],
  origemX: number,
  origemY: number,
  escala: number,
): void {
  for (let y = 0; y < matriz.length; y++) {
    const linha = matriz[y]
    for (let x = 0; x < linha.length; x++) {
      if (linha[x] !== '1') continue
      for (let dy = 0; dy < escala; dy++) {
        const py = origemY + y * escala + dy
        if (py < 0 || py >= TAMANHO_AVATAR) continue
        for (let dx = 0; dx < escala; dx++) {
          const px = origemX + x * escala + dx
          if (px < 0 || px >= TAMANHO_AVATAR) continue
          const idx = py * (1 + TAMANHO_AVATAR * 4) + 1 + px * 4
          pixels[idx] = 255
          pixels[idx + 1] = 255
          pixels[idx + 2] = 255
          pixels[idx + 3] = 255
        }
      }
    }
  }
}

export function chaveCacheAvatar(avatar: AvatarDeAviso): string {
  const cat = avatar.category ?? 'email'
  const ini = normalizarIniciais(avatar.initials) ?? 'icon'
  return `${cat}-${ini}`
}

export function gerarPngAvatar(avatar: AvatarDeAviso): Buffer {
  const categoria: CategoriaDeAviso = avatar.category ?? 'email'
  const [r, g, b] = CORES_CATEGORIA[categoria]
  const stride = 1 + TAMANHO_AVATAR * 4
  const pixels = new Uint8Array(stride * TAMANHO_AVATAR)

  for (let y = 0; y < TAMANHO_AVATAR; y++) {
    const base = y * stride
    pixels[base] = 0 // filtro PNG: None
    for (let x = 0; x < TAMANHO_AVATAR; x++) {
      const idx = base + 1 + x * 4
      pixels[idx] = r
      pixels[idx + 1] = g
      pixels[idx + 2] = b
      pixels[idx + 3] = 255
    }
  }

  const iniciais = normalizarIniciais(avatar.initials)
  const glifos = iniciais
    ? [...iniciais].map((ch) => GLIFOS_5X7[ch]).filter((g): g is readonly string[] => Boolean(g))
    : []

  if (glifos.length > 0) {
    const escala = glifos.length === 1 ? 6 : 5
    const espaco = glifos.length > 1 ? escala : 0
    const larguraTotal = glifos.length * 5 * escala + espaco
    const alturaTotal = 7 * escala
    const inicioX = Math.floor((TAMANHO_AVATAR - larguraTotal) / 2)
    const inicioY = Math.floor((TAMANHO_AVATAR - alturaTotal) / 2)
    glifos.forEach((glifo, i) => {
      pintarMatriz(pixels, glifo, inicioX + i * (5 * escala + espaco), inicioY, escala)
    })
  } else {
    const icone = ICONES_CATEGORIA[categoria]
    const escala = 5
    const tamanho = 9 * escala
    const inicio = Math.floor((TAMANHO_AVATAR - tamanho) / 2)
    pintarMatriz(pixels, icone, inicio, inicio, escala)
  }

  const assinatura = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(TAMANHO_AVATAR, 0)
  ihdr.writeUInt32BE(TAMANHO_AVATAR, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const idat = deflateSync(Buffer.from(pixels))
  return Buffer.concat([
    assinatura,
    blocoPng('IHDR', ihdr),
    blocoPng('IDAT', idat),
    blocoPng('IEND', Buffer.alloc(0)),
  ])
}
