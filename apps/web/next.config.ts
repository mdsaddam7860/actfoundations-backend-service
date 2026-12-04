import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@act/shared'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: '*.s3.ap-south-1.amazonaws.com' },
    ],
  },
};

export default nextConfig;
