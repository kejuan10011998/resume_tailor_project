/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['shared', 'layout'],
  images: {
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  webpack: (config, { dev }) => {
    // Windows: avoid intermittent EBUSY/ENOENT on .next/cache causing 404 chunk crashes.
    if (dev) config.cache = false;
    return config;
  },
};

module.exports = nextConfig;
