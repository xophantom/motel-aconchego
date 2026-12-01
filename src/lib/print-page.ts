// Print a receipt page (one that auto-prints with `?auto=1`) without leaving the
// current screen. Try a popup first; when it's blocked (common on the reception
// tablet, and always after an awaited action) fall back to a hidden same-origin
// iframe that prints itself.
export function printPage(url: string) {
  const w = window.open(url, 'ticket', 'width=380,height=640')
  if (w) return
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  iframe.src = url
  document.body.appendChild(iframe)
  setTimeout(() => iframe.remove(), 60000)
}
