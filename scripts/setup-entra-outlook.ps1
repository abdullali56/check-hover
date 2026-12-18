# Creates the Microsoft Entra app registration for the DXB OPS Outlook
# profile viewer, grants admin consent, creates a client secret, and writes
# MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET into the project .env file.
#
# Run in PowerShell as a Microsoft 365 admin:
#   - Global Administrator, or
#   - Application Administrator / Cloud Application Administrator (consent needs admin rights).
#
# Usage:
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup-entra-outlook.ps1
#
# Optional:
#   -RedirectUri "https://dxb-ops.example.com/api/outlook/callback"

param(
  [string]$AppName = "DXB OPS Chat Directory",
  [string]$RedirectUri = "http://localhost:3000/api/outlook/callback",
  [string]$EnvFile = (Join-Path (Split-Path $PSScriptRoot -Parent) ".env")
)

$ErrorActionPreference = "Stop"

if (-not (Get-Module -ListAvailable Microsoft.Graph.Authentication)) {
  Write-Host "Installing Microsoft.Graph.Authentication module for the current user..."
  Install-Module Microsoft.Graph.Authentication -Scope CurrentUser -Force -AllowClobber
}
Import-Module Microsoft.Graph.Authentication

Write-Host "Sign in with your Microsoft 365 admin account..."
Connect-MgGraph -Scopes "Application.ReadWrite.All", "DelegatedPermissionGrant.ReadWrite.All", "AppRoleAssignment.ReadWrite.All" -NoWelcome

$context = Get-MgContext
$tenantId = $context.TenantId
if (-not $tenantId) { throw "No tenant ID found after sign-in." }

$graphAppId = "00000003-0000-0000-c000-000000000000" # Microsoft Graph
$graphSp = Get-MgServicePrincipal -Filter "appId eq '$graphAppId'"
$wantedScopes = @("User.Read", "User.ReadBasic.All", "User.Read.All", "openid", "profile", "email", "offline_access")

$scopeIds = @()
foreach ($scopeName in $wantedScopes) {
  $match = $graphSp.OAuth2PermissionScopes | Where-Object { $_.Value -eq $scopeName } | Select-Object -First 1
  if ($match) {
    $scopeIds += @{ Id = $match.Id; Type = "Scope" }
  } else {
    Write-Warning "Graph scope '$scopeName' was not found in the tenant; it is skipped."
  }
}

$existing = Get-MgApplication -Filter "displayName eq '$AppName'" | Select-Object -First 1
if ($existing) {
  Write-Host "App '$AppName' already exists. Adding redirect URI and updating permissions..."
  $app = Update-MgApplication -ApplicationId $existing.Id `
    -Web @{ RedirectUris = @($RedirectUri) } `
    -RequiredResourceAccess @(@{ ResourceAppId = $graphAppId; ResourceAccess = $scopeIds })
} else {
  Write-Host "Creating app registration '$AppName'..."
  $app = New-MgApplication -DisplayName $AppName `
    -SignInAudience "AzureADMyOrg" `
    -Web @{ RedirectUris = @($RedirectUri) } `
    -RequiredResourceAccess @(@{ ResourceAppId = $graphAppId; ResourceAccess = $scopeIds })
}

$appId = $app.AppId
$servicePrincipal = Get-MgServicePrincipal -Filter "appId eq '$appId'" | Select-Object -First 1
if (-not $servicePrincipal) {
  $servicePrincipal = New-MgServicePrincipal -AppId $appId
}

Write-Host "Granting admin consent for delegated permissions..."
$scopeString = ($wantedScopes -join " ")
$existingGrant = Get-MgOAuth2PermissionGrant -Filter "clientId eq '$($servicePrincipal.Id)' and resourceId eq '$($graphSp.Id)'" | Select-Object -First 1
if ($existingGrant) {
  Update-MgOAuth2PermissionGrant -OAuth2PermissionGrantId $existingGrant.Id -Scope $scopeString | Out-Null
} else {
  New-MgOAuth2PermissionGrant -ClientId $servicePrincipal.Id -ConsentType "AllPrincipals" -ResourceId $graphSp.Id -Scope $scopeString | Out-Null
}

Write-Host "Creating client secret..."
$password = Add-MgApplicationPassword -ApplicationId $app.Id -PasswordCredential @{ DisplayName = "DXB OPS server secret" }
$secret = $password.SecretText
if (-not $secret) { throw "Client secret was not created." }

# Write values into .env without printing the secret.
if (-not (Test-Path $EnvFile)) { Set-Content -Path $EnvFile -Value "" -Encoding UTF8 }
$lines = @(Get-Content -Path $EnvFile)
function Set-EnvLine {
  param([string[]]$Lines, [string]$Key, [string]$Value)
  $found = $false
  $out = @()
  foreach ($line in $Lines) {
    if ($line -match "^\s*$([regex]::Escape($Key))=") {
      $out += "$Key=`"$Value`""
      $found = $true
    } else {
      $out += $line
    }
  }
  if (-not $found) { $out += "$Key=`"$Value`"" }
  return $out
}
$lines = Set-EnvLine -Lines $lines -Key "MS_TENANT_ID" -Value $tenantId
$lines = Set-EnvLine -Lines $lines -Key "MS_CLIENT_ID" -Value $appId
$lines = Set-EnvLine -Lines $lines -Key "MS_CLIENT_SECRET" -Value $secret
$lines = Set-EnvLine -Lines $lines -Key "MS_REDIRECT_URI" -Value $RedirectUri
Set-Content -Path $EnvFile -Value $lines -Encoding UTF8

Write-Host ""
Write-Host "Done. Values were written to: $EnvFile"
Write-Host "  MS_TENANT_ID  = $tenantId"
Write-Host "  MS_CLIENT_ID  = $appId"
Write-Host "  MS_CLIENT_SECRET = (written to .env, not shown)"
Write-Host "  MS_REDIRECT_URI  = $RedirectUri"
Write-Host ""
Write-Host "Now restart the dev server (npm run dev) and click 'Connect Microsoft Outlook' in the chat profile window."
Disconnect-MgGraph | Out-Null
