import { createApp } from "./app";
import { databaseUrl } from "./db";

const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => {
  console.log("Notes to Next Steps on http://localhost:" + port + " | database: " + (databaseUrl() ? "postgres (DATABASE_URL)" : "sqlite file") + " | llm: " + (process.env.OPENAI_API_KEY ? "on" : "off (rule parser)"));
});
