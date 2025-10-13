// server.js (updated)
const express = require('express');
const dns = require('dns').promises;
const axios = require('axios');
const path = require('path');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Config / env
const PORT = process.env.PORT || 3000;
const USE_FALLBACK_API = (process.env.USE_FALLBACK_API || 'false').toLowerCase() === 'true';
const BOT_TOKEN = process.env.BOT_TOKEN || null;
const CHAT_ID = process.env.CHAT_ID || null;

// Small default subdomain wordlist (extend as needed)
const DEFAULT_WORDLIST = [
  'www','mail','ftp','api','dev','test','m','shop','web','staging','beta','portal','admin','secure','gateway'
];

async function resolveHost(host) {
  const result = { host, a: [], aaaa: [], cname: null, error: null };
  try {
    try { result.a = await dns.resolve4(host); } catch(e){ /* ignore */ }
    try { result.aaaa = await dns.resolve6(host); } catch(e){ /* ignore */ }
    try {
      const cnames = await dns.resolveCname(host).catch(()=>[]);
      result.cname = cnames.length ? cnames[0] : null;
    } catch(e){}
    if (!result.a.length && !result.aaaa.length) {
      const lookup = await dns.lookup(host, { all: true }).catch(()=>[]);
      if (lookup && lookup.length) {
        lookup.forEach(l => {
          if (l.family === 4) result.a.push(l.address);
          else if (l.family === 6) result.aaaa.push(l.address);
        });
      }
    }
  } catch (err) {
    result.error = String(err.message || err);
  }
  return result;
}

async function reverseIp(ip) {
  try {
    const ptrs = await dns.reverse(ip);
    return { ip, ptrs };
  } catch (err) {
    return { ip, ptrs: [], error: String(err.message || err) };
  }
}

function resolveHostWithTimeout(host, ms){
  return Promise.race([
    resolveHost(host),
    new Promise((_, rej) => setTimeout(()=> rej(new Error('timeout')), ms))
  ]);
}

async function findSubdomains(domain, options = {}) {
  // Two sources: crt.sh results + brute force small wordlist (wordlist optional)
  const wordlist = options.wordlist || DEFAULT_WORDLIST;
  const concurrency = options.concurrency || 30;
  const timeout = options.timeout || 7000;
  const results = [];
  const seenHosts = new Set();

  // 1) Query crt.sh for certificate subjects (public)
  try {
    const q = `%25.${domain}`; // %25 = %
    const url = `https://crt.sh/?q=${encodeURIComponent(q)}&output=json`;
    const resp = await axios.get(url, { timeout: 10000 }).catch(()=>null);
    if (resp && resp.data && Array.isArray(resp.data)) {
      for (const entry of resp.data) {
        const name = (entry.name_value || entry.common_name || '').toString();
        const parts = name.split('\n').map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
          // remove wildcard prefix
          const cleaned = p.replace(/^\*\./, '');
          if (cleaned.endsWith(domain) && !seenHosts.has(cleaned)) {
            seenHosts.add(cleaned);
            // We'll resolve later in batch
            results.push({ host: cleaned, source: 'crt.sh' });
          }
        }
      }
    }
  } catch (e) {
    // non-fatal
  }

  // 2) Brute force using wordlist
  const queue = [...wordlist];
  async function worker() {
    while (queue.length) {
      const sub = queue.shift();
      const host = `${sub}.${domain}`;
      if (seenHosts.has(host)) continue;
      try {
        const res = await resolveHostWithTimeout(host, timeout);
        if ((res.a && res.a.length) || (res.aaaa && res.aaaa.length) || res.cname) {
          seenHosts.add(host);
          results.push({ host, resolved: res, source: 'wordlist' });
        }
      } catch (e) {
        // ignore
      }
    }
  }

  const numWorkers = Math.min(concurrency, queue.length || 5);
  const workers = new Array(numWorkers).fill().map(()=>worker());
  await Promise.all(workers);

  // Now resolve any crt.sh-found hosts that lack resolution info
  const unresolvedCrt = results.filter(r => r.source === 'crt.sh' && !r.resolved);
  const crtResolvePromises = unresolvedCrt.map(async (r) => {
    try {
      const res = await resolveHostWithTimeout(r.host, timeout);
      r.resolved = res;
    } catch (e) {
      r.resolved = { error: 'resolve_failed' };
    }
  });
  await Promise.all(crtResolvePromises);

  return results;
}

// Fallback reverse ip using hackertarget (rate limited)
async function fallbackReverseApi(ip) {
  try {
    const url = `https://api.hackertarget.com/reverseiplookup/?q=${encodeURIComponent(ip)}`;
    const resp = await axios.get(url, { timeout: 10000 });
    const text = (resp.data || '').toString();
    if (text.toLowerCase().includes('error') || text.trim() === '') return { ip, hosts: [], raw: text };
    const hosts = text.split('\n').map(s => s.trim()).filter(Boolean);
    return { ip, hosts, raw: text };
  } catch (err) {
    return { ip, hosts: [], error: String(err.message || err) };
  }
}

// --- API endpoints ---

app.get('/api/resolve', async (req, res) => {
  const host = (req.query.host || '').trim();
  if (!host) return res.status(400).json({ error: 'host parameter required' });
  const out = await resolveHost(host);
  res.json(out);
});

app.get('/api/reverse', async (req, res) => {
  const ip = (req.query.ip || '').trim();
  if (!ip) return res.status(400).json({ error: 'ip parameter required' });
  const local = await reverseIp(ip);
  if ((local.ptrs && local.ptrs.length) || !USE_FALLBACK_API) return res.json({ local });
  const fallback = await fallbackReverseApi(ip);
  return res.json({ local, fallback });
});

app.get('/api/subdomains', async (req, res) => {
  const domain = (req.query.domain || '').trim();
  if (!domain) return res.status(400).json({ error: 'domain parameter required' });
  const wl = req.query.wordlist ? req.query.wordlist.split(',').map(s=>s.trim()).filter(Boolean) : null;
  const concurrency = parseInt(req.query.c) || 30;
  const timeout = parseInt(req.query.t) || 7000;
  try {
    const found = await findSubdomains(domain, { wordlist: wl || DEFAULT_WORDLIST, concurrency, timeout });
    res.json({ domain, found });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/hosts-on-ip', async (req, res) => {
  const ip = (req.query.ip || '').trim();
  if (!ip) return res.status(400).json({ error: 'ip parameter required' });
  const local = await reverseIp(ip);
  if ((local.ptrs && local.ptrs.length) || !USE_FALLBACK_API) return res.json({ ip, local, fallback: null });
  const fallback = await fallbackReverseApi(ip);
  return res.json({ ip, local, fallback });
});

app.get('/api/scan', async (req, res) => {
  const target = (req.query.target || '').trim();
  if (!target) return res.status(400).json({ error: 'target parameter required' });
  try {
    const resolved = await resolveHost(target);
    const ips = Array.from(new Set([...(resolved.a||[]), ...(resolved.aaaa||[])]));
    const subdomains = await findSubdomains(target, { wordlist: DEFAULT_WORDLIST, concurrency: 25, timeout: 6000 });
    const reverseResults = await Promise.all(ips.map(ip => reverseIp(ip)));
    let fallback = null;
    if (USE_FALLBACK_API && ips.length) fallback = await fallbackReverseApi(ips[0]);
    res.json({ target, resolved, ips, subdomains, reverseResults, fallback });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// NEW: POST /api/send-scan  -> run scan and send to Telegram chat (BOT_TOKEN + CHAT_ID required)
app.post('/api/send-scan', async (req, res) => {
  const target = (req.body.target || '').toString().trim();
  if (!target) return res.status(400).json({ error: 'target in JSON body required' });
  if (!BOT_TOKEN || !CHAT_ID) return res.status(500).json({ error: 'Telegram BOT_TOKEN or CHAT_ID not configured as env vars' });

  try {
    const resolved = await resolveHost(target);
    const ips = Array.from(new Set([...(resolved.a||[]), ...(resolved.aaaa||[])]));
    const subdomains = await findSubdomains(target, { wordlist: DEFAULT_WORDLIST, concurrency: 25, timeout: 6000 });
    const reverseResults = await Promise.all(ips.map(ip => reverseIp(ip)));
    let fallback = null;
    if (USE_FALLBACK_API && ips.length) fallback = await fallbackReverseApi(ips[0]);

    // Prepare a concise message
    const lines = [];
    lines.push(`🔎 Scan result for: ${target}`);
    lines.push(`Resolved A: ${(resolved.a||[]).join(', ') || '—'}`);
    lines.push(`Resolved AAAA: ${(resolved.aaaa||[]).join(', ') || '—'}`);
    if (resolved.cname) lines.push(`CNAME: ${resolved.cname}`);

    if (ips.length) {
      lines.push(`IPs: ${ips.join(', ')}`);
      for (const r of reverseResults) {
        if (r.ptrs && r.ptrs.length) lines.push(`PTR for ${r.ip}: ${r.ptrs.join(', ')}`);
      }
    }

    // list top subdomains (limit)
    if (subdomains && subdomains.length) {
      lines.push(`Subdomains (sample up to 10):`);
      subdomains.slice(0,10).forEach(s => {
        const ipinfo = s.resolved && ((s.resolved.a||[]).join(',') || (s.resolved.aaaa||[]).join(',')) ? ` -> ${((s.resolved.a||[]).concat(s.resolved.aaaa||[])).join(',')}` : '';
        lines.push(` - ${s.host}${ipinfo}`);
      });
      if (subdomains.length > 10) lines.push(`...and ${subdomains.length - 10} more`);
    } else {
      lines.push('No subdomains found (quick scan).');
    }

    if (fallback && fallback.hosts && fallback.hosts.length) {
      lines.push(`Fallback hosts on ${ips[0]} (API): ${fallback.hosts.slice(0,10).join(', ')}`);
    }

    // Truncate message size if too long
    const message = lines.join('\n');
    const truncated = message.length > 3500 ? message.slice(0,3500) + '\n...(truncated)' : message;

    // Send to Telegram
    const tgUrl = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
    await axios.post(tgUrl, { chat_id: CHAT_ID, text: truncated });

    res.json({ status: 'sent', message: truncated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.listen(PORT, () => {
  console.log(`Host-checker server running on port ${PORT}`);
  console.log(`USE_FALLBACK_API=${USE_FALLBACK_API}`);
});
