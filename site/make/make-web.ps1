# Puts the real Dew interface on the website: copies Dew\ui into site\app and swaps in the few
# parts that need the desktop engine. It only reads Dew\ui, and never changes it.
$ErrorActionPreference = 'Stop'
$site = Split-Path $PSScriptRoot -Parent
$ui = Join-Path (Split-Path $site -Parent) 'Dew\ui'
$app = Join-Path $site 'app'
$u = New-Object Text.UTF8Encoding $false
New-Item -ItemType Directory -Force $app | Out-Null
foreach ($f in 'icons.js', 'icons-licence.txt', 'glass.js', 'motion.js', 'taste.js', 'style.css', 'glass.css', 'drops.css', 'more.css', 'social.js') { Copy-Item "$ui\$f" $app -Force }
foreach ($f in 'web.js', 'player.js', 'web.css') { Copy-Item "$PSScriptRoot\$f" $app -Force }

function Convert-File($name, $swaps) {
    $c = [IO.File]::ReadAllText("$ui\$name").Replace("`r`n", "`n")
    for ($i = 0; $i -lt $swaps.Count; $i += 2) {
        if (-not $c.Contains($swaps[$i])) { throw "$name no longer has: $($swaps[$i])" }
        $c = $c.Replace($swaps[$i], $swaps[$i + 1])
    }
    [IO.File]::WriteAllText("$app\$name", $c, $u)
}
Convert-File 'app.js' @(
    "const thumb = (id, big) => ``https://i.ytimg.com/vi/`${id}/`${big ? 'hq720' : 'mqdefault'}.jpg``;", 'const thumb = WEB.thumb;',
    "  const r = await fetch('/api/' + path,", "  return WEB.api(path, body); const r = await fetch('/api/' + path,",
    "'/thumb/' + j.key", 'WEB.still(j.key)',
    "'/thumb/' + key", 'WEB.still(key)',
    "'/thumb/' + x.key", 'WEB.still(x.key)',
    "video.src = '/media/' + key;", 'video.src = WEB.file(key);',
    "i.src = ``https://i.ytimg.com/vi/`${id}/default.jpg``;", 'i.src = WEB.thumb(id);',
    "const TOPICS = ['Music',", "const TOPICS = WEB.topics || ['Music',",
    "    h('button', { onclick: () => start('Audio', null) }, h('span', {}, 'Audio only'), h('span', {}, audio.size ? size(audio.size) : '')));", '    false);',
    "'No sound track was found for this video.'", "'YouTube videos can\'t be saved from the website. Dew for your computer can do that.'",
    "    head.append(h('button', { class: 'btn push', onclick: () => api('download/reveal', {}) }, icon('folder'), 'Open folder'));", '',
    "title: 'Show in folder', 'aria-label': 'Show in folder'", "title: 'Save to your computer', 'aria-label': 'Save to your computer'",
    "'Move to Recycle Bin'", "'Remove from list'",
    "if (done && !j.missing) toast('Moved to Recycle Bin');", ''
)
Convert-File 'captions.js' @("await fetch(``/subs/`${now_playing.id}/`${encodeURIComponent(s.lang)}``)", 'WEB.subs(now_playing.id)')
Convert-File 'drops.js' @("const tall = id => ``https://i.ytimg.com/vi/`${id}/oardefault.jpg``;", 'const tall = id => WEB.thumb(id);')
Convert-File 'index.html' @(
    '<title>Dew</title>', "<title>Dew in your browser</title>",
    'content="width=device-width"', 'content="width=device-width, initial-scale=1"',
    "connect-src 'self';", "connect-src 'self'; frame-src https://www.youtube-nocookie.com;",
    '<link rel="stylesheet" href="drops.css">', "<link rel=`"stylesheet`" href=`"drops.css`">`n<link rel=`"stylesheet`" href=`"web.css`">",
    '<script src="icons.js"></script>', "<script src=`"web.js`"></script>`n<script src=`"icons.js`"></script>"
)
# openSheet and h() skip "false", so a removed row leaves no gap
"Website app made from Dew\ui: $((Get-ChildItem $app -File).Count) files, $((Get-ChildItem "$app\clips").Count) clip files"
