$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskBuild = Join-Path $taskRoot 'build'
New-Item -ItemType Directory -Force (Join-Path $taskBuild 'icons') | Out-Null

# Render at 1024 pixels and downsample for crisp, consistent desktop icons.
$canvas = New-Object System.Drawing.Bitmap 1024,1024
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$shape = New-Object System.Drawing.Drawing2D.GraphicsPath
$shape.AddArc(32,32,320,320,180,90)
$shape.AddArc(672,32,320,320,270,90)
$shape.AddArc(672,672,320,320,0,90)
$shape.AddArc(32,672,320,320,90,90)
$shape.CloseFigure()
$gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(0,0)),([System.Drawing.Point]::new(1024,1024)),([System.Drawing.Color]::FromArgb(255,18,28,57)),([System.Drawing.Color]::FromArgb(255,51,43,109))
$g.FillPath($gradient,$shape)
$accent = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,80,225,208))
$white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,246,249,255))
$g.FillEllipse($accent,148,290,362,444)
$g.FillEllipse($gradient,244,386,170,252)
$g.FillRectangle($white,522,290,354,104)
$g.FillRectangle($white,645,290,108,444)
$g.FillEllipse($accent,814,794,58,58)
$canvas.Save((Join-Path $taskBuild 'icon.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$iconImages = @{}
foreach ($size in @(16,24,32,48,64,128,256,512,1024)) {
  $resized = New-Object System.Drawing.Bitmap $size,$size
  $rg = [System.Drawing.Graphics]::FromImage($resized)
  $rg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $rg.DrawImage($canvas,0,0,$size,$size)
  $ms = New-Object System.IO.MemoryStream
  $resized.Save($ms,[System.Drawing.Imaging.ImageFormat]::Png)
  $iconImages[$size] = $ms.ToArray()
  if ($size -ge 16) { [System.IO.File]::WriteAllBytes((Join-Path $taskBuild "icons/$($size)x$($size).png"),$iconImages[$size]) }
  $ms.Dispose(); $rg.Dispose(); $resized.Dispose()
}
$icoSizes = @(16,24,32,48,64,128,256)
$ico = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter $ico
$writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$icoSizes.Count)
$offset = 6 + 16 * $icoSizes.Count
foreach ($size in $icoSizes) {
  $dimension = if ($size -eq 256) { 0 } else { $size }
  $writer.Write([byte]$dimension); $writer.Write([byte]$dimension)
  $writer.Write([byte]0); $writer.Write([byte]0)
  $writer.Write([uint16]1); $writer.Write([uint16]32)
  $writer.Write([uint32]$iconImages[$size].Length); $writer.Write([uint32]$offset)
  $offset += $iconImages[$size].Length
}
foreach ($size in $icoSizes) { $writer.Write([byte[]]$iconImages[$size]) }
[System.IO.File]::WriteAllBytes((Join-Path $taskBuild 'icon.ico'),$ico.ToArray())
$writer.Dispose(); $ico.Dispose()

# ICNS embeds PNG payloads with a big-endian chunk table, no platform tools needed.
function Write-BigEndian([System.IO.BinaryWriter]$w,[int]$number) {
  $bytes = [BitConverter]::GetBytes($number)
  [Array]::Reverse($bytes)
  $w.Write($bytes)
}
$chunks = @(@('icp4',16),@('icp5',32),@('icp6',64),@('ic07',128),@('ic08',256),@('ic09',512),@('ic10',1024))
$icns = New-Object System.IO.MemoryStream
$icnsWriter = New-Object System.IO.BinaryWriter $icns
$icnsLength = 8
foreach ($chunk in $chunks) { $icnsLength += 8 + $iconImages[$chunk[1]].Length }
$icnsWriter.Write([System.Text.Encoding]::ASCII.GetBytes('icns'))
Write-BigEndian $icnsWriter $icnsLength
foreach ($chunk in $chunks) {
  $icnsWriter.Write([System.Text.Encoding]::ASCII.GetBytes($chunk[0]))
  Write-BigEndian $icnsWriter (8 + $iconImages[$chunk[1]].Length)
  $icnsWriter.Write([byte[]]$iconImages[$chunk[1]])
}
[System.IO.File]::WriteAllBytes((Join-Path $taskBuild 'icon.icns'),$icns.ToArray())
$icnsWriter.Dispose(); $icns.Dispose()
$gradient.Dispose(); $accent.Dispose(); $white.Dispose(); $shape.Dispose(); $g.Dispose(); $canvas.Dispose()
Write-Output 'Created PNG, ICO, and ICNS application icons in build/.'
