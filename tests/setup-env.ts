import { TEST_DATABASE_URL } from "./constants";

// Must run before any Prisma client is instantiated.
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.AUTH_SECRET = "test-secret";

// Prisma loads .env into process.env on first import, so a developer's real SMS
// gateway credentials would otherwise leak into the suite. Pin the gateway to
// log_only and blank the credentials (dotenv never overwrites existing keys);
// the SMS tests opt back in to Twilio themselves.
process.env.SMS_PROVIDER = "log_only";
process.env.SMS_API_KEY = "";
process.env.FAST2SMS_ROUTE = "";
process.env.SMS_SENDER_ID = "";
process.env.TWILIO_ACCOUNT_SID = "";
process.env.TWILIO_AUTH_TOKEN = "";
process.env.TWILIO_FROM_NUMBER = "";
