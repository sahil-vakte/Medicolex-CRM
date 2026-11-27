/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
  serverExternalPackages: ['better-sqlite3', 'nodemailer'],
  experimental: { serverActions: { bodySizeLimit: '500mb' } },
  poweredByHeader: false,
};
export default nextConfig;
