-- The minimum period moves from the category to each day table (rate), so the
-- weekend table can cover fewer hours than the weekday one.
-- AlterTable
ALTER TABLE "rate" ADD COLUMN "min_period_min" INTEGER;

-- Both tables start with the category's minimum: nothing changes until edited.
UPDATE "rate" r SET "min_period_min" = c."min_period_min" FROM "room_category" c WHERE c."id" = r."category_id";

ALTER TABLE "rate" ALTER COLUMN "min_period_min" SET NOT NULL;

-- The category column is no longer read or written. It stays (nullable) so the
-- version still running while this deploys keeps working; a later migration drops it.
ALTER TABLE "room_category" ALTER COLUMN "min_period_min" DROP NOT NULL;
