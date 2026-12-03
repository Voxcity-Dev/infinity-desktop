import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  BrowserWindow: class {},
  desktopCapturer: {},
  ipcMain: {},
  session: {},
  webContents: {},
  Tray: class {},
  Menu: {},
  nativeImage: {},
  app: {},
}))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))

const { pedidoDeCaptura } = await import('./captura')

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
