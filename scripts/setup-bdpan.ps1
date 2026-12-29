# Optional, project-local Windows x64 helper. No PATH or user profile changes.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dest = Join-Path (Split-Path -Parent $PSScriptRoot) '.local\baidu'
$exe = Join-Path $dest 'bdpan.exe'
$sha = '508D05417F29CEA545846AC02EF32CBED288D5304A394C43C15B2150265235AE'
if (Test-Path -LiteralPath $exe) {
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $sha) { throw 'Existing bdpan.exe differs. No files changed.' }
    Write-Output 'bdpan 3.9.0 is ready.'
    return
}
$tmp = [System.IO.Path]::GetTempFileName()
try {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://issuecdn.baidupcs.com/issue/netdisk/ai-bdpan/win/3.9.0/bdpan-3.9.0-windows-amd64.zip' -OutFile $tmp -TimeoutSec 120
    if ((Get-FileHash -LiteralPath $tmp).Hash -ne '579A5A7E5C4E6F669BF6C120CA97308F9457A2E03CC9832363B97BF7AEDA498F') { throw 'Baidu archive checksum mismatch' }
    $zip = [System.IO.Compression.ZipFile]::OpenRead($tmp)
    try {
        [System.IO.Directory]::CreateDirectory($dest) | Out-Null
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('bdpan/bdpan.exe'), $exe, $false)
    } finally { $zip.Dispose() }
    if ((Get-FileHash -LiteralPath $exe).Hash -ne $sha) { throw 'bdpan checksum mismatch' }
    Write-Output 'bdpan 3.9.0 is ready.'
} finally {
    Remove-Item -LiteralPath $tmp -Force
}
