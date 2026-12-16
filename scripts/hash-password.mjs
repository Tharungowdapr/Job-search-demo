import { hashPassword } from "../services/auth.mjs";
import { randomBytes } from "node:crypto";

const password = process.argv[2];
if (!password) {
  console.error('Usage: node scripts/hash-password.mjs "<password>"');
  process.exit(1);
}
console.log(hashPassword(password));
console.log(`TOTP secret (optional): ${randomBytes(20).toString("base64")}`);
