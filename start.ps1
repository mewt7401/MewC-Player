# MewC Player â€?PowerShell Launcher
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host ""
Write-Host "  MewC Player" -ForegroundColor Magenta
Write-Host "  http://localhost:5678" -ForegroundColor DarkGray
Write-Host ""

npm run dev
pause
