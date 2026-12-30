import { execFileSync } from "node:child_process";

// Run autoChecker tests (no network dependency)
try {
  const result = execFileSync("node", ["--test", "test/autoChecker.test.js"], {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 10 * 1024 * 1024
  });
  console.log("=== AUTO CHECKER TESTS ===");
  console.log(result);
} catch (err) {
  console.log("=== AUTO CHECKER TESTS (exit code: " + (err.status || "unknown") + ") ===");
  console.log(err.stdout || "");
  console.log(err.stderr || "");
}

// Run security tests separately (has network call for currency rates)
try {
  const result = execFileSync("node", ["--test", "test/security.test.js"], {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 10 * 1024 * 1024
  });
  console.log("=== SECURITY TESTS ===");
  console.log(result);
} catch (err) {
  console.log("=== SECURITY TESTS (exit code: " + (err.status || "unknown") + ") ===");
  console.log(err.stdout || "");
  console.log(err.stderr || "");
}

console.log("=== DONE ===");
