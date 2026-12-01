@echo off
setlocal
cd /d "%~dp0"

set "PYTHON=py"
where py >nul 2>&1
if errorlevel 1 (
    where python >nul 2>&1
    if errorlevel 1 goto python_missing
    set "PYTHON=python"
)

%PYTHON% -c "import websockets" >nul 2>&1
if errorlevel 1 goto dependency_missing

%PYTHON% servidor.py --open
if errorlevel 1 (
    echo.
    echo No se pudo iniciar el servidor. Comprueba que los puertos 8000 y 8765 estan libres.
    pause
)
exit /b

:python_missing
echo No se encontro Python. Instala Python 3 y vuelve a abrir este archivo.
pause
exit /b 1

:dependency_missing
echo Falta la dependencia websockets. Instalala con:
echo %PYTHON% -m pip install websockets
pause
exit /b 1
