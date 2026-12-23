param(
    [switch]$Build,
    [switch]$Docker,
    [switch]$InMemory
)

$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "start.ps1") -ApiOnly @PSBoundParameters
exit $LASTEXITCODE
