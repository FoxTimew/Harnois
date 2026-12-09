import { checkAuthGuards, readGuardSources } from "./auth-guard-check";
const result = checkAuthGuards(readGuardSources());
for (const error of result.errors) console.error(error);
console.log(
  `${result.checked.length} gardes vérifiées ; ${result.exceptions.length} méthodes publiques explicitement exemptées.`,
);
if (result.errors.length) process.exitCode = 1;
