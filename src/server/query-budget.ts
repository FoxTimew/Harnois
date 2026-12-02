import "server-only";

export const databasePoolSize = 10;
export const dashboardConcurrency = 2;

/** Independent queries use separate connections; never Promise.all on one transaction. */
export async function boundedQueries<T>(
  tasks: (() => Promise<T>)[],
  concurrency = dashboardConcurrency,
): Promise<T[]> {
  if (
    !Number.isInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > databasePoolSize / 2
  )
    throw new Error("Invalid database concurrency budget");
  const result = new Array<T>(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      for (;;) {
        const index = next++;
        if (index >= tasks.length) return;
        result[index] = await tasks[index]();
      }
    }),
  );
  return result;
}
