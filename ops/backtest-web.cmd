@echo off
rem Let other Tailscale devices reach the website in WSL.
"%ProgramFiles%\Tailscale\tailscale.exe" serve --bg --tcp 3000 tcp://127.0.0.1:3000 >nul 2>&1 || echo Tailscale forward was not set; the website still works on this PC.
start "" /b cmd /c "ping -n 4 127.0.0.1 >nul & start http://127.0.0.1:3000/"
rem Keep this terminal open. Ctrl+C stops the site, including after an update.
wsl.exe -d Ubuntu --exec sh -lc "exec ~/runtime/stock-backtest/bin/backtest-web"
