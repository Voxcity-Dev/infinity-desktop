import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseDn } from 'builder-util-runtime'
import { afterEach, describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const require = createRequire(import.meta.url)

const SUBJECT_CERTUM_REAL =
  'CN=VOXCITY TECNOLOGIA LTDA, O=VOXCITY TECNOLOGIA LTDA, L=Sideropolis, S=Santa Catarina, C=BR'
const PUBLISHER_CONFIGURADO =
  'CN=VOXCITY TECNOLOGIA LTDA, O=VOXCITY TECNOLOGIA LTDA, C=BR'

function casaPublisherComoElectronUpdater(publisherNames: string[], subjectStr: string): boolean {
  const subject = parseDn(subjectStr)
  for (const name of publisherNames) {
    const dn = parseDn(name)
    if (dn.size > 0) {
      const todasChaves = Array.from(dn.keys())
      if (todasChaves.every((key) => dn.get(key) === subject.get(key))) {
        return true
      }
    } else if (name === subject.get('CN')) {
      return true
    }
  }
  return false
}

describe('assinatura digital Windows (electron-builder + electron-updater)', () => {
  it('declara signtoolOptions.publisherName e signingHashAlgorithms SHA-256 em electron-builder.yml', () => {
    const yml = readFileSync(resolve(ROOT, 'electron-builder.yml'), 'utf8')

    expect(yml).toContain('signtoolOptions:')
    expect(yml).toContain('signingHashAlgorithms:')
    expect(yml).toContain('- sha256')
    expect(yml).toContain(`- "${PUBLISHER_CONFIGURADO}"`)
  })

  it('valida o Subject real do certificado Certum via parseDn e rejeita editores divergentes', () => {
    expect(casaPublisherComoElectronUpdater([PUBLISHER_CONFIGURADO], SUBJECT_CERTUM_REAL)).toBe(true)
    // Sobrevive a eventual variacao de cidade/estado na renovacao, mantendo CN + O + C
    expect(
      casaPublisherComoElectronUpdater(
        [PUBLISHER_CONFIGURADO],
        'CN=VOXCITY TECNOLOGIA LTDA, O=VOXCITY TECNOLOGIA LTDA, L=Criciuma, S=SC, C=BR',
      ),
    ).toBe(true)
    // Controle negativo: CN diferente ou pais diferente devem ser rejeitados
    expect(
      casaPublisherComoElectronUpdater(
        [PUBLISHER_CONFIGURADO],
        'CN=OUTRA EMPRESA LTDA, O=OUTRA EMPRESA LTDA, C=BR',
      ),
    ).toBe(false)
    expect(
      casaPublisherComoElectronUpdater(
        [PUBLISHER_CONFIGURADO],
        'CN=VOXCITY TECNOLOGIA LTDA, O=VOXCITY TECNOLOGIA LTDA, C=US',
      ),
    ).toBe(false)
  })
})

describe('scripts/windows/sign-hook.cjs', () => {
  const envOriginal = { ...process.env }
  const dirsTemp: string[] = []

  afterEach(() => {
    for (const chave of [
      'INFINITY_SIGN_HOOK_MODE',
      'INFINITY_UNINSTALLER_CAPTURE_PATH',
      'INFINITY_SIGNED_UNINSTALLER_PATH',
      'INFINITY_SIGN_HOOK_MARKER',
    ]) {
      if (envOriginal[chave] === undefined) {
        delete process.env[chave]
      } else {
        process.env[chave] = envOriginal[chave]
      }
    }
    while (dirsTemp.length > 0) {
      const dir = dirsTemp.pop()
      if (dir) rmSync(dir, { recursive: true, force: true })
    }
  })

  function criarTmp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'infinity-sign-hook-'))
    dirsTemp.push(dir)
    return dir
  }

  it('captura e reinjeta __uninstaller.exe ignorando outros binarios', async () => {
    const signHook = require(resolve(ROOT, 'scripts/windows/sign-hook.cjs'))
    expect(typeof signHook).toBe('function')
    expect(signHook.sign).toBe(signHook)
    expect(signHook.default).toBe(signHook)

    const dir = criarTmp()
    const gerado = join(dir, 'Infinity-Setup.__uninstaller.exe')
    const outro = join(dir, 'Infinity.exe')
    const capturado = join(dir, 'staging', 'Uninstall-Infinity.exe')
    const marcadorCaptura = join(dir, 'captured.ok')
    const marcadorInjecao = join(dir, 'injected.ok')

    writeFileSync(gerado, 'MZ-uninstaller-unsigned')
    writeFileSync(outro, 'MZ-app')

    // Modo capture-uninstaller
    process.env.INFINITY_SIGN_HOOK_MODE = 'capture-uninstaller'
    process.env.INFINITY_UNINSTALLER_CAPTURE_PATH = capturado
    process.env.INFINITY_SIGN_HOOK_MARKER = marcadorCaptura

    await signHook({ path: outro })
    expect(() => readFileSync(capturado)).toThrow()

    await signHook({ path: gerado })
    expect(readFileSync(capturado, 'utf8')).toBe('MZ-uninstaller-unsigned')
    expect(readFileSync(marcadorCaptura, 'utf8')).toContain('captured:')

    // Simula assinatura no Job 2 e reinjecao no Job 3
    const assinado = join(dir, 'signed', 'Uninstall-Infinity.exe')
    writeFileSync(capturado, 'MZ-uninstaller-signed-by-certum')
    writeFileSync(gerado, 'MZ-uninstaller-fresh-unsigned')

    process.env.INFINITY_SIGN_HOOK_MODE = 'inject-uninstaller'
    process.env.INFINITY_SIGNED_UNINSTALLER_PATH = capturado
    process.env.INFINITY_SIGN_HOOK_MARKER = marcadorInjecao

    await signHook({ path: gerado })
    expect(readFileSync(gerado, 'utf8')).toBe('MZ-uninstaller-signed-by-certum')
    expect(readFileSync(marcadorInjecao, 'utf8')).toContain('injected:')

    // Falha se uninstaller assinado nao existir
    process.env.INFINITY_SIGNED_UNINSTALLER_PATH = assinado
    await expect(signHook({ path: gerado })).rejects.toThrow('ausente ou vazio')
  })

  it('e no-op sem modo definido e falha com modo desconhecido', async () => {
    const signHook = require(resolve(ROOT, 'scripts/windows/sign-hook.cjs'))
    delete process.env.INFINITY_SIGN_HOOK_MODE
    await expect(signHook({ path: 'C:\\tmp\\Infinity-Setup.__uninstaller.exe' })).resolves.toBeUndefined()

    process.env.INFINITY_SIGN_HOOK_MODE = 'modo-invalido'
    await expect(signHook({ path: 'C:\\tmp\\Infinity-Setup.__uninstaller.exe' })).rejects.toThrow(
      'INFINITY_SIGN_HOOK_MODE invalido',
    )
  })
})
