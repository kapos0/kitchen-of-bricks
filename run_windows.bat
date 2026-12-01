@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
    set "PY_CMD=py -3"
) else (
    set "PY_CMD=python"
)

if not exist ".venv\Scripts\python.exe" (
    %PY_CMD% -m venv .venv
    if errorlevel 1 (
        echo Hata: Python 3.9+ veya venv bulunamadi. Lutfen python.org adresinden Python kurun.
        pause
        exit /b 1
    )
)

".venv\Scripts\python.exe" -m pip install -q -r brick_kitchen\requirements.txt
if errorlevel 1 (
    echo Hata: Bagimliliklar yuklenemedi. Internet baglantinizi kontrol edin.
    pause
    exit /b 1
)

".venv\Scripts\python.exe" main.py
if errorlevel 1 pause
