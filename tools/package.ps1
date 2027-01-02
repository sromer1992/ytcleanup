$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'package.cjs')
if ($LASTEXITCODE -ne 0) { throw "YT Cleanup packaging failed." }
