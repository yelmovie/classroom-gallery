CREATE TABLE `guestbook_entries` (
	`submission_id` text PRIMARY KEY NOT NULL,
	`request_digest` text NOT NULL,
	`submitted_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`affiliation` text NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`selected_apps` text NOT NULL,
	`interested` integer NOT NULL,
	`comment` text NOT NULL,
	`public_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guestbook_public_id` ON `guestbook_entries` (`public_id`) WHERE "guestbook_entries"."public_id" is not null;--> statement-breakpoint
CREATE TABLE `withdrawn_receipts` (
	`submission_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE VIEW `public_postcards` AS select "public_id" as "id", "comment" from "guestbook_entries" where "guestbook_entries"."public_id" is not null;