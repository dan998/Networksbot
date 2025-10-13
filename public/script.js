function show(el, txt) {
  const node = document.getElementById(el);
  node.textContent = typeof txt === 'string' ? txt : JSON.stringify(txt, null, 2);
}

async function call(path) {
  const res = await fetch(path);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || res.statusText);
  }
  return res.json();
}

// Resolve host
document.getElementById('btnResolve').addEventListener('click', async () => {
  const host = document.getElementById('hostInput').value.trim();
  if (!host) return show('outResolve', 'Enter a host');
  show('outResolve', 'Loading...');
  try {
    const data = await call(`/api/resolve?host=${encodeURIComponent(host)}`);
    show('outResolve', data);
  } catch (e) {
    show('outResolve', String(e.message));
  }
});

// Reverse IP
document.getElementById('btnReverse').addEventListener('click', async () => {
  const ip = document.getElementById('ipInput').value.trim();
  if (!ip) return show('outReverse', 'Enter an IP');
  show('outReverse', 'Loading...');
  try {
    const data = await call(`/api/reverse?ip=${encodeURIComponent(ip)}`);
    show('outReverse', data);
  } catch (e) {
    show('outReverse', String(e.message));
  }
});

// Subdomains
document.getElementById('btnSubdomains').addEventListener('click', async () => {
  const domain = document.getElementById('subDomainInput').value.trim();
  if (!domain) return show('outSubdomains', 'Enter a domain');
  show('outSubdomains', 'Scanning (quick list)...');
  try {
    const data = await call(`/api/subdomains?domain=${encodeURIComponent(domain)}`);
    show('outSubdomains', data);
  } catch (e) {
    show('outSubdomains', String(e.message));
  }
});

// Hosts on same IP
document.getElementById('btnHostsOnIp').addEventListener('click', async () => {
  const ip = document.getElementById('hostsIpInput').value.trim();
  if (!ip) return show('outHostsOnIp', 'Enter an IP');
  show('outHostsOnIp', 'Looking up...');
  try {
    const data = await call(`/api/hosts-on-ip?ip=${encodeURIComponent(ip)}`);
    show('outHostsOnIp', data);
  } catch (e) {
    show('outHostsOnIp', String(e.message));
  }
});

// Full scan
document.getElementById('btnFullScan').addEventListener('click', async () => {
  const t = document.getElementById('scanInput').value.trim();
  if (!t) return show('outFullScan', 'Enter a target');
  show('outFullScan', 'Running full scan (this may take a few seconds)...');
  try {
    const data = await call(`/api/scan?target=${encodeURIComponent(t)}`);
    show('outFullScan', data);
  } catch (e) {
    show('outFullScan', String(e.message));
  }
});

// Send scan to Telegram
document.getElementById('btnSendScan').addEventListener('click', async () => {
  const t = document.getElementById('tgScanInput').value.trim();
  if (!t) return show('outSendScan', 'Enter a target');
  show('outSendScan', 'Running scan and sending to Telegram...');
  try {
    const res = await fetch('/api/send-scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: t })
    });
    const data = await res.json();
    show('outSendScan', data);
  } catch (e) {
    show('outSendScan', String(e.message));
  }
});
