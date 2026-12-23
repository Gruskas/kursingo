param(
    [switch]$Build
)

$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "start.ps1") -WebOnly @PSBoundParameters
exit $LASTEXITCODE
