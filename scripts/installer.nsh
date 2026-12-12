!ifndef BUILD_UNINSTALLER
  !if "$%WORKBENCH_NSIS_INTERMEDIATE%" != ""
    !system '"$%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "${PROJECT_DIR}\scripts\release-nsis-bootstrap.ps1" "$%WORKBENCH_NSIS_INTERMEDIATE%"' = 0
  !endif
  !include nsDialogs.nsh

  !macro customPageAfterChangeDir
    !insertmacro skipPageIfUpdated
    !define MUI_PAGE_CUSTOMFUNCTION_LEAVE workbenchDirectoryLeave
    !insertmacro MUI_PAGE_DIRECTORY
  !macroend

  !macro customInit
    Call workbenchResolveInstallDirectory
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "请选择磁盘下的文件夹作为安装位置。" /SD IDOK
      Abort
    ${EndIf}
  !macroend

  !macro customHeader
    ; Accept drive roots in the picker so they can be expanded before installation.
    AllowRootDirInstall true

    Function workbenchResolveInstallDirectory
      Push $0
      Push $1
      ClearErrors
      System::Call 'kernel32::GetFullPathNameW(w "$INSTDIR", i ${NSIS_MAX_STRLEN}, w .r0, p 0) i.r1'
      ${If} $1 == 0
      ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
        SetErrors
      ${Else}
        System::Call 'shlwapi::PathIsRootW(w r0) i.r1'
        ${If} $1 != 0
          System::Call 'shlwapi::PathGetDriveNumberW(w r0) i.r1'
          ${If} $1 < 0
            SetErrors
          ${Else}
            StrCpy $0 $0 2
            StrCpy $INSTDIR "$0\MyWorkSpace"
          ${EndIf}
        ${EndIf}
      ${EndIf}
      Pop $1
      Pop $0
    FunctionEnd

    Function .onVerifyInstDir
      Push $0
      ${If} $mui.DirectoryPage.Directory != ""
        ${NSD_GetText} $mui.DirectoryPage.Directory $0
        ; The folder picker updates $INSTDIR before writing it to the edit control.
        ${If} $0 != $INSTDIR
          Call workbenchResolveInstallDirectory
        ${EndIf}
      ${EndIf}
      Pop $0
    FunctionEnd

    Function workbenchDirectoryLeave
      StrCpy $0 $INSTDIR
      Call workbenchResolveInstallDirectory
      ${If} ${Errors}
        MessageBox MB_OK|MB_ICONEXCLAMATION "请选择磁盘下的文件夹作为安装位置。"
        Abort
      ${EndIf}
      ${If} $INSTDIR != $0
        ${NSD_SetText} $mui.DirectoryPage.Directory "$INSTDIR"
      ${EndIf}
    FunctionEnd
  !macroend
!endif

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customCheckAppRunning
  wb_wait_for_exit:
  IfFileExists "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 wb_file_ready
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\${APP_EXECUTABLE_FILENAME}", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p.r0'
  IntCmp $0 -1 wb_file_busy wb_file_opened wb_file_opened

  wb_file_busy:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "安装目录中的程序文件不可写入。请退出该目录中的工作台，或检查文件权限后重试。" /SD IDCANCEL IDRETRY wb_wait_for_exit
  SetErrorLevel 2
  Quit

  wb_file_opened:
  System::Call 'kernel32::CloseHandle(p r0)'
  wb_file_ready:
!macroend

!macro customInstall
  ClearErrors
  CreateDirectory "$INSTDIR\data"
  FileOpen $R0 "$INSTDIR\.workbench-installed" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "无法写入工作台安装目录。请选择当前 Windows 用户可写的目录。" /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  FileClose $R0
!macroend

!macro customRemoveFiles
  ${IfNot} ${FileExists} "$INSTDIR\.workbench-installed"
    SetErrorLevel 3
    Abort
  ${EndIf}

  ; Leave a different installation's login entry intact.
  ${IfNot} ${isUpdated}
    ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MyWorkbench"
    ${If} $R1 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --autostart'
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MyWorkbench"
    ${EndIf}
  ${EndIf}

  ; Remove the packaged runtime and leave the installation's data directory in place.
  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    SetErrorLevel 2
    Abort
  ${EndIf}
  RMDir /r "$INSTDIR\resources"
  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.config"
  Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
  Delete "$INSTDIR\Microsoft.Web.WebView2.WinForms.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\chrome_100_percent.pak"
  Delete "$INSTDIR\chrome_200_percent.pak"
  Delete "$INSTDIR\d3dcompiler_47.dll"
  Delete "$INSTDIR\ffmpeg.dll"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\libEGL.dll"
  Delete "$INSTDIR\libGLESv2.dll"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\resources.pak"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\vk_swiftshader.dll"
  Delete "$INSTDIR\vulkan-1.dll"
  Delete "$INSTDIR\uninstallerIcon.ico"
  ; A short-lived read handle can outlast the original uninstaller process.
  StrCpy $R1 8
  wb_remove_uninstaller:
    Delete "$INSTDIR\${UNINSTALL_FILENAME}"
    IfFileExists "$INSTDIR\${UNINSTALL_FILENAME}" 0 wb_uninstaller_removed
    IntOp $R1 $R1 - 1
    IntCmp $R1 0 wb_uninstaller_removed
    Sleep 100
    Goto wb_remove_uninstaller
  wb_uninstaller_removed:
  Delete "$INSTDIR\.workbench-installed"
  RMDir "$INSTDIR"
  ClearErrors
!macroend
