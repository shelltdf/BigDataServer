# Copy gdaladdo and common GDAL dependency DLLs from an OSGeo4W (or compatible) bin into server/vendor/gdal/bin.
# Usage (from repo):  cd server && npm run vendor-gdal-copy
# Or:  powershell -ExecutionPolicy Bypass -File server/scripts/vendor-gdal-copy.ps1 -SourceBin "D:\OSGeo4W\bin"

param(
  [string]$SourceBin = "C:\OSGeo4W\bin"
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest = [System.IO.Path]::GetFullPath((Join-Path $here "..\vendor\gdal\bin"))
if (-not (Test-Path -LiteralPath $SourceBin)) {
  Write-Error "Source bin not found: $SourceBin`nInstall OSGeo4W or pass -SourceBin to your GDAL bin directory."
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null

$exe = Join-Path $SourceBin "gdaladdo.exe"
if (-not (Test-Path -LiteralPath $exe)) {
  Write-Error "gdaladdo.exe not found under: $SourceBin"
}
Copy-Item -LiteralPath $exe -Destination $dest -Force
Write-Host "Copied gdaladdo.exe -> $dest"

$patterns = @(
  "gdal*.dll", "ogr*.dll", "proj*.dll", "geotiff*.dll", "libtiff*.dll", "tiff*.dll",
  "sqlite3.dll", "zlib*.dll", "libcurl*.dll", "netcdf*.dll", "hdf5*.dll",
  "openjp*.dll", "jpeg*.dll", "libpng*.dll", "zstd*.dll", "liblzma*.dll",
  "libexpat*.dll", "libssl*.dll", "libcrypto*.dll", "libpq*.dll", "iconv*.dll",
  "spatialite*.dll", "freexl*.dll", "*json-c*.dll", "qhull*.dll", "libxml2*.dll",
  "cfitsio*.dll", "libkea*.dll", "libdeflate*.dll", "libblosc*.dll", "libwebp*.dll",
  "libmariadb*.dll", "libmysql*.dll", "libpq*.dll", "szip*.dll", "libhdf5*.dll",
  "libnetcdf*.dll", "libgeotiff*.dll", "libproj*.dll", "libsqlite*.dll"
)

$n = 0
foreach ($p in $patterns) {
  Get-ChildItem -Path $SourceBin -Filter $p -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
    $n++
  }
}
Write-Host "Copied $n DLL pattern matches (best-effort). If gdaladdo --version fails, copy missing DLLs from $SourceBin or use a full bin mirror."
Write-Host "Test:  cd `"$dest`" ; .\gdaladdo.exe --version"
