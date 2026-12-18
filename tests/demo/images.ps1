$ErrorActionPreference="Stop"
Add-Type -AssemblyName PresentationCore
function Get-Thumbnail([string]$file,[int]$width){
 $img=[Windows.Media.Imaging.BitmapImage]::new()
 $img.BeginInit()
 $img.CacheOption='OnLoad'
 $img.DecodePixelWidth=$width
 $img.UriSource=[uri]$file
 $img.EndInit()
 $encoder=[Windows.Media.Imaging.PngBitmapEncoder]::new()
 $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($img))
 $stream=[IO.MemoryStream]::new()
 $encoder.Save($stream)
 $out=[Convert]::ToBase64String($stream.ToArray())
 $stream.Dispose()
 return $out
}
$promos=@(Get-ChildItem ../Addons/*/release/promo/*.png | Sort-Object Length)
$icons=@(Get-ChildItem ../Addons -Recurse -File -Filter *.png | Where-Object {$_.Length -lt 10000 -and $_.Length -gt 900 -and [BitConverter]::ToUInt32([IO.File]::ReadAllBytes($_.FullName),16) -in 536870912,1073741824} | Sort-Object Name -Unique)
"$($promos.Count) promos, $($icons.Count) icons"
if($promos.Count -lt 25 -or !$icons.Count){throw "Missing images in ../Addons"}
$dir=New-Item -Force -ItemType Directory dist/load/data
for($i=0;$i -lt 400;$i++){
 $icon=Get-Thumbnail $icons[$i%$icons.Count].FullName 256
 $cover=Get-Thumbnail $promos[$i%25].FullName (368+[math]::Floor($i/25))
 $first=Get-Thumbnail $promos[($i+1)%25].FullName (480+[math]::Floor($i/25))
 $second=Get-Thumbnail $promos[($i+2)%25].FullName (496+[math]::Floor($i/25))
 $row=@{images=@{icon=$icon;preview=$cover;first=$first;second=$second};docs=@{"README.md"="<h2>Описание</h2><p>Информация об аддоне $i</p>"}; fileHashes=@{}}
 [IO.File]::WriteAllText((Join-Path $dir "$i.json"),($row|ConvertTo-Json -Depth 4 -Compress))
 if($i%50 -eq 0){"$i";[GC]::Collect()}
}
Get-ChildItem $dir | Measure-Object Length -Sum

$original=New-Item -ItemType Directory -Force dist/load/original
for($i=0;$i -lt 5;$i++){[IO.File]::WriteAllText((Join-Path $original "$i.txt"),[Convert]::ToBase64String([IO.File]::ReadAllBytes($promos[$i].FullName)))}
