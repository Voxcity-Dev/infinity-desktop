# infinity-desktop

Casca Electron do Infinity. A janela abre o **próprio site** (`https://infinity.voxcity.com.br`) e a casca só soma o que é nativo: bandeja com atender/rejeitar/silenciar/desligar, notificação do sistema, contador no ícone, auto-start, diálogo de salvar arquivo e links `infinity://`. Nenhuma tela mora aqui: tela nova é no `infinity-frontend` e chega ao desktop no deploy do front, sem instalador novo.

Até a 1.0.0 (19/02/2026) o instalador levava uma cópia do `infinity-frontend/dist` servida por `app://`, com reescrita de CORS e um desvio para o login Microsoft. Saiu na 1.1.0 (decision board "Infinity Desktop no padrão do Infinity", 26/10/2026): a cópia congelava o desktop no dia do instalador.

## Mapa

| Arquivo | O que faz |
|---|---|
| `src/main/index.ts` | Janela, contenção de navegação, permissões, deep link, página "sem conexão" |
| `src/main/navegacao.ts` | Regras puras (testadas): endereço do app, onde a janela pode ir, o que abre fora, parser de `infinity://` |
| `src/main/origem.ts` | `soDoApp`: todo handler de IPC que age só atende o site do app |
| `src/main/ipc-handlers.ts`, `startup.ts`, `updater.ts`, `tray.ts` | Os canais da ponte e a bandeja |
| `src/preload/index.ts` | `window.electronAPI` (contextBridge). Sai em `.cjs` porque a janela roda com `sandbox: true` |
| `src/renderer/index.html` | A página "sem conexão" (Vox Midnight); volta sozinha ao site |
| `scripts/windows/assinatura.py`, `sign-hook.cjs` | Seleção de PE internos, isolamento do desinstalador NSIS, `signtool verify /pa /tw`, recálculo de `latest.yml` e validação do `.blockmap` |

O consumidor da ponte é `infinity-frontend/src/shared/utils/electron.utils.ts` (tipo `ElectronAPI`) e `src/shared/hooks/useElectronIntegration.ts`. Canal novo → skill `electron-ipc-bridge`; mudança do front que pode precisar de adaptação aqui → agente `desktop-sync-watcher`.

## Regras

- **A ponte só serve ao site.** Handler novo de IPC que age (escreve arquivo, mostra algo, muda configuração) vai embrulhado em `soDoApp(enderecoDoApp, …)`. O preload expõe a ponte em qualquer página da janela; quem recusa é o main.
- **Navegação é lista de permissão** (`decidirNavegacao`, `navegacao.ts`), só no quadro principal. A janela anda pelo site, pelo `api-gateway` e pelos hosts de login da Microsoft. Depois de entrar na Microsoft fica em "modo login": qualquer https passa até voltar ao site, porque a empresa pode federar num ADFS próprio. Não volte ao sufixo `*.voxcity.com.br`: o bucket serve arquivo enviado por usuário. Login do Google não roda em navegador embutido (o Google recusa o user-agent) e vai para o navegador do sistema. Popup dentro do app só para o Facebook (`OAUTH_POPUP_HOSTS`, Embedded Signup do WhatsApp Oficial). O resto vai ao navegador do sistema, e só `http`, `https` e `mailto`. Exceção única: a navegação da janela para `infinity-remote://connect/<código do PC>?pedido=<uuid>` ou `infinity-remote://convite/ric_…` (Infinity Remote) abre o programa instalado (`ehLinkDoRemote`, só minúsculo), e só quando a página atual da janela é do app e fora do modo login (`podeAbrirORemote`); qualquer outro formato desse esquema (config/, senha) é recusado.
- **Permissões** (microfone, câmera, notificação, área de transferência) só para a origem do site.
- `INFINITY_DESKTOP_URL` aponta a casca para a homolog ou um preview (só https, ou http em localhost). Em dev o padrão é o Vite do front em `:5173`.

## Comandos

```bash
npm ci
npm run typecheck
npm test                                    # vitest — navegação, deep link, soDoApp, instalador e assinatura
python3 -B scripts/windows/test_assinatura.py -v
npm run dev                                 # precisa do front em :5173 (npm run dev:frontend)
npm run build:win                           # instalador NSIS em release/
```

Na VPS (sem GTK do sistema), a janela abre sob `xvfb-run` com a GTK extraída numa pasta local (`apt-get download libgtk-3-0t64 …` + `dpkg-deb -x`, `LD_LIBRARY_PATH`). O QA da casca usa o `_electron` do Playwright do `infinity-frontend`.

## Release e assinatura digital Windows

Branch: este repo não tem `homolog`; a task-branch nasce da `main` e integra nela. Publicar release atinge todo mundo que tem o app instalado (`electron-updater` lê as releases de `Voxcity-Dev/infinity-desktop`): **só com GO explícito do dono nomeando a versão** (`vX.Y.Z`).

- **Workflow oficial:** `.github/workflows/infinity-desktop-windows.yml` (`workflow_dispatch`, runner `windows-2022`).
  - `assinar=true` (padrão) e `publicar_release=false` (padrão): gera artefato assinado (`Infinity-Setup.exe`, `Infinity-Setup.exe.blockmap` e `latest.yml`) para conferência sem publicar release.
  - `publicar_release=true`: exige `assinar=true`, branch `main`, `tag_esperada=v<package.json>` e release ainda inexistente.
- **Assinatura digital (Certum OV Cloud / `VOXCITY TECNOLOGIA LTDA`):**
  - Isolada em dois jobs dedicados sob o GitHub Environment protegido `windows-signing` (revisor obrigatório `voxcitydev`, segredos `CERTUM_EMAIL`/`CERTUM_OTP` e variável `SIGN_EXPECTED_PUBLISHER=Voxcity`), sem `npm ci` nem `node_modules` nos jobs que leem `CERTUM_OTP`.
  - Assina com `ssign` (v0.1.12, SHA-256 fixado) + timestamp RFC 3161 (`http://time.certum.pl/`) todos os PE internos sem assinatura (`Infinity.exe`, `resources/elevate.exe` e DLLs sem assinatura), o desinstalador (`Uninstall Infinity.exe`, capturado e reinjetado via `scripts/windows/sign-hook.cjs`) e o instalador final (`Infinity-Setup.exe`), preservando DLLs terceiras já assinadas (como `d3dcompiler_47.dll`).
  - Após assinar `Infinity-Setup.exe`, regera `Infinity-Setup.exe.blockmap` via `app-builder.exe blockmap`, recalcula `latest.yml` (`sha512` e `size`) e valida assinatura externa (`signtool verify /pa /tw /v` + simulação `parseDn` do `electron-updater`) e conteúdo interno.
- **`electron-builder.yml`:** declara `win.signtoolOptions.publisherName` com `"CN=VOXCITY TECNOLOGIA LTDA, O=VOXCITY TECNOLOGIA LTDA, C=BR"` e `signingHashAlgorithms: ["sha256"]`, gravando `publisherName` em `resources/app-update.yml` para blindar todas as atualizações automáticas futuras (PCs em `v1.1.1` sem `publisherName` fazem a transição limpa para a versão assinada).
