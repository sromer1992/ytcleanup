$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$source = Join-Path $project 'extension'
$manifest = Get-Content -Raw -LiteralPath (Join-Path $source 'manifest.json') | ConvertFrom-Json
$destination = Join-Path $project "YT Cleanup-$($manifest.version).zip"
$entries = @{}
foreach ($file in Get-ChildItem -LiteralPath $source -File -Recurse) {
    $key = $file.FullName.Substring($source.Length + 1).Replace('\','/')
    $entries[$key] = $file.FullName
}
$entries['README.md'] = Join-Path $project 'README.md'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stream = [System.IO.File]::Open($destination, [System.IO.FileMode]::Create)
try {
    $archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($entry in $entries.Keys | Sort-Object) {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $entries[$entry], $entry) | Out-Null
        }
    } finally { $archive.Dispose() }
} finally { $stream.Dispose() }
$zip = [System.IO.Compression.ZipFile]::OpenRead($destination)
try {
    if ($zip.Entries.Count -ne $entries.Count) { throw 'Unexpected archive size' }
    foreach ($key in $entries.Keys) {
        $file = $zip.GetEntry($key)
        if (!$file) { throw "Missing file $key" }
        $packed = $file.Open()
        try {
            $hash = (Get-FileHash -InputStream $packed -Algorithm SHA256).Hash
            if ($hash -ne (Get-FileHash -LiteralPath $entries[$key] -Algorithm SHA256).Hash) {
                throw "Checksum mismatch for $key"
            }
        } finally { $packed.Dispose() }
    }
} finally { $zip.Dispose() }
Get-Item -LiteralPath $destination | Select-Object FullName, Length
