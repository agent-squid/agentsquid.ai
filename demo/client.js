export function loadClient(device, explore = false) {
  const url = new URL('./squid/index.html', import.meta.url);
  if (explore) url.search = '?explore';
  if (window.origin === 'null') {
    // A sandboxed preview has an opaque origin, so a nested navigation cannot
    // satisfy the proxy's frame-ancestors 'self'. Keep the device sandboxed.
    fetch(url).then(response => {
      if (!response.ok) throw new Error('Demo unavailable');
      return response.text();
    }).then(html => {
      device.srcdoc = html.replace('<head>', () => `<head><base href="${url.href}">`);
    }).catch(() => {
      device.srcdoc = '<p>Demo unavailable. Refresh to try again.</p>';
    });
  } else {
    device.src = url.href;
  }
}
