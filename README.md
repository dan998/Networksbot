# Network Host Checker

A Node.js and Express web tool for looking up DNS information and related host details through a browser interface.

## Features visible in the checked-in source

- DNS resolution for hostnames (A, AAAA, and CNAME records).
- Reverse DNS lookup for IP addresses.
- Basic subdomain checks using a built-in wordlist.
- Browser interface served from the public directory.
- Optional fallback API configuration and optional bot notification settings are read from environment variables.

## Requirements

- Node.js 18 or newer
- npm

## Local setup

~~~bash
npm install
npm start
~~~

The server listens on PORT when set, otherwise port 3000. Open http://localhost:3000.

## Configuration and security

The server reads BOT_TOKEN, CHAT_ID, and USE_FALLBACK_API from the environment. Configure secrets outside source control and never commit a real .env file. A .env file is currently present in this repository's tracked file tree; review it privately, remove any real credentials from Git history as appropriate, and rotate any token that may have been exposed. Do not paste secrets into issues or chat.

Only query domains and IP addresses that you own or are authorized to assess. Apply rate limits and abuse protections before exposing the service publicly.
