# One-shot redeploy from local machine to a fresh VM.
#
# Usage (from project root):
#   ./scripts/bootstrap-vm.ps1 -VmIp 1.2.3.4 -SshKey $env:USERPROFILE\.ssh\bitlaunch -EnvFile .\comerza-bot.env
#
# Prereqs:
#   - Local: tar, scp, ssh on PATH (Git Bash / built-in OpenSSH on Windows works)
#   - Fresh Ubuntu VM with root SSH access via the given key
#   - A filled-in env file at -EnvFile (DISCORD_TOKEN, STRIPE_SECRET_KEY, etc.)

param(
  [Parameter(Mandatory = $true)] [string] $VmIp,
  [Parameter(Mandatory = $true)] [string] $SshKey,
  [Parameter(Mandatory = $true)] [string] $EnvFile,
  [string] $SshUser = 'root'
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $EnvFile)) { throw "env file not found: $EnvFile" }
if (-not (Test-Path $SshKey))  { throw "ssh key not found: $SshKey" }

$projectRoot = Resolve-Path "$PSScriptRoot\.."
$tarball     = Join-Path $env:TEMP 'comerza-bot.tar.gz'
$target      = "${SshUser}@${VmIp}"

Write-Host '==> Building TypeScript' -ForegroundColor Cyan
Push-Location $projectRoot
npm run build
Pop-Location

Write-Host '==> Packaging project' -ForegroundColor Cyan
tar --exclude='node_modules' --exclude='.git' --exclude='coverage' `
    -czf $tarball -C $projectRoot .

Write-Host '==> Uploading tarball + env + bootstrap script' -ForegroundColor Cyan
scp -i $SshKey $tarball                                      "${target}:/tmp/comerza-bot.tar.gz"
scp -i $SshKey $EnvFile                                      "${target}:/tmp/comerza-bot.env"
scp -i $SshKey "$projectRoot/scripts/bootstrap-vm.sh"        "${target}:/tmp/bootstrap-vm.sh"

Write-Host '==> Running bootstrap on VM' -ForegroundColor Cyan
ssh -i $SshKey $target 'bash /tmp/bootstrap-vm.sh'

Write-Host '==> Done. Tail logs with:' -ForegroundColor Green
Write-Host "   ssh -i $SshKey $target 'journalctl -u comerza-bot -f'"
