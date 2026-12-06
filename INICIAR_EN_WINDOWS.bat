@echo off
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if not errorlevel 1 (
    call npm.cmd run build
    if errorlevel 1 (
        echo No se pudo generar GasPlan 3D. Revisa el error anterior.
        pause
        exit /b 1
    )
)
if not exist "dist\GasPlan_3D.html" (
    echo Instala Node.js para generar la aplicacion.
    pause
    exit /b 1
)
echo Abriendo GasPlan 3D en el navegador...
start "" "%~dp0dist\GasPlan_3D.html"
