# Entrega a rclone la clave del rclone.conf cifrado. La clave está protegida con DPAPI:
# solo el mismo usuario de Windows, en este mismo equipo, puede descifrarla.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$blob = [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'rclone.clave'))
$bytes = [Security.Cryptography.ProtectedData]::Unprotect($blob, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Text.Encoding]::UTF8.GetString($bytes))
