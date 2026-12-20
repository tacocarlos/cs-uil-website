CREATE TABLE "uil_alert" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"deletedAt" timestamp,
	"readAt" timestamp,
	"content" text NOT NULL,
	"redirectUrl" text,
	"metadata" jsonb
);
--> statement-breakpoint
ALTER TABLE "uil_alert" ADD CONSTRAINT "alert_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_user_idx" ON "uil_alert" USING btree ("userId","readAt");