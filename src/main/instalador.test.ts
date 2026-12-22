import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')

describe('instalador Windows (Vitrine One-Click)', () => {
  it('mantém resources/icon.png e src/renderer/public/icon.png sincronizados em PNG 512x512', () => {
    const iconeApp = readFileSync(resolve(ROOT, 'resources/icon.png'))
    const iconeRenderer = readFileSync(resolve(ROOT, 'src/renderer/public/icon.png'))

    // Assinatura PNG + dimensões IHDR
    expect(iconeApp.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true)
    expect(iconeApp.readUInt32BE(16)).toBe(512)
    expect(iconeApp.readUInt32BE(20)).toBe(512)
    expect(iconeApp.equals(iconeRenderer)).toBe(true)
  })

  it('gera resources/icon.ico multi-resolução (16..256px) para evitar serrilhado no Explorer', () => {
    const ico = readFileSync(resolve(ROOT, 'resources/icon.ico'))

    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1) // ICO
    const count = ico.readUInt16LE(4)
    expect(count).toBe(7)
    const tamanhos: number[] = []
    for (let i = 0; i < count; i++) {
      const off = 6 + i * 16
      tamanhos.push(ico[off] === 0 ? 256 : ico[off])
    }
    expect(tamanhos).toEqual([16, 24, 32, 48, 64, 128, 256])
  })

  it('gera resources/installer-vitrine.bmp como BMP 24-bit BI_RGB 840x680 (2x de 420x340)', () => {
    const bmp = readFileSync(resolve(ROOT, 'resources/installer-vitrine.bmp'))

    expect(bmp.subarray(0, 2).toString('ascii')).toBe('BM')
    expect(bmp.readInt32LE(18)).toBe(840)
    expect(bmp.readInt32LE(22)).toBe(680)
    expect(bmp.readUInt16LE(28)).toBe(24) // 24-bit
    expect(bmp.readUInt32LE(30)).toBe(0) // BI_RGB sem compressão
    expect(bmp.readUInt32LE(2)).toBe(bmp.length)
  })

  it('protege o desinstalador e o silent update do electron-updater no installer.nsh', () => {
    const nsh = readFileSync(resolve(ROOT, 'resources/installer.nsh'), 'utf8')

    expect(nsh).toContain('!ifndef BUILD_UNINSTALLER')
    expect(nsh).toContain('!define MUI_CUSTOMFUNCTION_GUIINIT InfinityGuiInit')
    expect(nsh).toContain('!macro customInstallMode')
    expect(nsh).toContain('!macro customPageAfterChangeDir')
    expect(nsh).toContain('!macro customFinishPage')
    // Cores da barra de progresso em COLORREF (BGR)
    expect(nsh).toContain('0x001CC39A')
    expect(nsh).toContain('0x0038241A')
    // Não dispara abertura duplicada em atualização silenciosa (/S)
    expect(nsh).toMatch(/!macro customInstall[\s\S]*?\$\{IfNot\} \$\{Silent\}[\s\S]*?StdUtils\.ExecShellAsUser/)
    // No Windows (makensis.exe), separador '/' falha no comando File; usar '\' (cross-platform no NSIS)
    expect(nsh).toContain('${BUILD_RESOURCES_DIR}\\installer-vitrine.bmp')
    expect(nsh).not.toContain('${BUILD_RESOURCES_DIR}/')
  })

  it('configura electron-builder.yml com include do installer.nsh e sem escolha de pasta', () => {
    const yml = readFileSync(resolve(ROOT, 'electron-builder.yml'), 'utf8')

    expect(yml).toContain('include: resources/installer.nsh')
    expect(yml).toContain('allowToChangeInstallationDirectory: false')
    expect(yml).toContain('language: "1046"')
  })
})
