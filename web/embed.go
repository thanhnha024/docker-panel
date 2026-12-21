package web

import "embed"

//go:embed index.html style.css favicon.svg js
var Files embed.FS
