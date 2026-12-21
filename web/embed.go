package web

import "embed"

//go:embed index.html style.css js
var Files embed.FS
