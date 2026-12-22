'use strict'

/**
 * Hook customizado de assinatura do electron-builder para isolar o desinstalador NSIS
 * (`*__uninstaller.exe`) sem expor CERTUM_OTP a jobs que executam npm/electron-builder.
 *
 * Modos (env INFINITY_SIGN_HOOK_MODE):
 * - ausente/vazio: no-op (builds locais sem assinatura)
 * - capture-uninstaller (Job 1): copia o `__uninstaller.exe` gerado para
 *   INFINITY_UNINSTALLER_CAPTURE_PATH para ser assinado no Job 2 (windows-signing)
 * - inject-uninstaller (Job 3): substitui o `__uninstaller.exe` gerado pelo arquivo
 *   ja assinado em INFINITY_SIGNED_UNINSTALLER_PATH antes do makensis final
 */

const fs = require('node:fs')
const path = require('node:path')

function ehUninstaller(filePath) {
  return path.basename(filePath).toLowerCase().endsWith('__uninstaller.exe')
}

function gravarMarcador(caminhoMarcador, conteudo) {
  if (!caminhoMarcador) return
  fs.mkdirSync(path.dirname(caminhoMarcador), { recursive: true })
  fs.writeFileSync(caminhoMarcador, `${conteudo}\n`, 'utf8')
}

async function sign(configuration) {
  const mode = (process.env.INFINITY_SIGN_HOOK_MODE || '').trim()
  if (!mode) {
    return
  }

  const targetPath = configuration && configuration.path
  if (!targetPath) {
    throw new Error('sign-hook: configuration.path ausente')
  }

  if (mode !== 'capture-uninstaller' && mode !== 'inject-uninstaller') {
    throw new Error(`sign-hook: INFINITY_SIGN_HOOK_MODE invalido: ${mode}`)
  }

  if (!ehUninstaller(targetPath)) {
    return
  }

  if (mode === 'capture-uninstaller') {
    const capturePath = (process.env.INFINITY_UNINSTALLER_CAPTURE_PATH || '').trim()
    if (!capturePath) {
      throw new Error('sign-hook: INFINITY_UNINSTALLER_CAPTURE_PATH ausente em modo capture-uninstaller')
    }
    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).size <= 0) {
      throw new Error(`sign-hook: uninstaller de origem ausente ou vazio: ${targetPath}`)
    }
    fs.mkdirSync(path.dirname(capturePath), { recursive: true })
    fs.copyFileSync(targetPath, capturePath)
    const size = fs.statSync(capturePath).size
    gravarMarcador(process.env.INFINITY_SIGN_HOOK_MARKER, `captured:${capturePath}:${size}`)
    console.log(`[sign-hook] uninstaller capturado: ${targetPath} -> ${capturePath} (${size} B)`)
    return
  }

  // inject-uninstaller
  const signedPath = (process.env.INFINITY_SIGNED_UNINSTALLER_PATH || '').trim()
  if (!signedPath) {
    throw new Error('sign-hook: INFINITY_SIGNED_UNINSTALLER_PATH ausente em modo inject-uninstaller')
  }
  if (!fs.existsSync(signedPath) || fs.statSync(signedPath).size <= 0) {
    throw new Error(`sign-hook: uninstaller assinado ausente ou vazio: ${signedPath}`)
  }
  fs.copyFileSync(signedPath, targetPath)
  const size = fs.statSync(targetPath).size
  gravarMarcador(process.env.INFINITY_SIGN_HOOK_MARKER, `injected:${signedPath}->${targetPath}:${size}`)
  console.log(`[sign-hook] uninstaller assinado injetado: ${signedPath} -> ${targetPath} (${size} B)`)
}

module.exports = sign
module.exports.sign = sign
module.exports.default = sign
