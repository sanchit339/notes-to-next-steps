import { createApp } from "../server/app";

// Vercel serverless entry. vercel.json rewrites every /api/* request here.
const app = createApp();
export default app;
