param(
    [Parameter(Mandatory, Position=0)][string]$Bucket,
    [Parameter(Mandatory, Position=1)][string]$Path,
    [Parameter(Position=2)][string]$AccessKey = "susi"
)

$script = Join-Path $PSScriptRoot 'serve.py'
if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 $script $Bucket $Path $AccessKey
} else {
    & python $script $Bucket $Path $AccessKey
}
exit $LASTEXITCODE
