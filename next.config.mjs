import { execSync } from 'child_process';
import { readFileSync } from 'fs';

const getCommitSha = () => {
  if (process.env.NEXT_PUBLIC_COMMIT_SHA) {
    return process.env.NEXT_PUBLIC_COMMIT_SHA;
  }

  try {
    return execSync('git rev-parse HEAD').toString().trim();
  } catch (e) {
    return 'unknown';
  }
};

// Version shown in the footer: explicit env > latest git tag > package.json.
const getVersion = () => {
  if (process.env.NEXT_PUBLIC_APP_VERSION) return process.env.NEXT_PUBLIC_APP_VERSION.replace(/^v/, '');
  try {
    return execSync('git describe --tags --abbrev=0', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().replace(/^v/, '');
  } catch (e) {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
  }
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    NEXT_PUBLIC_COMMIT_SHA: getCommitSha(),
    NEXT_PUBLIC_APP_VERSION: getVersion(),
  },
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // Add rewrites to handle direct URL access
  async rewrites() {
    return [
      // Redirect URLs like /https:/www.example.com to /proxy?url=https:/www.example.com
      {
        source: '/https/:path*',
        destination: '/proxy?url=:path*', // Do not encode the URL
      },
      {
        source: '/http/:path*',
        destination: '/proxy?url=:path*', // Do not encode the URL
      },
      // Handle URLs without protocol (e.g., /www.example.com)
      {
        source: '/:url([^/]+\\.[^/]+.*)',
        destination: '/proxy?url=:url', // Default to http
      },
    ];
  },
  // Configure headers to allow cross-origin requests
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version' },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },
};

export default nextConfig;
