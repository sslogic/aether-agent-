param(
  [Parameter(Mandatory=$true)][string]$InstallDir
)

$dataDir = Join-Path $InstallDir "data"
$dest = Join-Path ([Environment]::GetFolderPath("MyDocuments")) "aetheragentData.dav"
$files = @(
  ".colab_secrets.json",
  "setup_config.json",
  "llama_config.json",
  "section_models.json",
  "code_projects.json",
  "search_resources.json",
  "face_profiles.json"
)

$payload = @{}
foreach ($f in $files) {
  $p = Join-Path $dataDir $f
  if (Test-Path $p) {
    try {
      $payload[$f] = Get-Content -Path $p -Raw | ConvertFrom-Json
    } catch {}
  }
}

$envelope = @{
  format = "aetheragentData"
  version = 1
  encrypted = $false
  exportedAt = (Get-Date).ToString("o")
  data = $payload
}

$envelope | ConvertTo-Json -Depth 20 | Set-Content -Path $dest -Encoding UTF8
Write-Host "Saved Setup Archive to $dest"
