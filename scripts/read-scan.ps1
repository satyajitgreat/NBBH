# Windows PowerShell 5.1. No cloud calls and no posting.
param([Parameter(Mandatory=$true)][string]$ImagePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
function Wait-ScanOperation($operation,[Type]$resultType) {
  $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  $task = $method.MakeGenericMethod($resultType).Invoke($null,@($operation))
  $task.GetAwaiter().GetResult()
}
$inputFile=Get-Item -LiteralPath $ImagePath
if ($inputFile.FullName -notmatch '^[A-Za-z]:\\' -or $inputFile.Length -gt 12582912 -or $inputFile.Extension -notin '.png','.jpg','.jpeg') {
  throw 'Choose a local PNG or JPEG no larger than 12 MiB'
}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$engine) {throw 'Install the Windows OCR language pack for this device'}
# Keep the source stable through recognition and hashing. Other readers
# can still open the image, while replacement or writes require a retry.
$source=[IO.File]::Open($inputFile.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
try {
if ($source.Length -lt 1 -or $source.Length -gt 12582912) {throw 'Check the scan size'}
$file=Wait-ScanOperation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($inputFile.FullName)) ([Windows.Storage.StorageFile])
$stream=Wait-ScanOperation ($file.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
try {
  $decoder=Wait-ScanOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  if ([Math]::Max($decoder.PixelWidth,$decoder.PixelHeight) -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) {throw 'Image exceeds OCR dimensions'}
  $bitmap=Wait-ScanOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  try {
    $result=Wait-ScanOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    if (!$result.Text.Trim()) {throw 'No readable text. Review the original scan.'}
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      $digest = [BitConverter]::ToString($sha.ComputeHash($source)).Replace('-','')
    } finally { $sha.Dispose() }
    $words = @(foreach ($line in $result.Lines) {
      foreach ($word in $line.Words) {
        $rect = $word.BoundingRect
        [ordered]@{text=$word.Text; x=$rect.X; y=$rect.Y; w=$rect.Width; h=$rect.Height}
      }
    })
    [ordered]@{words=$words; width=$bitmap.PixelWidth; height=$bitmap.PixelHeight; status='REVIEW'; language=$engine.RecognizerLanguage.LanguageTag; sha256=$digest; lines=@($result.Lines | ForEach-Object {$_.Text})} | ConvertTo-Json -Depth 4
  } finally { $bitmap.Dispose() }
} finally { $stream.Dispose() }
} finally { $source.Dispose() }
