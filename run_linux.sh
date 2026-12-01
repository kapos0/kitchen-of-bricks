#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Hata: python3 bulunamadi. Lutfen Python 3.9+ kurun."
  exit 1
fi

if ! python3 -c "import tkinter" >/dev/null 2>&1; then
  echo "Hata: Tkinter (python3-tk) yuklu degil."
  echo "Ubuntu/Debian: sudo apt install python3-tk python3-venv python3-pip"
  echo "Fedora:        sudo dnf install python3-tkinter"
  echo "Arch:          sudo pacman -S tk"
  exit 1
fi

if [ ! -d ".venv" ]; then
  if ! python3 -m venv .venv; then
    echo "Hata: Sanal ortam (.venv) olusturulamadi."
    echo "Ubuntu/Debian: sudo apt install python3-venv python3-pip"
    exit 1
  fi
fi

VENV_PY=".venv/bin/python"
if ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
  echo "Hata: Sanal ortamda pip bulunamadi. Ubuntu/Debian icin: sudo apt install python3-venv python3-pip"
  exit 1
fi

"$VENV_PY" -m pip install -q -r brick_kitchen/requirements.txt
exec "$VENV_PY" main.py
