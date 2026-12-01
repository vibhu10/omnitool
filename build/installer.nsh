!macro OmniToolRejectSource path
  ${If} "${path}" != ""
  ${AndIf} ${FileExists} "${path}\package.json"
    MessageBox MB_OK|MB_ICONSTOP "This folder contains source code. Choose a separate OmniTool installation folder." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${If} "${path}" != ""
  ${AndIf} ${FileExists} "${path}\.git"
    MessageBox MB_OK|MB_ICONSTOP "This folder contains a Git checkout. Choose a separate OmniTool installation folder." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${If} "${path}" != ""
  ${AndIf} ${FileExists} "${path}\.git\*.*"
    MessageBox MB_OK|MB_ICONSTOP "This folder contains a Git checkout. Choose a separate OmniTool installation folder." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
!macroend

!macro OmniToolCheckDestination
  !insertmacro OmniToolRejectSource "$INSTDIR"
  Push $0
  Push $1
  ClearErrors
  FindFirst $0 $1 "$INSTDIR\*"
  ${DoUntil} ${Errors}
    ${If} $1 != "."
    ${AndIf} $1 != ".."
      ${IfNot} ${FileExists} "$INSTDIR\.omnitool-install"
        ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${OrIfNot} ${FileExists} "$INSTDIR\resources\app.asar"
          FindClose $0
          MessageBox MB_OK|MB_ICONSTOP "Choose an empty folder dedicated to OmniTool." /SD IDOK
          SetErrorLevel 1
          Quit
        ${EndIf}
      ${EndIf}
      ${ExitDo}
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
  ClearErrors
  Pop $1
  Pop $0
!macroend

!macro customInit
  ; The builder may invoke a registered older uninstaller before extracting.
  Push $9
  ReadRegStr $9 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  !insertmacro OmniToolRejectSource "$9"
  ReadRegStr $9 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  !insertmacro OmniToolRejectSource "$9"
  Pop $9
  ${If} ${Silent}
    !insertmacro OmniToolCheckDestination
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom OmniToolCheckSelectedFolder
  Function OmniToolCheckSelectedFolder
    !insertmacro OmniToolCheckDestination
    Abort
  FunctionEnd
!macroend

!macro customInstall
  FileOpen $0 "$INSTDIR\.omnitool-install" w
  FileWrite $0 "OmniTool"
  FileClose $0
  WriteRegStr SHELL_CONTEXT "Software\Classes\OmniTool.PDF" "" "OmniTool PDF"
  WriteRegStr SHELL_CONTEXT "Software\Classes\OmniTool.PDF\DefaultIcon" "" '$INSTDIR\${APP_EXECUTABLE_FILENAME},0'
  WriteRegStr SHELL_CONTEXT "Software\Classes\OmniTool.PDF\shell\open\command" "" '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.pdf\OpenWithProgids" "OmniTool.PDF" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  !insertmacro OmniToolRejectSource "$INSTDIR"
  ${IfNot} ${FileExists} "$INSTDIR\.omnitool-install"
    MessageBox MB_OK|MB_ICONSTOP "This folder could not be verified as an OmniTool installation." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.pdf\OpenWithProgids" "OmniTool.PDF"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\OmniTool.PDF"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
