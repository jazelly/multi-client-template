// A build-time reverse proxy keeps the session cookie and OAuth callback on the web origin.
const origin = process.env.API_ORIGIN;
if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin) {
  throw new Error('Set API_ORIGIN to the public HTTPS origin of the API, without a path or trailing slash.');
}

export const config = {
  rewrites: [
    { source: '/api/:path*', destination: origin + '/api/:path*' },
    { source: '/verify-email/:path*', destination: '/index.html' },
    { source: '/reset-password/:path*', destination: '/index.html' },
  ],
};
