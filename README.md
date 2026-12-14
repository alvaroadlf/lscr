# {lscr}

{lscr} (LibreScroll) is an open-source web proxy service that lets you browse the web without distractions like ads, popups, and banners. It's strongly inspired by 12ft.io, but created with the belief that an open source alternative is necessary. The service works by disabling JavaScript on webpages, which removes many modern web annoyances.

![{lscr} Screenshot](https://raw.githubusercontent.com/alvaroadlf/lscr/refs/heads/main/public/images/screenshot.png)

## Features

- **Clean Browsing**: Removes ads, popups, subscription walls, and other distractions from webpages
- **Easy to Use**: Simply prepend `lscr.xyz/` to any URL or use the web interface
- **Fast Loading**: Pages load faster without JavaScript overhead
- **Ad & Clutter Removal**: Strips ads, trackers, cookie walls, newsletter popups and scroll locks on any site, not only paywalled ones
- **Reader View**: One click turns any article into a minimal, readable layout (light/dark)
- **Smart Fallbacks**: Tries several fetch strategies and falls back to the Wayback Machine when a site blocks direct access
- **Safe by Design**: SSRF protection, sanitized HTML (no scripts or inline handlers), size limits and rate limiting
- **Open Source**: Free to use, modify, and improve

## How It Works

{lscr} works by:

1. Taking a URL you want to view
2. Fetching the page content server-side
3. Removing all JavaScript
4. Serving you a clean, distraction-free version of the page

This approach effectively bypasses many paywalls and popup overlays that rely on JavaScript to enforce restrictions.

## Usage

### Web Interface

1. Visit [lscr.xyz](https://lscr.xyz)
2. Enter the URL you want to clean in the input field
3. Click "Clean Webpage"

### Direct URL Method

Simply prepend `lscr.xyz/` to any URL:

```
https://lscr.xyz/https://example.com/article
```

## Limitations

- Some websites rely heavily on JavaScript for core functionality and may not work correctly
- Dynamic content loaded after page load will not appear
- Some interactive elements may not function as expected

## Development

### Prerequisites

- Node.js (v24 or higher)
- pnpm (recommended)

### Setup

```bash
# Clone the repository
git clone https://github.com/alvaroadlf/lscr.git

# Navigate to the project directory
cd lscr

# Install dependencies
pnpm install

# Start the development server
pnpm dev
```

### Building for Production

```bash
# Create an optimized production build
pnpm build

# Start the production server
pnpm start
```

### Testing

```bash
pnpm test        # unit tests (SSRF guard, sanitization, cleaning, reader view...)
pnpm typecheck   # TypeScript
```

### Docker

```bash
docker compose up --build   # serves on http://localhost:3000
```

The image uses Node 24, Next.js `standalone` output and runs as a non-root user.

## Known limitations

Sites protected by aggressive bot detection (for example Forbes, Bloomberg or WSJ) reject server-side requests (401/403) whatever the user agent: tested with Googlebot, bingbot, facebookexternalhit, Twitterbot and LinkedInBot, all rejected. The Wayback Machine fallback exists, but web.archive.org answers 429 to Node's HTTP client while curl is accepted, so those sites currently cannot be loaded either.

## Open Source

{lscr} is 100% open-source software. The code is freely available for anyone to inspect, modify, and contribute to. This project was created with a belief in transparency and community collaboration.

Unlike similar proprietary tools, {lscr} puts the power in the hands of the community. This project exists because essential web utilities should be open for everyone to understand and improve.

**GitHub Repository:** [github.com/alvaroadlf/lscr](https://github.com/alvaroadlf/lscr)  
**License:** MIT License  
**Contributions:** Pull requests, bug reports, and feature suggestions are welcome!

## License

MIT License

## Disclaimer

{lscr} is not intended to violate the terms of service or copyright of other websites. This is merely an open-source service to view webpages without JavaScript enabled.

## Donations

If you find {lscr} useful and would like to support its development, consider buying me a coffee:

<figure>
<a href='https://ko-fi.com/alvaro' target='_blank'><img height='36' style='border:0px;height:36px;' src='https://storage.ko-fi.com/cdn/kofi5.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>
</figure>
## Versioning

The footer shows the release version. It is resolved at build time from `NEXT_PUBLIC_APP_VERSION`, then the latest git tag, then `package.json`. Docker builds have no `.git`, so keep `package.json` equal to the tag you release (`git tag X.Y.Z`).
