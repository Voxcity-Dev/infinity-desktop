// Regras puras de navegação da casca: que endereço a janela abre, para onde
// ela pode ir, o que vai para o navegador do sistema e como um link
// infinity:// vira rota do front. Sem import do Electron para ser testável.

const SITE_DE_PRODUCAO = 'https://infinity.voxcity.com.br'
const VITE_DO_FRONT = 'http://localhost:5173'

// Hosts que a janela atravessa no login pela Microsoft (#26546): o front leva
// a janela inteira ao authorize_url e o core devolve ao site. Sufixo cobre os
// subdomínios (device., passwordreset., autologon.).
const DOMINIOS_DE_LOGIN = ['microsoftonline.com', 'login.windows.net', 'login.live.com', 'account.live.com', 'login.microsoft.com', 'mysignins.microsoft.com']

// A API devolve o retorno do login para o site.
const HOSTS_DA_API = ['api-gateway.voxcity.com.br']

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/**
 * O endereço que a janela carrega. `override` (INFINITY_DESKTOP_URL) serve para
 * apontar a casca para a homolog ou um preview; só https, ou http em localhost.
 */
export function resolverEnderecoDoApp(opcoes: { dev: boolean; override?: string }): string {
  const padrao = opcoes.dev ? VITE_DO_FRONT : SITE_DE_PRODUCAO
  if (!opcoes.override) return padrao
  const url = parse(opcoes.override)
  if (!url) return padrao
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return padrao
  return url.origin
}

// O anexo de uma conversa aberto em outra aba: só o id
// inteiro, nada abaixo dele.
const ANEXO_DO_CHAT = /^\/chat\/anexo\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * O "Abrir em nova aba" do anexo do chat vira uma janela do próprio app, com a
 * sessão (decision board 06/11/2026, "Janela nova do app, já logada"). Só o
 * endereço do anexo no site do app: o resto segue para o navegador do sistema.
 */
export function ehAnexoDoChat(url: string, enderecoDoApp: string): boolean {
  const u = parse(url)
  return !!u && ehDoApp(url, enderecoDoApp) && ANEXO_DO_CHAT.test(u.pathname)
}

/** A URL é do próprio site carregado na janela (mesma origem). */
export function ehDoApp(url: string, enderecoDoApp: string): boolean {
  const u = parse(url)
  return !!u && u.origin === new URL(enderecoDoApp).origin
}

function ehLoginExterno(host: string): boolean {
  return DOMINIOS_DE_LOGIN.some((d) => host === d || host.endsWith(`.${d}`))
}

/**
 * Se a janela principal pode ir até a URL. `emLogin` diz que a janela saiu do
 * site para o login da Microsoft: até voltar ao site, qualquer https passa,
 * porque a empresa pode federar o login num servidor dela (ADFS) com domínio
 * que não dá para listar. A ponte electronAPI continua recusando fora do site.
 */
export function decidirNavegacao(
  url: string,
  enderecoDoApp: string,
  emLogin: boolean,
): { permitir: boolean; emLogin: boolean } {
  if (ehDoApp(url, enderecoDoApp)) return { permitir: true, emLogin: false }
  const u = parse(url)
  if (!u || u.protocol !== 'https:') return { permitir: false, emLogin }
  if (ehLoginExterno(u.hostname)) return { permitir: true, emLogin: true }
  if (HOSTS_DA_API.includes(u.hostname)) return { permitir: true, emLogin }
  return { permitir: emLogin, emLogin }
}

/** Só web e e-mail vão para o sistema; file:, smb:, protocolos de app não. */
export function podeAbrirFora(url: string): boolean {
  const u = parse(url)
  return !!u && ['http:', 'https:', 'mailto:'].includes(u.protocol)
}

export type AcaoDeChamada = 'atender' | 'recusar' | 'abrir'

// O programa do técnico (Infinity Remote): o front leva a janela a
// infinity-remote://connect/<código do computador>?pedido=<pedidoId> (botão do
// cartão no chat; o formato que o programa abre) ou
// infinity-remote://convite/<token> (página /r/:token). Só esses dois formatos
// exatos: código só de dígitos, pedido só uuid e nenhum outro parâmetro. O
// esquema do RustDesk também aceita config/, senha e key, que reconfigurariam o
// programa do técnico. Sem /i: o front gera tudo minúsculo (uuid em [0-9a-f]) e
// o token do convite é o do core, ric_ + 32 bytes em base64url (43 caracteres).
const LINK_DO_REMOTE =
  /^infinity-remote:\/\/(connect\/\d{6,12}\?pedido=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|convite\/ric_[A-Za-z0-9_-]{43})$/

/** A navegação da janela que deve abrir o Infinity Remote instalado. */
export function ehLinkDoRemote(url: string): boolean {
  return LINK_DO_REMOTE.test(url)
}

/**
 * A janela principal só abre o programa quando quem navega é o site do app: a
 * página atual é da mesma origem e a janela não está no login externo (ali
 * qualquer https passa, e uma página de fora poderia disparar o esquema).
 */
export function podeAbrirORemote(
  destino: string,
  paginaAtual: string,
  enderecoDoApp: string,
  emLogin: boolean,
): boolean {
  return !emLogin && ehDoApp(paginaAtual, enderecoDoApp) && ehLinkDoRemote(destino)
}

export type DeepLink =
  | { tipo: 'rota'; rota: string }
  | { tipo: 'discar'; numero: string }
  | { tipo: 'chamada'; acao: AcaoDeChamada; ficha?: string }
  | { tipo: 'aviso'; acao: string; ficha?: string }

const ACOES_DE_CHAMADA: readonly AcaoDeChamada[] = ['atender', 'recusar', 'abrir']
const ACAO_DE_AVISO = /^[a-z0-9_-]{1,32}$/

/**
 * Formatos aceitos:
 *   infinity://chat/CONVERSA_ID  → /tela-operacao/chat?id=CONVERSA_ID
 *   infinity://call/NUMERO       → discagem no softphone
 *   infinity://chamada/atender   → atende a chamada que toca (também recusar e abrir)
 *   infinity://aviso/ACAO?f=ID   → ação de botão ou clique no toast nativo do Windows
 *   infinity://dashboard         → /dashboard
 *   infinity://caminho/...?q     → /caminho/...?q (a query vai junto, #32894:
 *                                  os avisos do sino levam a /usuarios?pendencias=<id>)
 */
export function interpretarDeepLink(url: string): DeepLink | null {
  const u = parse(url)
  if (!u || u.protocol !== 'infinity:') return null

  // Barras repetidas viram uma: a rota nunca pode virar //host (fora do app).
  const caminho = (u.hostname + u.pathname).replace(/\/{2,}/g, '/').replace(/^\//, '')
  if (!caminho) return null

  if (caminho.startsWith('chat/')) {
    return { tipo: 'rota', rota: `/tela-operacao/chat?id=${encodeURIComponent(caminho.slice(5))}` }
  }
  if (caminho.startsWith('call/')) {
    const numero = decodeURIComponent(caminho.slice(5)).replace(/[^0-9+*#]/g, '')
    return numero ? { tipo: 'discar', numero } : null
  }
  // Os botões do aviso de chamada do Windows (aviso-de-chamada.ts).
  if (caminho.startsWith('chamada/')) {
    const acao = caminho.slice(8).replace(/\/$/, '') as AcaoDeChamada
    if (!ACOES_DE_CHAMADA.includes(acao)) return null
    const ficha = u.searchParams.get('f')
    return ficha ? { tipo: 'chamada', acao, ficha } : { tipo: 'chamada', acao }
  }
  // Os botões e clique do toast nativo do Windows (aviso-windows.ts).
  if (caminho.startsWith('aviso/')) {
    const acao = caminho.slice(6).replace(/\/$/, '')
    if (!ACAO_DE_AVISO.test(acao)) return null
    const ficha = u.searchParams.get('f')
    return ficha ? { tipo: 'aviso', acao, ficha } : { tipo: 'aviso', acao }
  }
  if (caminho === 'dashboard' || caminho === 'dashboard/') return { tipo: 'rota', rota: '/dashboard' }
  return { tipo: 'rota', rota: `/${caminho}${u.search}` }
}

/** O link `infinity://` que abriu o app (Windows/Linux: vem no argv da primeira instância). */
export function linkNoArgv(argv: readonly string[]): string | null {
  return argv.find((arg) => arg.startsWith('infinity://')) ?? null
}

/**
 * Se um link pode ir já à tela ou fica pendente até o front carregar.
 * `frontCarregado` é do quadro principal só (did-finish-load depois do
 * último did-start-navigation do quadro principal): iframe carregando não
 * segura o link. A página "sem conexão" (fora do site) também segura.
 */
export function podeEntregarLink(estado: {
  frontCarregado: boolean
  urlAtual: string
  enderecoDoApp: string
}): boolean {
  return estado.frontCarregado && ehDoApp(estado.urlAtual, estado.enderecoDoApp)
}

export type EventoDoQuadroPrincipal = 'did-start-navigation' | 'did-navigate' | 'did-finish-load'

/**
 * O front do quadro principal está carregado? Só a navegação CONFIRMADA
 * (did-navigate) zera: o did-start-navigation dispara antes do will-navigate,
 * e a navegação que a casca cancela (link externo, mailto:, tel:) não traz
 * did-finish-load nem did-fail-load — zerar ali prendia todo deep link
 * seguinte até reiniciar o app (medido no Electron 45, revisão do #34766).
 */
export function frontCarregadoDepois(atual: boolean, evento: EventoDoQuadroPrincipal): boolean {
  if (evento === 'did-navigate') return false
  if (evento === 'did-finish-load') return true
  return atual
}
