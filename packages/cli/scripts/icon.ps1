# Draws launcher/Abstractify.ico and .png, the mark of the menu bar (MenuBar.tsx).
# Only needed again when the mark changes:
#   powershell -ExecutionPolicy Bypass -File packages/cli/scripts/icon.ps1
Add-Type -AssemblyName System.Drawing
$launcher = Join-Path (Split-Path $PSScriptRoot) 'launcher'

function New-Box($x, $y, $side, $r) {
  $d = 2 * $r
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $side - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $side - $d, $y + $side - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $side - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  $p
}

# With a margin around it, as a share of the size.
function Get-Mark([int]$size, [double]$margin = 0) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.TranslateTransform($size * $margin, $size * $margin)
  $scale = $size * (1 - 2 * $margin) / 18
  $g.ScaleTransform($scale, $scale)
  $green = [System.Drawing.Color]::FromArgb(0x17, 0x80, 0x5a)
  $outer = New-Box 1.5 1.5 15 2.5
  # White inside, so that it also shows on a dark taskbar.
  $g.FillPath([System.Drawing.Brushes]::White, $outer)
  $g.DrawPath((New-Object System.Drawing.Pen $green, 1.8), $outer)
  $g.FillPath((New-Object System.Drawing.SolidBrush $green), (New-Box 5.5 5.5 7 1))
  $g.Dispose()
  $out = New-Object System.IO.MemoryStream
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  , $out.ToArray()
}

$sizes = 16, 20, 24, 32, 48, 64, 256
$marks = @($sizes | ForEach-Object { , (Get-Mark $_) })
$file = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $file
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $side = [byte]($sizes[$i] % 256) # 0 means 256
  $w.Write($side); $w.Write($side); $w.Write([uint16]0)
  $w.Write([uint16]1); $w.Write([uint16]32)
  $w.Write([uint32]$marks[$i].Length); $w.Write([uint32]$at)
  $at += $marks[$i].Length
}
foreach ($m in $marks) { $w.Write([byte[]]$m) }
[System.IO.File]::WriteAllBytes((Join-Path $launcher 'Abstractify.ico'), $file.ToArray())
[System.IO.File]::WriteAllBytes((Join-Path $launcher 'Abstractify.png'), (Get-Mark 256 0.24)) # the corner of the installer's window
