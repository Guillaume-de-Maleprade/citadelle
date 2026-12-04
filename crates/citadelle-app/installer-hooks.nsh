; Hooks into the NSIS installer Tauri generates (tauri.conf.json,
; bundle.windows.nsis.installerHooks).

; Settings can write cit.cmd next to citadelle.exe (spec §28.3). The
; installer did not put it there, so the uninstaller would leave it and the
; folder behind. An update (/UPDATE) runs the old uninstaller too; it keeps
; the alias then.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    Delete "$INSTDIR\cit.cmd"
    RMDir "$INSTDIR"
  ${EndIf}
!macroend
