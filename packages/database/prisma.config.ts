import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Default dotenv only loads CWD; DATABASE_URL usually lives in apps/api/.env
loadEnv({ path: resolve(__dirname, ".env") });
loadEnv({ path: resolve(__dirname, "../../apps/api/.env") });

// `prisma generate` and CI builds (e.g. Railway) often run before DATABASE_URL exists. A placeholder is enough
// for codegen; runtime still requires a real URL (see packages/database/src/index.ts and apps/api).
const url =
  process.env.DATABASE_URL?.trim() ||
  "postgresql://prisma_build:prisma_build@127.0.0.1:5432/prisma_build?schema=public";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url,
  },
});
