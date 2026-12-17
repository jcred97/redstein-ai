const { randomBytes } = require('node:crypto')

function showCallback(response, status, httpStatus = 200) {
  const success = status === 'signed-in'
  const title = success ? 'Signed in to Redstein' :
    status === 'denied' || status === 'cancelled' ? 'Sign-in cancelled' :
    status === 'timeout' ? 'Sign-in timed out' : 'Sign-in unsuccessful'
  const note = success ? 'Your ChatGPT connection is saved securely on this PC.' :
    status === 'storage-error' ? 'Redstein could not save your connection. Return to Settings to try again.' :
    'Return to AI providers in Redstein to try again.'
  const nonce = randomBytes(18).toString('base64')
  response.writeHead(httpStatus, {
    'Content-Type': 'text/html; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
  })
  response.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Redstein</title>
<script nonce="${nonce}">history.replaceState(null, '', '/auth/callback')</script>
<style nonce="${nonce}">
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#191919; color:white; font:16px/1.5 "Segoe UI",sans-serif }
  main { margin:20px; padding:clamp(24px,5vw,44px); background:#212121; border:1px solid #383838; border-radius:16px }
  b { display:flex; align-items:center; gap:10px; font-size:19px }
  b::before { content:"R"; background:#b92334; width:30px; text-align:center; clip-path:polygon(0 0,100% 0,100% 76%,76% 100%,0 100%) }
  h1 { margin:28px 0 8px; font-size:26px }
  p { margin:4px 0; color:#d4d4d4 }
</style></head>
<body><main><b>Redstein</b><h1>${title}</h1><p>${note}</p><p>You can close this tab.</p></main></body></html>`)
}

module.exports = { showCallback }
