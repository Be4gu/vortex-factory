# Lee el texto que sale en unas fotos con el lector que trae Windows (sin internet). Lo llama servidor/revisar.cjs.
# Uso: powershell -File leer-texto.ps1 CARPETA [-De 0 -Cada 2]   (la mitad de las fotos, para repartirlas entre dos)
# -> una linea por foto: nombre <tab> angulo del texto en grados (si no es 0, las cajas van sobre la foto girada) <tab> [{"t": texto, "c": [x0, y0, x1, y1] en pixeles}, ...]
param([string]$Carpeta, [int]$De = 0, [int]$Cada = 1)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
$tarea = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Esperar($op, $tipo) { $t = $tarea.MakeGenericMethod($tipo).Invoke($null, @($op)); [void]$t.Wait(); $t.Result }
$motor = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('es-ES'))
if ($null -eq $motor) { $motor = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($null -eq $motor) { exit 3 }
$salida = New-Object System.IO.StreamWriter ([Console]::OpenStandardOutput()), (New-Object System.Text.UTF8Encoding $false)
$n = -1
foreach ($f in Get-ChildItem -LiteralPath $Carpeta -Filter *.jpg | Sort-Object Name) {
  $n++; if ($n % $Cada -ne $De) { continue }
  $a = Esperar ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f.FullName)) ([Windows.Storage.StorageFile])
  $s = Esperar ($a.OpenAsync('Read')) ([Windows.Storage.Streams.IRandomAccessStream])
  $d = Esperar ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $b = Esperar ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $r = Esperar ($motor.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])
  $s.Dispose()
  $l = @(foreach ($x in $r.Lines) {
    $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
    foreach ($w in $x.Words) { $q = $w.BoundingRect; $x0 = [math]::Min($x0, $q.X); $y0 = [math]::Min($y0, $q.Y); $x1 = [math]::Max($x1, $q.X + $q.Width); $y1 = [math]::Max($y1, $q.Y + $q.Height) }
    [pscustomobject]@{ t = $x.Text; c = @([int]$x0, [int]$y0, [int]$x1, [int]$y1) }
  })
  $salida.WriteLine($f.BaseName + "`t" + $(if ($null -eq $r.TextAngle) { '0' } else { ([double]$r.TextAngle).ToString('0.##', [Globalization.CultureInfo]::InvariantCulture) }) + "`t" + $(if ($l.Count) { ConvertTo-Json -Compress -InputObject $l } else { '[]' }))
}
$salida.Flush()
