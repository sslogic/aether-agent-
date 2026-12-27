param(
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [bool]$SearchExisting = $true,
  [string]$DavFile = ""
)

$ErrorActionPreference = "Stop"
$runtimeDir = Join-Path $InstallDir "runtime"
$dataDir = Join-Path $InstallDir "data"
$modelsDir = Join-Path $InstallDir "models"
$outputsDir = Join-Path $InstallDir "outputs"
$brainstormDir = Join-Path $InstallDir "brainstorm"

foreach ($d in @($runtimeDir, $dataDir, $modelsDir, $outputsDir, $brainstormDir)) {
  if (!(Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

# 1. Isolated Python runtime inside <InstallDir>\runtime\
$foundPython = $null
if ($SearchExisting) {
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if ($cmd -and (Test-Path $cmd.Source)) {
    $foundPython = $cmd.Source
  } else {
    $candidates = @(
      "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe",
      "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
      "C:\Python312\python.exe",
      "C:\Python311\python.exe"
    )
    foreach ($c in $candidates) {
      if (Test-Path $c) { $foundPython = $c; break }
    }
  }
}

$venvDir = Join-Path $runtimeDir "venv"
if ($foundPython) {
  Write-Host "Found existing Python at $foundPython. Creating isolated copy inside $venvDir..."
  & $foundPython -m venv --copies $venvDir
} else {
  $pyDir = Join-Path $runtimeDir "python"
  if (!(Test-Path (Join-Path $pyDir "python.exe"))) {
    Write-Host "Downloading isolated Python 3.11 embeddable runtime into $pyDir..."
    New-Item -ItemType Directory -Path $pyDir -Force | Out-Null
    $zipPath = Join-Path $runtimeDir "python-embed.zip"
    Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip" -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $pyDir -Force
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
  }
}

# 2. Optional import of previous aetheragentData.dav
if ($DavFile -and (Test-Path $DavFile)) {
  try {
    $raw = Get-Content -Path $DavFile -Raw | ConvertFrom-Json
    if ($raw.format -eq "aetheragentData" -and -not $raw.encrypted -and $raw.data) {
      foreach ($prop in $raw.data.PSObject.Properties) {
        $safeName = Split-Path -Leaf $prop.Name
        $dest = Join-Path $dataDir $safeName
        $prop.Value | ConvertTo-Json -Depth 20 | Set-Content -Path $dest -Encoding UTF8
      }
      Write-Host "Imported previous Setup Archive from $DavFile."
    }
  } catch {
    Write-Warning "Could not auto-import $DavFile (if encrypted, import it inside the First-Run Setup Wizard)."
  }
}
