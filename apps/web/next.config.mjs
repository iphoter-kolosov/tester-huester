/** @type {import('next').NextConfig} */
const nextConfig = {
  // The workspace packages ship TS source — let Next compile it. The DB uses Node 24's built-in
  // `node:sqlite`, which is a node: builtin and is always external, so no bundler config is needed.
  transpilePackages: ['@th/db', '@th/core', '@th/embed'],
  async headers() {
    return [{ source: '/embed.js', headers: [{ key: 'Cache-Control', value: 'public, max-age=300' }] }]
  },
}
export default nextConfig
