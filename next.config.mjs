// Leave the previous live deployment in place if its permission source is missing.
const liveTarget = process.env.VERCEL_ENV === "production" ||
  (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "codex/bolna-visual-overhaul");
if (liveTarget && !process.env.WAG_DATABASE_URL?.trim()) {
  throw new Error("Configure WAG_DATABASE_URL for this deployment before building CallOnGo.");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The local live preview can coexist with production builds for browser tests.
  distDir: process.env.BOLNA_PREVIEW_DIST_DIR || ".next",
  // Keep `pg` as a real Node dependency in serverless functions.
  serverExternalPackages: ["pg"],
};

export default nextConfig;
