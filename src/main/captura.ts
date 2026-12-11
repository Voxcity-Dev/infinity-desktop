import { BrowserWindow, desktopCapturer, ipcMain, session, webContents } from 'electron'
import { ehDoApp } from './navegacao'
import { soDoApp } from './origem'
import { updateCapturaState, type EstadoDaCaptura } from './tray'

// Captura de reunião do computador: o site grava o áudio do sistema (Zoom,
// Teams, presencial) junto com o microfone. O getDisplayMedia do site só é
// atendido quando o PRÓPRIO site armou o pedido pela ponte um instante antes:
// página de fora não grava a tela calada.

const VALIDADE_DO_PEDIDO_MS = 10_000

export type PedidoDeCaptura = { video: true; audio: 'loopback' | null }

/** O que a casca entrega ao getDisplayMedia: nada sem pedido armado; no Linux, sem loopback. */
export function pedidoDeCaptura(armada: boolean, plataforma: NodeJS.Platform): PedidoDeCaptura | null {
  if (!armada) return null
  return { video: true, audio: plataforma === 'linux' ? null : 'loopback' }
}

const ESTADOS: readonly EstadoDaCaptura[] = ['parada', 'gravando', 'pausada']

export function setupCapturaDeReuniao(
  enderecoDoApp: string,
  janela: () => BrowserWindow | null,
): void {
  // webContents.id → instante em que o pedido expira.
  const armados = new Map<number, number>()

  ipcMain.handle(
    'captura-armar',
    soDoApp(enderecoDoApp, (event) => {
      armados.set(event.sender.id, Date.now() + VALIDADE_DO_PEDIDO_MS)
      return { loopback: pedidoDeCaptura(true, process.platform)?.audio === 'loopback' }
    }),
  )

  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const frame = request.frame
    const origem = frame ? webContents.fromFrame(frame) : undefined
    const expira = origem ? armados.get(origem.id) : undefined
    if (origem) armados.delete(origem.id)
    const armada = !!expira && expira > Date.now() && !!frame && ehDoApp(frame.url, enderecoDoApp)
    const pedido = pedidoDeCaptura(armada, process.platform)
    if (!pedido) {
      callback({})
      return
    }
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((fontes) => {
        if (!fontes[0]) {
          callback({})
          return
        }
        callback(pedido.audio ? { video: fontes[0], audio: pedido.audio } : { video: fontes[0] })
      })
      .catch((erro) => {
        console.warn('[captura] sem fonte de tela:', erro)
        callback({})
      })
  })

  ipcMain.on(
    'captura-estado',
    soDoApp(enderecoDoApp, (_event, estado: unknown) => {
      const win = janela()
      if (!win || !ESTADOS.includes(estado as EstadoDaCaptura)) return
      updateCapturaState(estado as EstadoDaCaptura, win)
    }),
  )
}
