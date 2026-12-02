@echo off
cd /d "%~dp0"
chcp 65001 > nul
echo ===================================================
echo   Sutemi Music — Сборка Windows Desktop (.exe)
echo ===================================================
echo.
echo [1/2] Проверка и установка зависимостей...
call npm install
if errorlevel 1 (
  echo Ошибка установки зависимостей.
  pause
  exit /b 1
)

echo.
echo [2/2] Сборка фронтенда, сервера и Windows .exe (Portable + Setup)...
call npm run build:exe
if errorlevel 1 (
  echo Ошибка сборки приложения.
  pause
  exit /b 1
)

echo.
echo Готово! Готовые файлы находятся в папке release\:
echo   - release\Sutemi-Music-Portable.exe
echo   - release\Sutemi-Music-Setup.exe
echo.
pause
