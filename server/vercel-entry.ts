import { createApp } from "./app";

// Vercel serverless entry. vercel.json rewrites every /api/* request here.
const app = createApp();
export default app;
