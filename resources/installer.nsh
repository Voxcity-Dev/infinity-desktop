; Instalador One-Click "Vitrine em dois níveis" do Infinity Desktop (NSIS nativo).
;
; Artboard: https://infinity-vox.voxcity.com.br/artboard/t/6d65e9b8e7ba24d68153dad94f669624/b/wizard-instalacao-desktop/
;   · envio 09/12 10:07 · "Qual ícone o instalador e o app desktop usam?" -> "2 · ∞ oficial em Vox Midnight"
;   · envio 09/12 10:14 · "Como fechar a faixa inferior da Vitrine em dois níveis?" -> "2 · Faixa limpa + assinatura central"
;
; Funciona sobre o fluxo assistedInstaller do electron-builder sem SpiderBanner,
; pulando escolha de modo/pasta e tela final para entregar experiência One-Click
; mantendo 100% de compatibilidade com upgrades da v1.1.1 e com o electron-updater.

!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT InfinityGuiInit

  ; Constantes Win32 / DPI / cores (COLORREF = 0x00BBGGRR)
  !define INF_WIN_W 420
  !define INF_WIN_H 340
  !define INF_COLOR_BG_HEX 0x080C16
  !define INF_COLOR_DOCK_HEX 0x111827
  !define INF_COLOR_TEXT_HEX 0xE8EDF5
  !define INF_COLOR_BRAND_HEX 0x9AC31C
  !define INF_COLOR_PILL_BG_HEX 0x192216
  !define INF_COLORREF_BAR 0x001CC39A   ; #9ac31c em BGR
  !define INF_COLORREF_TRACK 0x0038241A ; #1a2438 em BGR

  !macro InfScale OUT VAL
    IntOp ${OUT} ${VAL} * $InfDpi
    IntOp ${OUT} ${OUT} / 96
  !macroend

  !macro InfHideCtrl PARENT CTRL_ID
    GetDlgItem $R0 ${PARENT} ${CTRL_ID}
    ${If} $R0 != 0
      ShowWindow $R0 ${SW_HIDE}
    ${EndIf}
  !macroend

  ; Pula a tela de escolha de usuário (instala direto para o usuário atual, ou
  ; mantém per-machine se o computador já tinha uma instalação anterior assim).
  !macro customInstallMode
    ${If} $hasPerMachineInstallation != "1"
      StrCpy $isForceCurrentInstall "1"
    ${Else}
      StrCpy $isForceMachineInstall "1"
    ${EndIf}
  !macroend

  ; Liga o estilizador da Vitrine exatamente antes da página MUI_PAGE_INSTFILES.
  !macro customPageAfterChangeDir
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW InfinityInstShow
  !macroend

  ; Sem página "Concluído": o app abre sozinho em customInstall.
  !macro customFinishPage
  !macroend

  !macro customHeader
    AutoCloseWindow true
    BrandingText " "

    Var /GLOBAL InfDpi
    Var /GLOBAL InfWinW
    Var /GLOBAL InfWinH
    Var /GLOBAL InfBgBitmap
    Var /GLOBAL InfFontStatus
    Var /GLOBAL InfFontVer

    Function InfinityGuiInit
      ; Mede o DPI real do monitor principal (padrão 96 = 100%)
      System::Call "user32::GetDC(p 0) p .r0"
      System::Call "gdi32::GetDeviceCaps(p r0, i 88) i .r1"
      System::Call "user32::ReleaseDC(p 0, p r0)"
      ${If} $1 < 96
        StrCpy $1 96
      ${EndIf}
      StrCpy $InfDpi $1

      !insertmacro InfScale $InfWinW ${INF_WIN_W}
      !insertmacro InfScale $InfWinH ${INF_WIN_H}

      ; Centraliza na tela principal
      System::Call "user32::GetSystemMetrics(i 0) i .r2"
      System::Call "user32::GetSystemMetrics(i 1) i .r3"
      IntOp $2 $2 - $InfWinW
      IntOp $2 $2 / 2
      IntOp $3 $3 - $InfWinH
      IntOp $3 $3 / 2

      ; Janela limpa sem barra de título nem borda Win32 (WS_POPUP | WS_CLIPCHILDREN)
      System::Call "user32::SetWindowLong(p $HWNDPARENT, i -16, i 0x82000000)"
      System::Call "user32::SetWindowLong(p $HWNDPARENT, i -20, i 0x00040000)"
      System::Call "user32::SetWindowPos(p $HWNDPARENT, p 0, i $2, i $3, i $InfWinW, i $InfWinH, i 0x0034)"

      ; Cantos arredondados nativos no Windows 11 (DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2)
      System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4) i .r4"
      ${If} $4 != 0
        ; Fallback para Windows 10: região com cantos arredondados (raio 18px)
        !insertmacro InfScale $5 36
        IntOp $6 $InfWinW + 1
        IntOp $7 $InfWinH + 1
        System::Call "gdi32::CreateRoundRectRgn(i 0, i 0, i $6, i $7, i $5, i $5) p .r8"
        ${If} $8 != 0
          System::Call "user32::SetWindowRgn(p $HWNDPARENT, p $8, i 1)"
        ${EndIf}
      ${EndIf}

      ; Esconde todos os controles legados da moldura MUI2
      !insertmacro InfHideCtrl $HWNDPARENT 1
      !insertmacro InfHideCtrl $HWNDPARENT 2
      !insertmacro InfHideCtrl $HWNDPARENT 3
      !insertmacro InfHideCtrl $HWNDPARENT 1028
      !insertmacro InfHideCtrl $HWNDPARENT 1034
      !insertmacro InfHideCtrl $HWNDPARENT 1035
      !insertmacro InfHideCtrl $HWNDPARENT 1036
      !insertmacro InfHideCtrl $HWNDPARENT 1037
      !insertmacro InfHideCtrl $HWNDPARENT 1038
      !insertmacro InfHideCtrl $HWNDPARENT 1039
      !insertmacro InfHideCtrl $HWNDPARENT 1045
      !insertmacro InfHideCtrl $HWNDPARENT 1256

      SetCtlColors $HWNDPARENT ${INF_COLOR_TEXT_HEX} ${INF_COLOR_BG_HEX}
    FunctionEnd

    Function InfinityInstShow
      FindWindow $R1 "#32770" "" $HWNDPARENT
      ${If} $R1 == 0
        Return
      ${EndIf}

      ; Expande a página interna para preencher 100% do cartão
      System::Call "user32::MoveWindow(p $R1, i 0, i 0, i $InfWinW, i $InfWinH, i 1)"
      SetCtlColors $R1 ${INF_COLOR_TEXT_HEX} ${INF_COLOR_BG_HEX}

      ; Esconde lista e botão de detalhes
      !insertmacro InfHideCtrl $R1 1016
      !insertmacro InfHideCtrl $R1 1027

      ; Extrai e carrega o BMP da Vitrine em dois níveis já escalado para o DPI atual
      InitPluginsDir
      File "/oname=$PLUGINSDIR\installer-vitrine.bmp" "${BUILD_RESOURCES_DIR}/installer-vitrine.bmp"
      System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\installer-vitrine.bmp", i 0, i $InfWinW, i $InfWinH, i 0x0010) p .r0'
      StrCpy $InfBgBitmap $0

      ; Controle STATIC de fundo com o BMP (WS_CHILD | WS_VISIBLE | SS_BITMAP = 0x5000000E)
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5000000E, i 0, i 0, i $InfWinW, i $InfWinH, p $R1, p 0, p 0, p 0) p .r2'
      ${If} $2 != 0
      ${AndIf} $InfBgBitmap != 0
        SendMessage $2 0x0172 0 $InfBgBitmap ; STM_SETIMAGE (IMAGE_BITMAP = 0)
        ; Coloca no fundo do Z-order (HWND_BOTTOM = 1)
        System::Call "user32::SetWindowPos(p $2, p 1, i 0, i 0, i $InfWinW, i $InfWinH, i 0x0013)"
      ${EndIf}

      ; Fontes Segoe UI Semibold escaladas por DPI
      !insertmacro InfScale $3 14
      IntOp $3 0 - $3
      System::Call 'gdi32::CreateFontW(i $3, i 0, i 0, i 0, i 600, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .r4'
      StrCpy $InfFontStatus $4

      !insertmacro InfScale $3 12
      IntOp $3 0 - $3
      System::Call 'gdi32::CreateFontW(i $3, i 0, i 0, i 0, i 600, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .r4'
      StrCpy $InfFontVer $4

      ; Pílula de versão dinâmica (v${VERSION}) centralizada dentro da pílula desenhada no BMP
      !insertmacro InfScale $R2 178
      !insertmacro InfScale $R3 175
      !insertmacro InfScale $R4 64
      !insertmacro InfScale $R5 15
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "v${VERSION}", i 0x50000001, i $R2, i $R3, i $R4, i $R5, p $R1, p 0, p 0, p 0) p .r5'
      ${If} $5 != 0
        SendMessage $5 ${WM_SETFONT} $InfFontVer 1
        SetCtlColors $5 ${INF_COLOR_BRAND_HEX} ${INF_COLOR_PILL_BG_HEX}
        System::Call "user32::SetWindowPos(p $5, p 0, i 0, i 0, i 0, i 0, i 0x0013)"
      ${EndIf}

      ; Rótulo de status (IDC_INTROTEXT = 1006) sobre a faixa inferior (#111827)
      GetDlgItem $R6 $R1 1006
      ${If} $R6 != 0
        !insertmacro InfScale $R2 28
        !insertmacro InfScale $R3 236
        !insertmacro InfScale $R4 364
        !insertmacro InfScale $R5 18
        System::Call "user32::MoveWindow(p $R6, i $R2, i $R3, i $R4, i $R5, i 1)"
        SendMessage $R6 ${WM_SETFONT} $InfFontStatus 1
        SetCtlColors $R6 ${INF_COLOR_TEXT_HEX} ${INF_COLOR_DOCK_HEX}
        SendMessage $R6 ${WM_SETTEXT} 0 "STR:Instalando o aplicativo..."
        System::Call "user32::SetWindowPos(p $R6, p 0, i 0, i 0, i 0, i 0, i 0x0013)"
      ${EndIf}

      ; Barra de progresso real do NSIS/Nsis7z (IDC_PROGRESS = 1004) em verde Infinity
      GetDlgItem $R7 $R1 1004
      ${If} $R7 != 0
        !insertmacro InfScale $R2 28
        !insertmacro InfScale $R3 262
        !insertmacro InfScale $R4 364
        !insertmacro InfScale $R5 8
        System::Call "user32::MoveWindow(p $R7, i $R2, i $R3, i $R4, i $R5, i 1)"
        ; Desliga o tema Win32 para respeitar PBM_SETBARCOLOR / PBM_SETBKCOLOR
        System::Call 'uxtheme::SetWindowTheme(p $R7, w "", w "")'
        SendMessage $R7 0x0409 0 ${INF_COLORREF_BAR}   ; PBM_SETBARCOLOR (#9ac31c)
        SendMessage $R7 0x2001 0 ${INF_COLORREF_TRACK} ; PBM_SETBKCOLOR (#1a2438)
        System::Call "user32::SetWindowPos(p $R7, p 0, i 0, i 0, i 0, i 0, i 0x0013)"
      ${EndIf}

      ShowWindow $HWNDPARENT ${SW_SHOW}
    FunctionEnd
  !macroend

  ; Abre o app automaticamente ao finalizar instalação interativa (no silent update
  ; o próprio installSection.nsh já cuida de reiniciar via --force-run).
  !macro customInstall
    ${IfNot} ${Silent}
      ${If} $InfBgBitmap != 0
        System::Call "gdi32::DeleteObject(p $InfBgBitmap)"
        StrCpy $InfBgBitmap 0
      ${EndIf}
      ${If} $InfFontStatus != 0
        System::Call "gdi32::DeleteObject(p $InfFontStatus)"
        StrCpy $InfFontStatus 0
      ${EndIf}
      ${If} $InfFontVer != 0
        System::Call "gdi32::DeleteObject(p $InfFontVer)"
        StrCpy $InfFontVer 0
      ${EndIf}
      HideWindow
      ${If} ${isUpdated}
        StrCpy $0 "--updated"
      ${Else}
        StrCpy $0 ""
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $1 "$launchLink" "open" "$0"
    ${EndIf}
  !macroend
!endif
