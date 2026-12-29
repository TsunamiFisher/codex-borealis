# SPDX-License-Identifier: GPL-3.0-only
# Build with PowerShell 7 and Windows .NET Framework 4.8.
[CmdletBinding()]
param([switch]$ArtOnly,[switch]$Test)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$root=Split-Path -Parent $PSScriptRoot
$dist=Join-Path $root dist
$build=Join-Path $dist build
$framework=Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
if (!(Test-Path -LiteralPath $framework)) { $framework=Join-Path $env:windir 'Microsoft.NET\Framework\v4.0.30319' }
$csc=Join-Path $framework csc.exe
$version=(Get-Content -LiteralPath (Join-Path $root package.json) -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$') { throw 'Bad version' }
[IO.Directory]::CreateDirectory($build) | Out-Null
$numeric=($version -split '-')[0]+'.0'
$ver=Join-Path $build Version.cs
[IO.File]::WriteAllText($ver,('using System.Reflection; [assembly:AssemblyTitle("Codex Borealis")] [assembly:AssemblyProduct("Codex Borealis")] [assembly:AssemblyVersion("'+$numeric+'")] [assembly:AssemblyInformationalVersion("'+$version+'")] namespace Borealis { static class Build { internal const string Version="'+$version+'"; } }'))
$ico=Join-Path $build 'Borealis.ico'
$files=@('Main.cs','Runtime.cs','Releases.cs','Package.cs','Install.cs')
$testFiles=@('Tests.cs')
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'Integration.cs')) { $testFiles+='Integration.cs' }
function Build-BorealisBinary([string]$target,[switch]$Harness,[string]$Payload='') {
    $compilerArgs=@('/nologo','/optimize+','/platform:anycpu','/codepage:65001',"/out:$target","/win32manifest:$PSScriptRoot\app.manifest","/resource:$PSScriptRoot\Window.xaml,Window.xaml",
        "/r:$framework\WPF\WindowsBase.dll","/r:$framework\WPF\PresentationCore.dll","/r:$framework\WPF\PresentationFramework.dll",
        '/r:System.Xaml.dll','/r:System.Web.Extensions.dll','/r:System.IO.Compression.dll','/r:System.Net.Http.dll','/r:System.Windows.Forms.dll','/r:Microsoft.CSharp.dll')
    $sources=$files
    if ($Harness) { $compilerArgs+='/define:TEST','/main:Borealis.Tests','/target:exe'; $sources+=$testFiles }
    else { $compilerArgs+='/target:winexe',"/win32icon:$ico" }
    if ($Payload) { $compilerArgs+="/resource:$Payload,payload.zip" }
    $compilerArgs+=$ver
    foreach ($file in $sources) { $compilerArgs+=(Join-Path $PSScriptRoot $file) }
    & $csc @compilerArgs
    if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
}
$harness=Join-Path $build Tests.exe
Build-BorealisBinary $harness -Harness
& $harness art $build
if ($LASTEXITCODE -ne 0) { throw 'Unable to render installer' }
if ($ArtOnly) { return }
$launcher=Join-Path $build Borealis.exe
Build-BorealisBinary $launcher
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$entries=[ordered]@{}
foreach ($name in (@('LICENSE','NOTICE','LICENSE-Three.txt','LICENSE-ContextViewer.txt','OFL-GoogleSansFlex.txt','package.json','CHANGELOG.md','Start-Borealis.cmd','Stop-Borealis.cmd','installer/Window.xaml','installer/app.manifest','installer/build.ps1') + @($files+$testFiles | ForEach-Object { 'installer/'+$_ }))) {
    $entries[$name]=Join-Path $root $name
}
foreach ($dir in @('bin','src','vendor')) {
    Get-ChildItem -LiteralPath (Join-Path $root $dir) -File -Recurse | Sort-Object FullName | ForEach-Object {
        $name=$_.FullName.Substring($root.Length+1).Replace('\','/')
        # The two local preview directories never ship, including their thumbnails.
        if ($name -match '^src/(demo|featured)-walls/') { return }
        if ($dir -eq 'src' -and $_.Extension -eq '.webp') { throw "Unexpected image in src: $name" }
        if ($_.Extension -notin '.webp','.woff2','.mjs','.js','.css','.cmd' -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unexpected input $($_.Name)" }
        $entries[$name]=$_.FullName
    }
}
$entries['Check-Borealis.cmd']=Join-Path $root 'Check-Borealis.cmd'
$entries['Borealis.exe']=$launcher
function Write-BorealisZip($file,$map) {
    $stream=[IO.File]::Open($file,[IO.FileMode]::Create)
    try {
        $zip=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
        try {
            foreach ($entry in $map.GetEnumerator()) {
                $member=$zip.CreateEntry($entry.Key,[IO.Compression.CompressionLevel]::Optimal)
                $member.LastWriteTime=[DateTimeOffset]::new(2026,1,1,0,0,0,[timespan]::Zero)
                $inputStream=[IO.File]::OpenRead($entry.Value)
                try {
                    $outputStream=$member.Open()
                    try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose() }
                } finally { $inputStream.Dispose() }
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }
}
$payload=Join-Path $build payload.zip
Write-BorealisZip $payload $entries
$exe=Join-Path $dist "Codex-Borealis-$version-Setup.exe"
Build-BorealisBinary $exe -Payload $payload
foreach ($lang in 'en','zh') {
    $name="docs/media/setup-$lang.png"
    $entries[$name]=Join-Path $root $name
}
foreach ($name in 'README.md','README.zh-CN.md','docs/media/hero-demo.webp','docs/media/preview-home-light.webp','docs/media/preview-home-dark.webp','docs/media/preview-thread-dock.webp','tests/release.test.mjs','tests/unit.test.mjs','tests/ui-smoke.mjs') {
    $entries[$name]=Join-Path $root $name
}
$portable=Join-Path $dist "Codex-Borealis-$version-Windows.zip"
Write-BorealisZip $portable $entries
foreach ($file in $exe,$portable) {
    $hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$file.sha256",$hash+'  '+[IO.Path]::GetFileName($file)+[Environment]::NewLine,[Text.Encoding]::ASCII)
    Get-Item -LiteralPath $file | Select-Object Name,Length
}
if ($Test) {
    Build-BorealisBinary $harness -Harness -Payload $payload
    & $harness test $payload $build $exe
    if ($LASTEXITCODE -ne 0) { throw 'Windows test failed' }
}
