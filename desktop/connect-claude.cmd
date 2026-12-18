@echo off
title Connect Claude to Between the Lines
set "C=%USERPROFILE%\.local\bin\claude.exe"
if exist "%C%" goto login
where claude >nul 2>nul
if not errorlevel 1 (
  set "C=claude"
  goto login
)
echo.
echo  Step 1 of 2: installing Claude Code from claude.ai
echo  This can take a few minutes, and no progress is shown. Please wait.
echo.
curl -fsSL https://claude.ai/install.cmd -o "%TEMP%\claude-install.cmd"
if errorlevel 1 goto failed
cmd /c "%TEMP%\claude-install.cmd"
if not exist "%C%" goto failed
:login
echo.
echo  Step 2 of 2: sign in to your Claude account in the browser window that opens.
echo.
call "%C%" auth login
if errorlevel 1 goto failed
echo.
echo  Done. Go back to Between the Lines and click the check button.
echo.
pause
exit /b 0
:failed
echo.
echo  Something did not work. Please send a screenshot of this window to Claude.
echo.
pause
exit /b 1
