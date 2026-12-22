Unicode true
!include "MUI2.nsh"
!include "x64.nsh"

!ifndef ARCH
  !define ARCH x64
!endif

Name "FreeDive"
OutFile "FreeDive-${ARCH}.exe"
InstallDir "$LOCALAPPDATA\Programs\FreeDive"
RequestExecutionLevel user
SetCompressor /SOLID zlib
ShowInstDetails show
ShowUninstDetails show

!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FreeDive"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\FreeDive.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

; Windows cannot replace the files of a running program. AI apps also keep
; FreeDive.exe open as their MCP server.
!macro CloseFreeDive
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM FreeDive.exe'
  Pop $0
  ${If} $0 == 0
    Sleep 1000
  ${EndIf}
!macroend

Function .onInit
!ifdef ARM64
  ${IfNot} ${IsNativeARM64}
    MessageBox MB_ICONSTOP "This installer is for Windows on Arm. Please download the x64 installer."
    Abort
  ${EndIf}
!else
  ; Windows 11 on Arm also runs the x64 build through emulation.
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "FreeDive needs 64-bit Windows."
    Abort
  ${EndIf}
!endif
FunctionEnd

Section "FreeDive"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CloseFreeDive
  SetOutPath "$INSTDIR"
  File /r "payload\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\FreeDive"
  CreateShortCut "$SMPROGRAMS\FreeDive\FreeDive.lnk" "$INSTDIR\FreeDive.exe" "" "$INSTDIR\icon.ico"
  CreateShortCut "$SMPROGRAMS\FreeDive\Install offline speech.lnk" "$INSTDIR\install-voice.cmd" "" "$INSTDIR\icon.ico"
  CreateShortCut "$SMPROGRAMS\FreeDive\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "FreeDive"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CloseFreeDive
  Delete "$SMPROGRAMS\FreeDive\FreeDive.lnk"
  Delete "$SMPROGRAMS\FreeDive\Install offline speech.lnk"
  Delete "$SMPROGRAMS\FreeDive\Uninstall.lnk"
  RMDir "$SMPROGRAMS\FreeDive"
  DeleteRegKey HKCU "${UNKEY}"
  !include "uninstall-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
