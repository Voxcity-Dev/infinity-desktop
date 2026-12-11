import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// O electron inteiro é falso: os handlers que a casca registra ficam guardados e o
// teste faz o papel do site (ponte e getDisplayMedia) e do clique na bandeja. A
// plataforma é trocada no process.platform: na VPS (Linux) não há loopback, e é
// assim que o caminho do Windows e do macOS roda.
const h = vi.hoisted(() => ({
  invoke: new Map<string, (...a: unknown[]) => unknown>(),
  on: new Map<string, (...a: unknown[]) => unknown>(),
  display: null as null | ((req: { frame: unknown }, cb: (s: unknown) => void) => void),
  fontes: [] as unknown[],
  porFrame: new Map<unknown, { id: number }>(),
  menus: [] as { label?: string; type?: string; click?: () => void }[][],
}))

vi.mock('electron', () => ({
  BrowserWindow: class {},
  desktopCapturer: { getSources: vi.fn(async () => h.fontes) },
  ipcMain: {
    handle: (canal: string, f: (...a: unknown[]) => unknown) => h.invoke.set(canal, f),
    on: (canal: string, f: (...a: unknown[]) => unknown) => h.on.set(canal, f),
  },
  session: {
    defaultSession: {
      setDisplayMediaRequestHandler: (f: typeof h.display) => {
        h.display = f
      },
    },
  },
  webContents: { fromFrame: (frame: unknown) => h.porFrame.get(frame) },
  Tray: class {
    setToolTip() {}
    on() {}
    setContextMenu(menu: (typeof h.menus)[number]) {
      h.menus.push(menu)
    }
  },
  Menu: { buildFromTemplate: (t: unknown) => t },
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
  app: { quit: vi.fn() },
}))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: true } }))

const { pedidoDeCaptura, setupCapturaDeReuniao } = await import('./captura')
const { createTray } = await import('./tray')

const APP = 'https://infinity.voxcity.com.br'
const TELA = { id: 'screen:0:0', name: 'Tela inteira' }
const JANELA = 7

const doSite = { sender: { id: JANELA }, senderFrame: { url: `${APP}/relatorios/videoconferencia/historico` } }
const deFora = { sender: { id: 9 }, senderFrame: { url: 'https://golpe.example/captura' } }
const quadroDoSite = { url: `${APP}/relatorios/videoconferencia/historico` }
const quadroDeFora = { url: 'https://golpe.example/captura' }

const armar = (evento = doSite) => h.invoke.get('captura-armar')!(evento)
const getDisplayMedia = (frame: unknown) => new Promise((pronto) => h.display!({ frame }, pronto))
const avisar = (estado: unknown, evento = doSite) => h.on.get('captura-estado')!(evento, estado)

const plataformaReal = Object.getOwnPropertyDescriptor(process, 'platform')!
const comoSe = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: p, configurable: true })

const send = vi.fn()
const janela = { webContents: { send }, isMinimized: () => false, restore() {}, show() {}, focus() {} }

beforeEach(() => {
  h.invoke.clear()
  h.on.clear()
  h.menus.length = 0
  h.fontes = [TELA]
  h.porFrame.clear()
  h.porFrame.set(quadroDoSite, { id: JANELA })
  h.porFrame.set(quadroDeFora, { id: JANELA })
  send.mockReset()
  setupCapturaDeReuniao(APP, () => janela as never)
})

afterEach(() => {
  Object.defineProperty(process, 'platform', plataformaReal)
  vi.restoreAllMocks()
})

describe('pedidoDeCaptura', () => {
  it('sem pedido armado pelo site, a casca não entrega tela nem som', () => {
    expect(pedidoDeCaptura(false, 'win32')).toBeNull()
    expect(pedidoDeCaptura(false, 'linux')).toBeNull()
  })

  it.each(['win32', 'darwin'] as const)('%s: tela + áudio do sistema (loopback)', (plataforma) => {
    expect(pedidoDeCaptura(true, plataforma)).toEqual({ video: true, audio: 'loopback' })
  })

  it('linux: sem loopback, o site segue só com o microfone', () => {
    expect(pedidoDeCaptura(true, 'linux')).toEqual({ video: true, audio: null })
  })
})

describe.each(['win32', 'darwin'] as const)('captura no %s (simulado)', (plataforma) => {
  beforeEach(() => comoSe(plataforma))

  it('o site arma e o getDisplayMedia recebe a tela com o áudio do sistema', async () => {
    expect(armar()).toEqual({ loopback: true })
    expect(await getDisplayMedia(quadroDoSite)).toEqual({ video: TELA, audio: 'loopback' })
  })

  it('o pedido armado vale uma vez só', async () => {
    armar()
    await getDisplayMedia(quadroDoSite)
    expect(await getDisplayMedia(quadroDoSite)).toEqual({})
  })

  it('sem armar, nada', async () => {
    expect(await getDisplayMedia(quadroDoSite)).toEqual({})
  })

  it('o pedido armado expira em 10 s', async () => {
    const agora = Date.now()
    const relogio = vi.spyOn(Date, 'now').mockReturnValue(agora)
    armar()
    relogio.mockReturnValue(agora + 10_001)
    expect(await getDisplayMedia(quadroDoSite)).toEqual({})
  })

  it('página de fora não arma e não grava', async () => {
    expect(armar(deFora)).toBeUndefined()
    expect(await getDisplayMedia(quadroDeFora)).toEqual({})
  })

  it('armado pelo site, mas o pedido vem de um quadro de fora na mesma janela: nada', async () => {
    armar()
    expect(await getDisplayMedia(quadroDeFora)).toEqual({})
  })

  it('sem tela para capturar, a casca recusa em vez de travar', async () => {
    h.fontes = []
    armar()
    expect(await getDisplayMedia(quadroDoSite)).toEqual({})
  })
})

describe('captura no linux', () => {
  beforeEach(() => comoSe('linux'))

  it('arma sem loopback e entrega só a tela (o site segue com o microfone)', async () => {
    expect(armar()).toEqual({ loopback: false })
    expect(await getDisplayMedia(quadroDoSite)).toEqual({ video: TELA })
  })
})

describe('bandeja da captura', () => {
  const itens = () => (h.menus.at(-1) ?? []).filter((i) => /captura/.test(i.label ?? ''))
  const clicar = (rotulo: string) => itens().find((i) => i.label === rotulo)!.click!()

  beforeEach(() => {
    createTray(janela as never)
  })

  it('gravando: Pausar e Encerrar mandam a ação ao site', () => {
    avisar('gravando')
    expect(itens().map((i) => i.label)).toEqual(['Pausar captura', 'Encerrar captura'])
    clicar('Pausar captura')
    expect(send).toHaveBeenLastCalledWith('captura-acao', 'pausar')
    clicar('Encerrar captura')
    expect(send).toHaveBeenLastCalledWith('captura-acao', 'encerrar')
  })

  it('pausada: Retomar e Encerrar; parada: some da bandeja', () => {
    avisar('pausada')
    expect(itens().map((i) => i.label)).toEqual(['Retomar captura', 'Encerrar captura'])
    clicar('Retomar captura')
    expect(send).toHaveBeenLastCalledWith('captura-acao', 'retomar')
    avisar('parada')
    expect(itens()).toEqual([])
  })

  it('estado inválido ou vindo de fora do app não mexe na bandeja', () => {
    const antes = h.menus.length
    avisar('apagar-tudo')
    avisar('gravando', deFora)
    expect(h.menus.length).toBe(antes)
  })
})
