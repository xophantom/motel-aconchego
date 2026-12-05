-- The minimum period lives on each rate since 20261205170000_rate_min_period;
-- the category column was kept only while that version deployed.
-- AlterTable
ALTER TABLE "room_category" DROP COLUMN "min_period_min";
