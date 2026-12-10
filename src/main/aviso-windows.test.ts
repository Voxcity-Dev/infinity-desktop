import { describe, expect, it } from 'vitest'
import {
  RegistroDeFichasDeAviso,
  chaveCacheAvatar,
  deveUsarToastNativo,
  gerarPngAvatar,
  montarToastDeAviso,
  normalizarOpcoesDeAviso,
} from './aviso-windows'

describe('normalizarOpcoesDeAviso', () => {
  it('normaliza título, corpo, atribuição, avatar e ações válidas', () => {
    const op = normalizarOpcoesDeAviso('Maria Silva', 'Fatura de dezembro', {
      silent: true,
      tag: 'email-1',
      attribution: 'E-mail · suporte@voxcity.com.br',
      avatar: { initials: 'mã', category: 'email' },
      actions: [
        { id: 'mark-read', label: 'Marcar como lido', bringToFront: false },
        { id: 'open', label: 'Abrir', bringToFront: true },
        { id: 'INVÁLIDA!', label: 'Ignorar' },
        { id: 'abrir', label: 'Reservado' },
      ],
    })

    expect(op).toEqual({
      title: 'Maria Silva',
      body: 'Fatura de dezembro',
      silent: true,
      tag: 'email-1',
      attribution: 'E-mail · suporte@voxcity.com.br',
      avatar: { initials: 'MA', category: 'email' },
      actions: [
        { id: 'mark-read', label: 'Marcar como lido', bringToFront: false },
        { id: 'open', label: 'Abrir', bringToFront: true },
      ],
    })
  })

  it('usa bringToFront=true por padrão e ignora categoria desconhecida', () => {
    const op = normalizarOpcoesDeAviso('   ', 'Corpo', {
      avatar: { category: 'desconhecida' as never },
      actions: [{ id: 'open', label: 'Abrir' }],
    })
    expect(op.title).toBe('Infinity')
    expect(op.avatar).toBeUndefined()
    expect(op.actions).toEqual([{ id: 'open', label: 'Abrir', bringToFront: true }])
  })
})

describe('deveUsarToastNativo', () => {
  it('ativa só no Windows quando há attribution, avatar ou ações', () => {
    const simples = normalizarOpcoesDeAviso('Oi', 'Tudo bem')
    const rico = normalizarOpcoesDeAviso('Oi', 'Tudo bem', { attribution: 'E-mail' })
    expect(deveUsarToastNativo(simples, 'win32')).toBe(false)
    expect(deveUsarToastNativo(rico, 'win32')).toBe(true)
    expect(deveUsarToastNativo(rico, 'darwin')).toBe(false)
    expect(deveUsarToastNativo(rico, 'linux')).toBe(false)
  })
})

describe('montarToastDeAviso', () => {
  it('monta ToastGeneric com appLogoOverride circle, attribution, ações e XML escapado', () => {
    const op = normalizarOpcoesDeAviso(`<b>"Ana" & Cia's</b>`, 'Assunto <urgente>', {
      silent: true,
      attribution: 'E-mail · "vendas"@voxcity.com.br',
      actions: [
        { id: 'mark-read', label: 'Marcar & ler', bringToFront: false },
        { id: 'open', label: 'Abrir', bringToFront: true },
      ],
    })
    const xml = montarToastDeAviso(op, 'ficha123', 'C:\\Users\\a\\toast-avatars\\email-AN.png')

    expect(xml).toContain('launch="infinity://aviso/abrir?f=ficha123" activationType="protocol"')
    expect(xml).toContain('<binding template="ToastGeneric">')
    expect(xml).toContain(
      '<image placement="appLogoOverride" hint-crop="circle" src="C:\\Users\\a\\toast-avatars\\email-AN.png"/>',
    )
    expect(xml).toContain('<text>&lt;b&gt;&quot;Ana&quot; &amp; Cia&apos;s&lt;/b&gt;</text>')
    expect(xml).toContain('<text>Assunto &lt;urgente&gt;</text>')
    expect(xml).toContain(
      '<text placement="attribution">E-mail · &quot;vendas&quot;@voxcity.com.br</text>',
    )
    expect(xml).toContain(
      '<action content="Marcar &amp; ler" arguments="infinity://aviso/mark-read?f=ficha123" activationType="protocol"/>',
    )
    expect(xml).toContain(
      '<action content="Abrir" arguments="infinity://aviso/open?f=ficha123" activationType="protocol"/>',
    )
    expect(xml).toContain('<audio silent="true"/>')
  })

  it('omite audio silent e bloco actions quando não há ações nem silêncio', () => {
    const op = normalizarOpcoesDeAviso('Fila', 'Novo contato', { attribution: 'Fila' })
    const xml = montarToastDeAviso(op, 'f1')
    expect(xml).not.toContain('<actions>')
    expect(xml).not.toContain('<audio')
  })
})

describe('RegistroDeFichasDeAviso', () => {
  it('consome ficha em uso único preservando bringToFront=false', () => {
    let agora = 1_000
    const reg = new RegistroDeFichasDeAviso({ ttlMs: 10_000, max: 50, agora: () => agora })
    const ficha = reg.registrar({
      tag: 'email-42',
      actions: [
        { id: 'mark-read', bringToFront: false },
        { id: 'open', bringToFront: true },
      ],
    })

    expect(reg.consumir(ficha, 'mark-read')).toEqual({
      tipo: 'acao',
      tag: 'email-42',
      action: 'mark-read',
      bringToFront: false,
    })
    // Uso único: segunda tentativa falha.
    expect(reg.consumir(ficha, 'mark-read')).toBeNull()
    expect(reg.consumir(ficha, 'abrir')).toBeNull()
    agora += 1
  })

  it('recusa ação não declarada sem queimar a ficha e aceita abrir com bringToFront=true', () => {
    const reg = new RegistroDeFichasDeAviso()
    const ficha = reg.registrar({
      tag: 'chat-1',
      actions: [{ id: 'open', bringToFront: true }],
    })

    expect(reg.consumir(ficha, 'apagar')).toBeNull()
    expect(reg.consumir(ficha, 'abrir')).toEqual({
      tipo: 'abrir',
      tag: 'chat-1',
      bringToFront: true,
    })
  })

  it('expira fichas após o TTL e limita o total a max', () => {
    let agora = 0
    const reg = new RegistroDeFichasDeAviso({ ttlMs: 1000, max: 2, agora: () => agora })
    const f1 = reg.registrar({ tag: 't1', actions: [] }, 'f1')
    const f2 = reg.registrar({ tag: 't2', actions: [] }, 'f2')
    const f3 = reg.registrar({ tag: 't3', actions: [] }, 'f3')

    // Limite max=2 removeu f1.
    expect(reg.tamanho).toBe(2)
    expect(reg.consumir(f1, 'abrir')).toBeNull()

    agora = 1500
    expect(reg.consumir(f2, 'abrir')).toBeNull()
    expect(reg.consumir(f3, 'abrir')).toBeNull()
  })
})

describe('gerarPngAvatar', () => {
  it('gera PNG 96x96 RGBA válido para iniciais e para ícones de categoria', () => {
    for (const avatar of [
      { initials: 'MS', category: 'email' as const },
      { initials: 'J', category: 'chat' as const },
      { category: 'fila' as const },
    ]) {
      const png = gerarPngAvatar(avatar)
      // Assinatura PNG
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      // Bloco IHDR: largura=96, altura=96, depth=8, colorType=6 (RGBA)
      expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR')
      expect(png.readUInt32BE(16)).toBe(96)
      expect(png.readUInt32BE(20)).toBe(96)
      expect(png[24]).toBe(8)
      expect(png[25]).toBe(6)
    }
  })

  it('produz chaves de cache estáveis e seguras', () => {
    expect(chaveCacheAvatar({ initials: 'João', category: 'email' })).toBe('email-JO')
    expect(chaveCacheAvatar({ category: 'fila' })).toBe('fila-icon')
  })
})
