# Draws launcher/Abstractify.ico and .png from the logo, docs/logo/abstractify.svg.
# Only needed again when the logo changes:
#   powershell -ExecutionPolicy Bypass -File packages/cli/scripts/icon.ps1
Add-Type -AssemblyName PresentationCore, WindowsBase
$cli = Split-Path $PSScriptRoot
$launcher = Join-Path $cli 'launcher'
$svg = [xml](Get-Content -Raw (Join-Path $cli '../../docs/logo/abstractify.svg'))
$brush = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.ColorConverter]::ConvertFromString($svg.svg.fill))
# An SVG path is written as WPF's own.
$shapes = @($svg.svg.path | ForEach-Object { [System.Windows.Media.Geometry]::Parse($_.d) })
$logo = New-Object System.Windows.Media.GeometryGroup
$shapes | ForEach-Object { $logo.Children.Add($_) }
$box = $logo.Bounds

# As wide as the picture, in its middle; with a margin around it, as a share of the size.
function Get-Mark([int]$size, [double]$margin = 0) {
  $scale = $size * (1 - 2 * $margin) / $box.Width
  $x = $size * $margin - $box.X * $scale
  $y = ($size - $box.Height * $scale) / 2 - $box.Y * $scale
  $visual = New-Object System.Windows.Media.DrawingVisual
  $g = $visual.RenderOpen()
  $g.PushTransform((New-Object System.Windows.Media.MatrixTransform $scale, 0, 0, $scale, $x, $y))
  $shapes | ForEach-Object { $g.DrawGeometry($brush, $null, $_) }
  $g.Close()
  $bmp = New-Object System.Windows.Media.Imaging.RenderTargetBitmap $size, $size, 96, 96, ([System.Windows.Media.PixelFormats]::Pbgra32)
  $bmp.Render($visual)
  $png = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
  $png.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($bmp))
  $out = New-Object System.IO.MemoryStream
  $png.Save($out)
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
[System.IO.File]::WriteAllBytes((Join-Path $launcher 'Abstractify.png'), (Get-Mark 256 0.14)) # the corner of the installer's window
