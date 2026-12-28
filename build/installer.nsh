; Actualizar sin quitar la app hasta el final. Lo de serie cierra la app, borra la
; versión vieja y luego pone la nueva: medio minuto sin programa. Aquí se deja la nueva
; preparada en una carpeta al lado, con la app abierta; entonces se avisa a la app
; («<carpeta>.lista», ver electron/main.js) para que se cierre, se cambia una carpeta
; por otra y se abre. Si algo no sale, sigue el camino de serie.
; Solo en actualizaciones (--updated /S); instalar y desinstalar a mano, como siempre.

!include "getProcessInfo.nsh"
Var pid

!macro cambiarCarpetas
  !define NUEVA "$INSTDIR.nueva"
  !define VIEJA "$INSTDIR.vieja"
  !define LISTA "$INSTDIR.lista"

  SetOutPath "$PLUGINSDIR" ; que la carpeta de la app no esté en uso por el instalador
  RMDir /r "${NUEVA}"
  RMDir /r "${VIEJA}"
  Delete "${LISTA}"

  !ifdef COMPRESS
    SetCompress off
  !endif
  !insertmacro x64_app_files
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  SetOutPath "${NUEVA}"
  Nsis7z::Extract "$PLUGINSDIR\app-64.7z"
  File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
  SetOutPath "$PLUGINSDIR"

  ; Entera (disco lleno, antivirus…): mismo tamaño que al compilar, con 1 MB de margen
  ${GetSize} "${NUEVA}" "/S=0K" $R7 $0 $1
  IntOp $R7 $R7 + 1024
  ${if} ${FileExists} "${NUEVA}\${APP_EXECUTABLE_FILENAME}"
  ${andIf} ${FileExists} "${NUEVA}\resources\app.asar"
  ${andIf} $R7 >= ${APP_64_UNPACKED_SIZE}
    FileOpen $0 "${LISTA}" w
    FileClose $0

    ; La app tarda un momento en cerrarse; mientras siga abierta, la carpeta no se deja mover.
    ; Pulsado «Actualizar», a los 5 s se la cierra. Si la actualización era al salir y la
    ; han vuelto a abrir, se deja para otra vez.
    ${if} ${isForceRun}
      StrCpy $R6 40
    ${else}
      StrCpy $R6 8
    ${endIf}
    ${do}
      ClearErrors
      Rename "$INSTDIR" "${VIEJA}"
      ${ifNot} ${errors}
        ${exitDo}
      ${endIf}
      IntOp $R6 $R6 - 1
      ${if} $R6 == 20
        !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
      ${endIf}
      Sleep 250
    ${loopUntil} $R6 <= 0
    Delete "${LISTA}"

    ${if} $R6 > 0
      ClearErrors
      Rename "${NUEVA}" "$INSTDIR"
      ${if} ${errors}
        Rename "${VIEJA}" "$INSTDIR"
      ${else}
        !insertmacro registryAddInstallInfo
        !insertmacro copyFile "$EXEPATH" "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
        ${if} ${isForceRun}
          ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" "--updated"
        ${endIf}
        RMDir /r "${VIEJA}"
        !insertmacro quitSuccess
      ${endIf}
    ${elseIfNot} ${isForceRun}
      RMDir /r "${NUEVA}"
      !insertmacro quitSuccess
    ${endIf}
  ${endIf}
  RMDir /r "${NUEVA}"
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
    ${andIf} ${Silent}
    ${andIf} $installMode != "all"
    ${andIf} ${FileExists} "$appExe"
      !insertmacro cambiarCarpetas
    ${endIf}
  !endif
  !insertmacro _CHECK_APP_RUNNING
!macroend
