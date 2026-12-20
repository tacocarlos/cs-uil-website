CREATE TABLE "uil_collab_invite" (
	"roomId" text NOT NULL,
	"userId" text NOT NULL,
	"invitedBy" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "uil_collab_invite_roomId_userId_pk" PRIMARY KEY("roomId","userId")
);
--> statement-breakpoint
CREATE TABLE "uil_collab_member" (
	"roomId" text NOT NULL,
	"userId" text NOT NULL,
	"joinedAt" timestamp DEFAULT now() NOT NULL,
	"connected" boolean DEFAULT false NOT NULL,
	"lastSeenAt" timestamp,
	CONSTRAINT "uil_collab_member_roomId_userId_pk" PRIMARY KEY("roomId","userId")
);
--> statement-breakpoint
CREATE TABLE "uil_collab_room" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"ruleset" text NOT NULL,
	"rules" jsonb NOT NULL,
	"problemId" integer,
	"hostId" text NOT NULL,
	"currentHostId" text NOT NULL,
	"state" "bytea",
	"stateUpdatedAt" timestamp,
	"lastActiveAt" timestamp DEFAULT now() NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "uil_collab_invite" ADD CONSTRAINT "collab_invite_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."uil_collab_room"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_invite" ADD CONSTRAINT "collab_invite_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_invite" ADD CONSTRAINT "collab_invite_invited_by_fk" FOREIGN KEY ("invitedBy") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_member" ADD CONSTRAINT "collab_member_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."uil_collab_room"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_member" ADD CONSTRAINT "collab_member_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uil_collab_room" ADD CONSTRAINT "collab_room_host_id_fk" FOREIGN KEY ("hostId") REFERENCES "public"."uil_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collab_invite_user_idx" ON "uil_collab_invite" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "collab_invite_invited_by_idx" ON "uil_collab_invite" USING btree ("invitedBy","updatedAt");--> statement-breakpoint
CREATE INDEX "collab_member_user_idx" ON "uil_collab_member" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "collab_room_host_idx" ON "uil_collab_room" USING btree ("hostId");--> statement-breakpoint
CREATE INDEX "collab_room_last_active_idx" ON "uil_collab_room" USING btree ("lastActiveAt");