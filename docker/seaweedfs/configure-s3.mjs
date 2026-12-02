import { chown, writeFile } from "node:fs/promises";
const env = process.env;
for (const key of [
  "S3_BUCKET",
  "S3_ACCESS_KEY",
  "S3_SECRET_KEY",
  "S3_BOOTSTRAP_ACCESS_KEY",
  "S3_BOOTSTRAP_SECRET_KEY",
])
  if (!env[key]) throw new Error(`Missing ${key}`);
if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(env.S3_BUCKET))
  throw new Error("Invalid bucket");
if (env.S3_ACCESS_KEY === env.S3_BOOTSTRAP_ACCESS_KEY)
  throw new Error("Separate S3 identities are required");
await writeFile(
  "/configuration/s3.json",
  JSON.stringify({
    identities: [
      {
        name: "harnois-app",
        credentials: [
          { accessKey: env.S3_ACCESS_KEY, secretKey: env.S3_SECRET_KEY },
        ],
        actions: ["Read", "Write", "List"].map((a) => `${a}:${env.S3_BUCKET}`),
      },
      {
        name: "harnois-bootstrap",
        credentials: [
          {
            accessKey: env.S3_BOOTSTRAP_ACCESS_KEY,
            secretKey: env.S3_BOOTSTRAP_SECRET_KEY,
          },
        ],
        actions: [`Admin:${env.S3_BUCKET}`],
      },
    ],
  }),
  { mode: 0o600 },
);
await chown("/configuration/s3.json", 1000, 1000);
console.info("Private S3 identities configured.");
