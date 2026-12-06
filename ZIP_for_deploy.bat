@echo off
setlocal enabledelayedexpansion

echo ========================================
echo  YTMPlayer - ZIP for Deploy
echo ========================================

set "ZIP_NAME=ytmplayer-deploy.zip"
set "STAGING_DIR=%TEMP%\ytm-deploy-stage"

if exist "%ZIP_NAME%" del /f /q "%ZIP_NAME%"
if exist "%STAGING_DIR%" rmdir /s /q "%STAGING_DIR%"
mkdir "%STAGING_DIR%"

echo [1/4] Building project (vite build)...
call npm run build
if %errorlevel% neq 0 (
    echo ERROR: Build failed.
    goto :end
)

echo [2/4] Staging files for deploy...
robocopy "dist" "%STAGING_DIR%\dist" /E /NFL /NDL /NP /XJ >nul
copy "server.ts" "%STAGING_DIR%\server.ts" >nul
copy "package.json" "%STAGING_DIR%\package.json" >nul
copy "package-lock.json" "%STAGING_DIR%\package-lock.json" >nul
copy "bun.lock" "%STAGING_DIR%\bun.lock" >nul
copy "ecosystem.config.cjs" "%STAGING_DIR%\ecosystem.config.cjs" >nul
copy ".env" "%STAGING_DIR%\.env" >nul
robocopy "scripts" "%STAGING_DIR%\scripts" /E /NFL /NDL /NP /XJ >nul
robocopy "public" "%STAGING_DIR%\public" /E /NFL /NDL /NP /XJ >nul
robocopy "src" "%STAGING_DIR%\src" /E /NFL /NDL /NP /XJ >nul

echo [3/4] Creating ZIP archive...
powershell -NoProfile -Command "Compress-Archive -Path '%STAGING_DIR%\*' -DestinationPath '%ZIP_NAME%' -Force"

echo [4/4] Cleaning up staging...
rmdir /s /q "%STAGING_DIR%"

:end
echo.
if exist "%ZIP_NAME%" (
    echo ========================================
    echo  ZIP siap: %ZIP_NAME%
    echo  Catatan: .ytm-data cache dan node_modules
    echo         DIEKSKLUSI dari zip agar data
    echo         dan cached files di server tetap
    echo         aman saat replace files.
    echo ========================================
) else (
    echo Gagal membuat ZIP.
)

endlocal
