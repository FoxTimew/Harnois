// Test-only preload: records process memory without changing application code or error handling.
const write = process.stdout.write.bind(process.stdout);
process.on("exit", () => {
  const memory = process.memoryUsage();
  write(
    JSON.stringify({
      measurement: "runtime-exit",
      peakRssKiB: process.resourceUsage().maxRSS,
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
    }) + "\n",
  );
});
