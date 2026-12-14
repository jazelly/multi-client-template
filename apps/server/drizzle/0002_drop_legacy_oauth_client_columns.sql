-- better-auth 1.7 replaced oauth_client.type with application_type and derives "public" from
-- token_endpoint_auth_method = 'none'. Carry existing values over before dropping the old columns.
UPDATE "oauth_client" SET "application_type" = "type" WHERE "application_type" IS NULL AND "type" IN ('web', 'native');--> statement-breakpoint
UPDATE "oauth_client" SET "token_endpoint_auth_method" = 'none' WHERE "public" = true AND "token_endpoint_auth_method" IS NULL;--> statement-breakpoint
ALTER TABLE "oauth_client" DROP COLUMN "public";--> statement-breakpoint
ALTER TABLE "oauth_client" DROP COLUMN "type";