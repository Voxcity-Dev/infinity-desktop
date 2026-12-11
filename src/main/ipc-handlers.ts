import { app, ipcMain, Notification, dialog, BrowserWindow, shell } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { writeFile } from 'fs/promises'
import { join } from 'path'
import { soDoApp } from './origem'
import { salvarAoLado } from './ao-lado'
import {
  RegistroDeFichasDeAviso,
  chaveCacheAvatar,
  deveUsarToastNativo,
  gerarPngAvatar,
  montarToastDeAviso,
  normalizarOpcoesDeAviso,
  type AvatarDeAviso,
  type OpcoesDeAvisoBrutas,
} from './aviso-windows'

const registroDeFichasDeAviso = new RegistroDeFichasDeAviso()
const avataresCacheados = new Set<string>()

function obterCaminhoAvatar(avatar: AvatarDeAviso): string | undefined {
  try {
    const pasta = join(app.getPath('userData'), 'toast-avatars')
    const chave = chaveCacheAvatar(avatar)
    const arquivo = join(pasta, `${chave}.png`)
    if (!avataresCacheados.has(arquivo)) {
      if (!existsSync(arquivo)) {
        mkdirSync(pasta, { recursive: true })
        writeFileSync(arquivo, gerarPngAvatar(avatar))
      }
      avataresCacheados.add(arquivo)
    }
    return arquivo
  } catch (erro) {
    console.warn('[toast-avatar] falha ao gerar PNG de avatar:', erro)
    return undefined
  }
}

export function tratarLinkDeAviso(
  acao: string,
  ficha: string | undefined,
  mostrarJanela: () => void,
): void {
  const resultado = registroDeFichasDeAviso.consumir(ficha, acao)
  if (!resultado) {
    console.warn('[deep-link] ação de aviso sem ficha válida: ignorada')
    if (acao === 'abrir') mostrarJanela()
    return
  }

  if (resultado.bringToFront) mostrarJanela()

  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return

  if (resultado.tipo === 'abrir') {
    win.webContents.send('notification-clicked', resultado.tag)
  } else {
    win.webContents.send('notification-action', {
      tag: resultado.tag,
      action: resultado.action,
    })
  }
}

export function setupIpcHandlers(enderecoDoApp: string): void {
  // --- Native Notifications ---
  ipcMain.handle(
    'show-notification',
    soDoApp(
      enderecoDoApp,
      (_event, title: string, body: string, options?: OpcoesDeAvisoBrutas) => {
        const opcoes = normalizarOpcoesDeAviso(title, body, options)

        if (deveUsarToastNativo(opcoes)) {
          const ficha = registroDeFichasDeAviso.registrar({
            tag: opcoes.tag,
            actions: opcoes.actions,
          })
          const caminhoAvatar = opcoes.avatar ? obterCaminhoAvatar(opcoes.avatar) : undefined
          const toastXml = montarToastDeAviso(opcoes, ficha, caminhoAvatar)
          const notification = new Notification({ toastXml })
          notification.show()
          return
        }

        const notification = new Notification({
          title: opcoes.title,
          body: opcoes.body,
          silent: opcoes.silent,
          icon: undefined, // Uses app icon by default
        })
        notification.show()

        notification.on('click', () => {
          const win = BrowserWindow.getAllWindows()[0]
          if (win) {
            if (win.isMinimized()) win.restore()
            win.show()
            win.focus()
            // Notify renderer that this notification was clicked
            win.webContents.send('notification-clicked', opcoes.tag)
          }
        })
      },
    ),
  )

  // --- File Save Dialog ---
  ipcMain.handle(
    'save-file',
    soDoApp(
      enderecoDoApp,
      async (
        _event,
        buffer: ArrayBuffer,
        defaultName: string,
        filters?: { name: string; extensions: string[] }[],
      ) => {
        const win = BrowserWindow.getFocusedWindow()
        if (!win) return { canceled: true }

        const result = await dialog.showSaveDialog(win, {
          defaultPath: defaultName,
          filters: filters ?? [{ name: 'Todos os arquivos', extensions: ['*'] }],
        })

        if (result.canceled || !result.filePath) return { canceled: true }

        await writeFile(result.filePath, Buffer.from(buffer))
        return { canceled: false, filePath: result.filePath }
      },
    ),
  )

  // --- Conversor no computador ---
  // O arquivo solto na janela converte no storage e o novo nasce ao lado do
  // original no PC. O preload resolve a pasta pelo arquivo solto; o "Mostrar na
  // pasta" só abre o que a casca gravou nesta sessão.
  const gravadosAoLado = new Set<string>()
  ipcMain.handle(
    'salvar-ao-lado',
    soDoApp(enderecoDoApp, (_event, original: unknown, nome: unknown, bytes: unknown) =>
      salvarAoLado(original, nome, bytes, gravadosAoLado),
    ),
  )
  ipcMain.on(
    'mostrar-na-pasta',
    soDoApp(enderecoDoApp, (_event, caminho: unknown) => {
      if (typeof caminho === 'string' && gravadosAoLado.has(caminho)) shell.showItemInFolder(caminho)
    }),
  )

  // --- Confirm Dialog (native OS) ---
  ipcMain.handle(
    'show-confirm-dialog',
    soDoApp(enderecoDoApp, async (_event, title: string, message: string) => {
      const win = BrowserWindow.getFocusedWindow()
      if (!win) return false

      const result = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Sim', 'Não'],
        defaultId: 1,
        cancelId: 1,
        title,
        message,
      })
      return result.response === 0
    }),
  )

  // --- Window Title ---
  ipcMain.on(
    'set-title',
    soDoApp(enderecoDoApp, (event, title: string) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (win) win.setTitle(title)
    }),
  )

  // --- Bloqueio de captura (#32852) ---
  // O "ver uma vez" do chat liga enquanto o visor está aberto: print e gravação
  // do sistema saem com a janela preta (Windows e macOS).
  ipcMain.on(
    'protecao-de-captura',
    soDoApp(enderecoDoApp, (event, ligada: boolean) => {
      BrowserWindow.fromWebContents(event.sender)?.setContentProtection(ligada === true)
    }),
  )

  // --- App Info ---
  ipcMain.handle('get-app-version', () => {
    return app.getVersion()
  })

  ipcMain.handle('is-electron', () => true)
}
