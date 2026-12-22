@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv
    if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -c "import imageio_ffmpeg, av, numpy, onnxruntime, cv2, customtkinter; from PIL import ImageTk" 2>nul
if errorlevel 1 (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" cleanup.py
if not errorlevel 1 exit /b 0
:failed
echo Could not run Clockyn Video Studio. See the error above.
pause
exit /b 1
