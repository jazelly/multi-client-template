ALTER TABLE "activity" ADD COLUMN "request_id" text;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "outcome" text DEFAULT 'success' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "usage" jsonb;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "id" text DEFAULT gen_random_uuid()::text NOT NULL;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "recipient" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_id_unique" UNIQUE("id");