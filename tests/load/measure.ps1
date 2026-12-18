param([ValidateSet('cached','full-cache','lazy','full-lazy')][string]$case='cached')
$ErrorActionPreference='Stop'
$env:BENCH_HOME=(Resolve-Path dist/load).Path
$arguments=@('--load-test')
if ($case -like 'full*'){$arguments+='--full'}
$events=Join-Path (Resolve-Path dist/demo) 'events.txt'
[IO.File]::WriteAllText($events,'')
function Get-BenchCounters{
 Get-CimInstance -ClassName Win32_PerfRawData_PerfProc_Process -Filter "Name LIKE 'AOA-Demo%' OR Name LIKE 'msedgewebview2%'" -Property IDProcess,CreatingProcessID,WorkingSetPrivate,PrivateBytes,Name
}
Get-BenchCounters | Out-Null
$log=[IO.StreamWriter]::new((Join-Path $env:BENCH_HOME "$case.csv"))
$log.AutoFlush=$true
$log.WriteLine("ms,ws,commit,root,webmax,processes")
$p=Start-Process -FilePath (Resolve-Path dist/demo/AOA-Demo.exe).Path -ArgumentList $arguments -PassThru
$timer=[Diagnostics.Stopwatch]::StartNew()
$previous=''
try{
while(!$p.HasExited){
 $rows=Get-BenchCounters
 $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 $ids=@($p.Id)
 foreach($level in 1..4){$ids+=@($rows | Where-Object {$_.CreatingProcessID -in $ids -and $_.IDProcess -notin $ids} | Select-Object -ExpandProperty IDProcess)}
 $tree=@($rows | Where-Object IDProcess -in $ids)
 if($timer.Elapsed.TotalSeconds -gt 240){$p.Kill(); throw "Benchmark timeout"}
 if($tree.Count -gt 0){
 $ws=($tree | Measure-Object WorkingSetPrivate -Sum).Sum
 $commit=($tree | Measure-Object PrivateBytes -Sum).Sum
 $root=($tree | Where-Object IDProcess -eq $p.Id).WorkingSetPrivate
 $webmax=($tree | Where-Object IDProcess -ne $p.Id | Measure-Object WorkingSetPrivate -Maximum).Maximum
 $log.WriteLine("$now,$ws,$commit,$root,$webmax,$($tree.Count)")
 $event=Get-Content $events -Tail 1
 if($event -and $event -ne $previous){Write-Output "$event $([int]($ws/1MB)) MiB"; $previous=$event}
 if($commit -gt 6500MB -or ($event -and ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-[long]($event.Split(" ")[0])) -gt 90000)){$p.Kill();Write-Output 'aborted test';break}
 }
 Start-Sleep -Milliseconds 120
}
}finally{$log.Close();Copy-Item $events "dist/load/$case.txt"}
$p.WaitForExit()
"exit $($p.ExitCode)"


if($p.ExitCode -ne 0 -or (Get-Content $events -Tail 1) -notmatch " done$"){throw "Incomplete benchmark"}
